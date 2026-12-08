/* ---- fx4: one balance for every place (file, debtors / creditors, gate, refund cap), approvals, refunds, cheques ---- */
const FX4_ACK = { staff: 1, consultant: 1, manager: 1 };
const FX4_MONEYR = { staff: 1, consultant: 1, manager: 1, accountant: 1 };
const FX4_TREATQ = ['surgdone', 'surgpart'];
const fx4Treated = o => Number(o.surgN) > 0 || !!(o.pros && o.pros !== '' && !fx5PonlyNew(o.pros)) || FX4_TREATQ.includes(o.queue || '');
/* the patient's balance from the plan row, its payments and its refunds */
function fx4BalCalc(o, pays, rfs) {
  const d = typeof o.data === 'string' ? (parse(o.data, {}) || {}) : (o.data || {}), sg = parse(o.surg, {}) || {}, tr = fx4Treated(o);
  let T = d.fx4chg && d.ctot != null ? Number(d.ctot) || 0 : Number(o.total) || 0; /* fx5: a change not yet accepted is not owed */
  if (d.arc && d.fx4c && d.arc.vt != null) T += Number(d.arc.vt) || 0; /* a new plan confirmed on a paper file: the paper visits stay owed too */
  const diff = Number(sg.diff) || 0, waived = Number(sg.waived) || 0;
  let total = T + diff - waived;
  const lost = !tr && o.queue === 'lost', hold = !tr && !lost && !['confirmed', 'modified'].includes(o.status || ''); /* hold: not agreed yet, what was paid is a deposit */
  if (lost) total = 0;
  let ok = 0, wait = 0, bounce = 0, arcOk = 0;
  for (const p of pays || []) { const a = Number(p.amount) || 0; if (p.st === 'ok') { ok += a; if (p.kind === 'arc') arcOk += a; } else if (p.st === 'wait' && p.kind === 'chq') wait += a; else if (p.st === 'bounce') bounce += a; }
  let rfPaid = 0, rfOpen = 0; for (const r of rfs || []) { const a = Number(r.amount) || 0; if (r.st === 'paid') rfPaid += a; else if (r.st === 'open') rfOpen += a; }
  const paid = ok - rfPaid, rest = total - paid - wait;
  const r = { total, paid, wait, bounce, rest, credit: hold ? 0 : Math.max(0, paid - total - rfOpen), rfOpen, rfPaid, diff, waived, treated: tr ? 1 : 0, hold: hold ? 1 : 0, lost: lost ? 1 : 0, arcOk };
  /* M4: invoices for services outside the plan (FX7_X, finance/046-m4.js) are owed in the patient's file too */
  const x = (FX7_X && o && FX7_X[o.id]) || 0; if (!x) return r;
  if (o._fx7gate && o._fx7gate !== 'deliv') { const used = Math.min(Math.max(0, r.paid), x); r.paid -= used; r.rest = r.total - r.paid - r.wait; return r; } /* the plan's payment gate does not count money paid for other services */
  r.total += x; r.rest = r.total - r.paid - r.wait; r.credit = r.hold ? 0 : Math.max(0, r.paid - r.total - r.rfOpen); r.xtra = x; return r;
}
async function fx4Bal(db, o) {
  await fx7XLoad(db); /* M4 */
  const [p, r] = await db.batch([db.prepare("SELECT kind, amount, st FROM pays WHERE plan=? AND st<>'del'").bind(o.id), db.prepare('SELECT amount, st FROM refunds WHERE plan=?').bind(o.id)]);
  return fx4BalCalc(o, p.results, r.results);
}
/* what has to be paid (or promised by cheque) before this step */
async function fx4Short(db, o, step) {
  /* pl10 opt 3: before surgery / discharge only the agreed % of the whole plan is asked for */
  try { if (o && step !== 'deliv') { const d = parse(o.data, {}) || {}; if (pl10Opt3(d)) { const b = await fx4Bal(db, o), T = Math.max(0, Number(o.total) || 0), got = b.paid + b.wait, need = Math.min(T, Math.round(T * pl10Pct(d) / 100)); return Math.max(0, (step === 'dis' ? need + Math.max(0, (b.diff || 0) - (b.waived || 0)) : need) - got); } } } catch (e) { console.error('pl10 short', e && e.message); }
  /* M4: the plan's payment gate sees the step (fx4BalCalc leaves out money paid for other services) */
  const o2 = o ? Object.assign({}, o, { _fx7gate: step }) : o;
  /* fix6b A2: plans confirmed before fix6b — a rounding gap of up to 1,000,000 toman does not stop surgery / discharge */
  const s = await fx4ShortCore(db, o2, step);
  if (s > 0 && s <= 1e6 && (step === 'surg' || step === 'dis')) { const d = parse(o2.data, {}) || {}; if (!d.fx6b) return 0; }
  return s;
}
/* fx4Short's own rule (called only by fx4Short) */
async function fx4ShortCore(db, o, step) {
  const b = await fx4Bal(db, o), d = parse(o.data, {}) || {}, pt = d.parts && typeof d.parts === 'object' ? d.parts : null, T = Math.max(0, Number(o.total) || 0);
  const got = b.paid + b.wait - (d.arc && d.fx4c && d.arc.vt != null && step !== 'deliv' ? Math.min(b.arcOk, Number(d.arc.vt) || 0) : 0); /* fx5: paper-file payments paid the paper visits */
  if (step === 'deliv') return Math.max(0, b.total - got);
  let S = pt ? Math.max(0, Number(pt.S) || 0) : T; /* plans confirmed before fx3 have no parts: the whole plan is asked for */
  if (pt && (Number(pt.S) || 0) + (Number(pt.P) || 0) > 0 && T) S = Math.round(S * T / ((Number(pt.S) || 0) + (Number(pt.P) || 0)));
  const need = step === 'dis' ? Math.max(0, S + b.diff - b.waived) : Math.min(S, T || S);
  return Math.max(0, need - got);
}
async function fx4Gate(db, req, role) {
  /* q7: reception cannot refer to the surgeon while the plan the patient chose is not recorded yet */
  try { const n = await fx3Step(db, req);
    if (n && n.step === 'surg' && role === 'staff') { const o = n.o || await getRow(db, n.id); if (o) { const d = parse(o.data, {}) || {}; if (d.pay && d.pay.plater && d.alt && d.alt.mode !== 'none') return { ok: false, error: 'طرح درمان بیمار هنوز انتخاب نشده (مشاور به پذیرش ارجاع داده)؛ از «تعیین تکلیف مالی» طرح انتخابی بیمار را ثبت کنید.' }; } } } catch (e) { console.error('q7 gate', e && e.message); }
  /* pl10: referral to the surgeon: reception cannot go on with a short payment; the consultant / manager allow it (fx4ok) */
  try { const n = await fx3Step(db, req);
    if (n && n.step === 'surg' && role === 'staff') { const o = n.o || await getRow(db, n.id);
      if (o) { const d = parse(o.data, {}) || {};
        if (d.pay && d.pay.blater && d.brand === 'ref') return { ok: false, error: 'برند ایمپلنت بیمار هنوز انتخاب نشده؛ از «تعیین تکلیف مالی» برند را بپرسید و ثبت کنید.' };
        const short = await fx4Short(db, o, 'surg');
        if (short > 0) { const k = 'fx4ok:' + o.id + ':surg'; if (!(await kvGet(db, k))) return { ok: false, error: 'تسویه‌ی مالی بیمار انجام نشده (' + ux2N(short) + ' تومان مانده)؛ اول از «تعیین تکلیف مالی» نقد و چک‌ها را طبق طرح ثبت کنید. استثنا فقط با اجازه‌ی مشاور یا مدیر.' }; if (tcut(req.payAck, 300).length < 3) req.payAck = 'با اجازه‌ی مشاور / مدیر'; } } } } catch (e) { console.error('pl10 gate', e && e.message); }
  /* fix7c R7: delivery when no lab order was ever placed asks first («F7NOLAB|…»; «noLabAck» continues) */
  if (!req.noLabAck) { try { const ask = await f7cNoLabAsk(db, req); if (ask) return ask; } catch (e) { console.error('fix7c nolab', e && e.message); } }
  /* fix7b A5 / W1: while the gate runs, fx4AckLog only queues the ack (written by handle after the step succeeded) */
  req._fx7defer = 1;
  try {
    /* fix6a: delivery while the lab is still making an order asks first («F6LAB|…»; «labAck» continues) */
    if (!req.labAck) { try { const ask = await f6DelivAsk(db, req); if (ask) return ask; } catch (e) { console.error('fix6a deliv', e && e.message); } }
    const n = await fx3Step(db, req); if (!n) return null;
    const o = n.o || await getRow(db, n.id); if (!o) return null;
    const d = parse(o.data, {}) || {};
    if ((n.step === 'surg' || n.step === 'deliv') && o.status === 'modified' && d.fx4chg) return { ok: false, error: 'طرح درمان این بیمار بعد از تأیید تغییر کرده است؛ ' + (n.step === 'surg' ? 'قبل از جراحی' : 'قبل از تحویل پروتز') + ' مشاور باید طرح تازه را تأیید کند و از بیمار امضا بگیرد.' };
    const short = await fx4Short(db, o, n.step); if (!(short > 0)) return null;
    if (!FX4_ACK[role]) { /* doctor, surgery, accountant: reception or the consultant decides */
      const k = 'fx4ok:' + o.id + ':' + n.step;
      if (await kvGet(db, k)) { req._fx4ok = k; return null; } /* fx5: removed after the step succeeds */
      if (!(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='payok' AND done=0").bind(o.id).first())) await db.batch([taskIns(db, o, 'payok', tehranDay(), n.step), bump(db)]);
      return { ok: false, error: 'پرداخت بیمار طبق قرار کامل نیست؛ «' + FX3_SL[n.step] + '» منتظر تأیید پذیرش یا مشاور است. برای پذیرش کار «تأیید ادامه با پرداخت ناقص» ساخته شد؛ بعد از تأیید دوباره بزنید.' };
    }
    const ack = tcut(req.payAck, 300);
    if (ack.length < 3) return { ok: false, needAck: 1, error: 'ACK|' + short + '|' + n.step + '|پرداخت بیمار طبق قرار کامل نیست.' };
    await fx4AckLog(db, o, n.step, short, ack, req, role);
    return null;
  } finally { req._fx7defer = 0; }
}
async function fx4AckLog(db, o, step, short, why, req, role) {
  /* fix7b A5 / W1: inside fx4Gate the ack is only queued */
  if (req && req._fx7defer) { (req._fx7acks = req._fx7acks || []).push([o, step, short, why, role]); return; }
  const who = (req._user && req._user.name) || tcut(req.by, 60) || '';
  const ops = [db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, nowIso(), tcut(who, 60), role, 'fxAck', 'fin', 'ادامه بدون پرداخت کامل · ' + FX3_SL[step], tcut('مانده ' + short + ' تومان — دلیل: ' + why, 500))];
  if (!(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='collect' AND done=0").bind(o.id).first())) ops.push(taskIns(db, o, 'collect', tehranDay(), tcut(FX3_SL[step] + ' با ' + ux2N(short) + ' تومان مانده — ' + why, 300)));
  ops.push(bump(db)); await db.batch(ops);
}
/* reception / consultant / manager allows the doctor or the surgery room to go on although the payment is short */
async function fx4Allow(db, req, role) {
  if (role === 'staff' && String(req.step || '') === 'surg') return { ok: false, error: 'اجازه‌ی ارجاع به جراح بدون تسویه فقط با مشاور یا مدیر است.' }; /* pl10: referral to the surgeon without settling only by the consultant / manager */
  if (!FX4_ACK[role]) return { ok: false, error: 'این تأیید با پذیرش، مشاور یا مدیر است.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const step = ['surg', 'dis', 'deliv'].includes(req.step) ? req.step : ''; if (!step) return { ok: false, error: 'مرحله نامعتبر است.' };
  const why = tcut(req.reason, 300); if (why.length < 3) return { ok: false, error: 'دلیل را بنویسید.' };
  const short = await fx4Short(db, o, step);
  if (short > 0) await fx4AckLog(db, o, step, short, why, req, role);
  await db.batch([kvSet(db, 'fx4ok:' + o.id + ':' + step, JSON.stringify({ at: nowIso(), why })), closeTasks(db, o.id, ['payok'], 'ادامه تأیید شد: ' + why), bump(db)]);
  return { ok: true, short };
}
/* a refund outside the surgery settlement: a lost patient, a plan confirmed again for less, an over-payment */
async function fx4Refund(db, req, role) {
  { const e = fx7AmtErr(req.amount, 'استرداد'); if (e) return { ok: false, error: e }; } /* W2: amount check */
  if (!['consultant', 'accountant'].includes(role)) return { ok: false, error: 'استرداد را مشاور یا حسابدار ثبت می‌کند.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const a = Math.max(0, Math.min(1e13, parseInt(String(req.amount || '').replace(/[^\d]/g, ''), 10) || 0)), note = tcut(req.note, 300);
  if (!a) return { ok: false, error: 'مبلغ استرداد را وارد کنید.' };
  if (note.length < 3) return { ok: false, error: 'علت استرداد را بنویسید.' };
  const b = await fx4Bal(db, o);
  if (a > b.credit) return { ok: false, error: b.credit > 0 ? 'بستانکاری قابل استرداد این بیمار ' + b.credit + ' تومان است.' : 'این بیمار بستانکار نیست' + (b.rfOpen ? ' (استرداد باز ' + b.rfOpen + ' تومان قبلاً ثبت شده)' : '') + '.' };
  const now = nowIso(), id = 'rf4-' + o.id.slice(0, 40) + '-' + Date.now().toString(36);
  await db.batch([db.prepare('INSERT INTO refunds (id,plan,name,amount,note,st,by,at,paidAt,paidBy,method,upd) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, o.id, o.name || '', a, note, 'open', tcut(req.by, 60), now, '', '', '', now),
    closeTasks(db, o.id, ['paylost'], 'استرداد ثبت شد'), bump(db)]);
  return { ok: true, id };
}
async function fx4RefundCancel(db, req, role) {
  if (!['consultant', 'accountant'].includes(role)) return { ok: false, error: 'لغو استرداد با مشاور یا حسابدار است.' };
  const x = await db.prepare('SELECT * FROM refunds WHERE id=?').bind(String(req.rid || '')).first(); if (!x) return { ok: false, error: 'مورد استرداد پیدا نشد.' };
  if (x.st === 'cancel') return { ok: true }; if (x.st !== 'open') return { ok: false, error: 'این استرداد پرداخت شده و لغو نمی‌شود.' };
  const note = tcut(req.note, 300); if (note.length < 3) return { ok: false, error: 'علت لغو را بنویسید.' };
  await db.batch([db.prepare(`UPDATE refunds SET st='cancel', note=COALESCE(note,'')||' — لغو: '||?, upd=? WHERE id=? AND st='open'`).bind(note, nowIso(), x.id), bump(db)]);
  return { ok: true, plan: x.plan, amount: Number(x.amount) || 0 };
}
/* doctor and surgery do not see money: parts, surgery amounts and money task texts are removed */
const FX4_SGM = ['planned', 'actual', 'diff', 'refund', 'settledDiff', 'waived', 'waiveNote', 'settleNote', 'fx4ac'];
function fx4Strip(r) {
  if (!r || typeof r !== 'object') return r;
  if (r.data && typeof r.data === 'object') { r.data = Object.assign({}, r.data); delete r.data.parts; delete r.data.fx4chg; delete r.data.ctot; if (r.data.arc && typeof r.data.arc === 'object') { r.data.arc = Object.assign({}, r.data.arc); delete r.data.arc.vt; if (Array.isArray(r.data.arc.visits)) r.data.arc.visits = r.data.arc.visits.map(v => Object.assign({}, v, { cost: 0, paid: 0 })); } }
  if (r.surg && typeof r.surg === 'object') { r.surg = Object.assign({}, r.surg); FX4_SGM.forEach(k => delete r.surg[k]); }
  if (Array.isArray(r.tasks)) r.tasks = r.tasks.map(t => ['collect', 'paylost', 'payok'].includes(t.kind) ? Object.assign({}, t, { info: '' }) : t);
  delete r.bal;
  return r;
}
async function fx4Post(db, r, action, role) {
  r = await fx4PostCore(db, r, action, role);
  /* fix6b A4: every plan the client opens carries its version (queue also reaches the client through ping) */
  try { if (r && r.ok !== false) { const tag = d => { if (d && typeof d === 'object') d._v = String(d.updatedAt || ''); };
    if (action === 'queue') (r.items || []).forEach(it => tag(it.data)); else tag(r.data); } } catch (e) { }
  return r;
}
/* fx4Post's own rule (called only by fx4Post) */
async function fx4PostCore(db, r, action, role) {
  if (!r || r.ok === false) return r;
  if (role === 'surgery' || role === 'doctor') {
    if (action === 'queue') { (r.items || []).forEach(fx4Strip); if (Array.isArray(r.tasks)) fx4Strip(r); }
    else fx4Strip(r);
    return r;
  }
  if ((action === 'get' || action === 'pdfFull') && FX4_MONEYR[role] && r.id) { const o = await getRow(db, r.id); if (o) r.bal = await fx4Bal(db, o); }
  return r;
}
/* debtors and creditors from the same balance */
async function fx4Lists(db, role) {
  await fx7XLoad(db); /* M4 */
  const [pl, pa, rf] = await db.batch([db.prepare(`SELECT id, name, total, data, settle, surg, queue, surgN, pros, status FROM plans`), db.prepare(`SELECT plan, kind, amount, st FROM pays WHERE st<>'del'`), db.prepare('SELECT plan, amount, st FROM refunds')]);
  const P = {}, R = {}; pa.results.forEach(p => (P[p.plan] = P[p.plan] || []).push(p)); rf.results.forEach(x => (R[x.plan] = R[x.plan] || []).push(x));
  const debt = [], cred = [];
  for (const o of pl.results) {
    const ps = P[o.id] || [], rs = R[o.id] || []; if (!ps.length && !rs.length && !['confirmed', 'modified'].includes(o.status || '')) continue;
    const b = fx4BalCalc(o, ps, rs), d = parse(o.data, {}) || {}, ph = role === 'manager' ? '' : (((d.h) || {}).phone || '');
    const started = b.paid > 0 || b.wait > 0 || b.treated;
    if (b.rest > 0 && started && b.total > 0 && !b.hold) debt.push({ id: o.id, name: o.name, phone: ph, total: b.total, paid: b.paid, wait: b.wait, rest: b.rest, q: o.queue || '' });
    if (b.credit > 0) cred.push({ id: o.id, name: o.name, phone: ph, total: b.total, paid: b.paid, credit: b.credit, rfOpen: b.rfOpen, q: o.queue || '' });
  }
  debt.sort((x, y) => y.rest - x.rest); cred.sort((x, y) => y.credit - x.credit);
  return { debt, cred };
}
async function fx4PaySet(db, req, role) {
  /* W2: deleting / bouncing a payment that a refund relies on: warn, then cancel the open refund by the same amount */
  await fx7Init(db);
  const st = ['wait', 'ok', 'bounce', 'del'].includes(req.st) ? req.st : '';
  const row = st ? await db.prepare('SELECT * FROM pays WHERE id=?').bind(String(req.pid || '')).first() : null;
  let cut = 0;
  if (row && row.st === 'ok' && st && st !== 'ok') {
    const ok = Number((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM pays WHERE plan=? AND st='ok'`).bind(row.plan).first()).s) || 0, after = ok - (Number(row.amount) || 0);
    const R = (await db.prepare(`SELECT st, COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st IN ('open','paid') GROUP BY st`).bind(row.plan).all()).results, rp = Number((R.find(r => r.st === 'paid') || {}).s) || 0, ro = Number((R.find(r => r.st === 'open') || {}).s) || 0;
    if (rp + ro > after) {
      if (st === 'del' && rp > after) return { ok: false, error: 'از پول این پرداخت ' + Math.min(rp, Number(row.amount) || 0) + ' تومان به بیمار پس داده شده است؛ حذف آن ممکن نیست. اگر اشتباه ثبت شده، با حسابدار هماهنگ کنید.' };
      cut = Math.min(ro, rp + ro - after);
      if (!req.rfAck) return { ok: false, rfAck: 1, error: 'FX7RF|' + (rp + ro - after) + '|این پرداخت پشتوانه‌ی استرداد ثبت‌شده‌ی این بیمار است.' + (cut ? ' با ادامه، ' + cut + ' تومان از استرداد باز لغو می‌شود.' : '') + (rp > after ? ' چون ' + (rp - Math.max(0, after)) + ' تومان قبلاً به بیمار پس داده شده، بیمار به همین اندازه بدهکار می‌شود.' : '') };
    }
  }
  const out = await fx4PaySetCore(db, req, role);
  if (out && out.ok && cut > 0) {
    const rfs = (await db.prepare(`SELECT id, amount FROM refunds WHERE plan=? AND st='open' ORDER BY at DESC, id DESC`).bind(row.plan).all()).results, now = nowIso(), ops = []; let left = cut;
    for (const r of rfs) { if (left <= 0) break; const a = Number(r.amount) || 0, x = Math.min(a, left); left -= x;
      ops.push(x === a ? db.prepare(`UPDATE refunds SET st='cancel', note=COALESCE(note,'')||?, upd=? WHERE id=? AND st='open'`).bind(' — لغو: پرداخت پشتوانه ' + (st === 'del' ? 'حذف شد' : st === 'bounce' ? 'برگشت خورد' : 'به انتظار برگشت'), now, r.id)
        : db.prepare(`UPDATE refunds SET amount=amount-?, note=COALESCE(note,'')||?, upd=? WHERE id=? AND st='open'`).bind(x, ' — ' + x + ' تومان لغو (پرداخت پشتوانه تغییر کرد)', now, r.id)); }
    ops.push(fx7Ev(db, row.plan, 'fx7rf', 'استرداد باز کم شد', cut + ' تومان از استرداد باز لغو شد چون پرداخت پشتوانه‌ی آن ' + (st === 'del' ? 'حذف شد' : st === 'bounce' ? 'برگشت خورد' : 'دوباره در انتظار شد') + '.', req.by, role), bump(db));
    await db.batch(ops); out.fx7rf = cut;
  }
  return out;
}
/* fx4PaySet's own rule (called only by fx4PaySet): the period lock and the receipt-day cash close do not stop a cheque from being cashed or bounced later */
async function fx4PaySetCore(db, req, role) {
  const st = ['wait', 'ok', 'bounce', 'del'].includes(req.st) ? req.st : '';
  const row = st ? await db.prepare('SELECT * FROM pays WHERE id=?').bind(String(req.pid || '')).first() : null;
  if (row && row.kind !== 'chq' && (st === 'wait' || st === 'bounce')) return { ok: false, error: 'فقط چک وضعیت «در انتظار» یا «برگشتی» دارد.' };
  if (!row || row.kind !== 'chq' || st === 'del' || row.st === 'del' || row.st === st) return paySet(db, req, role);
  const set = await finSet(db); if (set.lockDay && tehranDay() <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' };
  const r = await db.prepare('UPDATE pays SET st=?, upd=?, note=CASE WHEN ?<>\'\' THEN ? ELSE note END WHERE id=? AND st<>\'del\'').bind(st, nowIso(), tcut(req.note, 300), tcut(req.note, 300), row.id).run();
  if (!r.meta.changes) return { ok: false, error: 'این پرداخت پیدا نشد.' };
  if (st === 'bounce') { try { await fx3Collect(db, row.plan, 'چک برگشتی ' + (Number(row.amount) || 0) + ' تومان' + (row.no ? ' (شماره ' + row.no + ')' : '')); } catch (e) { } }
  await bump(db).run();
  return { ok: true, pay: { patient: tcut(row.name, 60), kind: row.kind, amount: Number(row.amount) || 0, day: tehranDay(row.at), from: row.st, to: st } };
}
/* a voided invoice takes its counter payments with it */
async function fx4InvVoid(db, req) {
  const r = await fx4InvVoidCore(db, req); FX7_X = null; /* M5: the M4 cache of other services is rebuilt */
  return r;
}
/* fx4InvVoid's own rule (called only by fx4InvVoid) */
async function fx4InvVoidCore(db, req) {
  const o = await db.prepare('SELECT id, st FROM fin_inv WHERE id=?').bind(String(req.iid || '')).first();
  const r = await finInvVoid(db, req); if (!r || !r.ok || !o) return r;
  const now = nowIso(), u = await db.prepare(`UPDATE pays SET st='del', upd=?, note=COALESCE(note,'')||' — صورتحساب باطل شد' WHERE substr(id, 1, ?) = ? AND st<>'del'`).bind(now, ('iv-' + o.id.slice(0, 36) + '-').length, 'iv-' + o.id.slice(0, 36) + '-').run();
  if (u.meta.changes) { await bump(db).run(); FIN_SYNC_AT = 0; FIN_FP = ''; }
  return Object.assign({}, r, { pays: u.meta.changes || 0 });
}
/* paper-file money edits: never inside a closed period, and the change is written into the history */
function fx4ArcKeys(vs) { return (vs || []).map(v => [v.day, Number(v.cost) || 0, Number(v.paid) || 0, v.method || 'cash'].join('|')); }
async function fx4ArcCheck(db, req, role) {
  if (!req.id) return null;
  const o = await getRow(db, String(req.id)); if (!o) return null; const d = parse(o.data, {}) || {}; if (!(d.h && d.h.arc)) return null;
  const a = req.arc && typeof req.arc === 'object' ? req.arc : {}, td = tehranDay();
  const fx2amt = v => Math.max(0, Math.min(1e12, parseInt(fxNum(v).replace(/[^\d]/g, ''), 10) || 0));
  const nv = (Array.isArray(a.visits) ? a.visits : []).slice(0, 100).filter(x => x && typeof x === 'object' && isDay(x.day) && x.day <= td).map(x => ({ day: x.day, cost: fx2amt(x.cost), paid: fx2amt(x.paid), method: FX2_M[x.method] ? x.method : 'cash' }));
  const ov = ((d.arc || {}).visits) || [];
  const A = fx4ArcKeys(ov), B = fx4ArcKeys(nv), cnt = {}; A.forEach(k => cnt[k] = (cnt[k] || 0) + 1); const ch = [];
  B.forEach(k => { if (cnt[k]) cnt[k]--; else ch.push(k); }); Object.keys(cnt).forEach(k => { for (let i = 0; i < cnt[k]; i++) ch.push(k); });
  if (!ch.length) return { o, changed: 0 };
  const set = await finSet(db); if (set.lockDay && (ch.some(k => k.split('|')[0] <= set.lockDay) || ov.concat(nv).some(v => v.day <= set.lockDay))) return { error: 'مبلغ مراجعه‌های قبل از ' + set.lockDay + ' (دوره‌ی بسته‌شده‌ی حسابداری) تغییر نمی‌کند؛ با حسابدار هماهنگ کنید.' };
  const s = (L, i) => L.reduce((t, v) => t + (Number(v[i]) || 0), 0);
  return { o, changed: 1, txt: 'مبالغ پرونده‌ی کاغذی: جمع هزینه ' + s(ov, 'cost') + ' ← ' + s(nv, 'cost') + ' · جمع پرداخت ' + s(ov, 'paid') + ' ← ' + s(nv, 'paid') };
}
async function fx4UndCheck(db, req) {
  const r = await fx4UndCheckCore(db, req); if (r) return r;
  /* fix7a A9: «فکر می‌کند» only for a plan the patient has not signed (or a changed plan waiting for a new signature) */
  const id = req && req.record && req.record.id; if (!id) return null; const o = await getRow(db, String(id)); if (!o) return null;
  if (o.status === 'confirmed' || (o.status === 'modified' && !(parse(o.data, {}) || {}).fx4chg)) return { ok: false, error: 'طرح این بیمار تأیید و امضا شده است؛ «بیمار مردد است» برای او ممکن نیست. اگر منصرف شده، از صف نوبت‌دهی «انصراف داد» را بزنید.' };
  return null;
}
/* fx4UndCheck's own rule (called only by fx4UndCheck): a treated patient is not «undecided»: that would take the debt out of every list */
async function fx4UndCheckCore(db, req) {
  const id = req.record && req.record.id; if (!id) return null; const o = await getRow(db, String(id)); if (!o) return null;
  if (fx4Treated(o)) return { ok: false, error: 'این بیمار درمان را شروع کرده است؛ «بیمار مردد است» برای او ممکن نیست. برای درمان تازه طرح جدید بسازید.' };
  return null;
}

STAFF_ACTIONS.fx4Allow = 1; MGR_ACTIONS.fx4Allow = 1; ACC_ACTIONS.fx4Refund = 1; ACC_ACTIONS.fx4RefundCancel = 1;