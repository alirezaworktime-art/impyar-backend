/* ---------- lab7 (owner, 2026-11-03): fixes from the lab sweep (docs: implant/audits/2026-11-03-lab6.md) ---------- */
/* M1 / O2 / A1 / M3: moein rows follow the order's shape; a shape change never bills the same teeth twice; 'keep' re-price keeps the agreed unit price */
l6Make = async function (db, l, d, by, force) {
  const S = await l5Set(db), A = await l5Accts(db), acct = await l5AcctOf(db, l, d, S, A);
  if (!acct) return { ok: false, error: 'اول «طرف حساب» این سفارش را در «ویرایش سفارش» تعیین کنید.' };
  const isP = Array.isArray(d.parts) && d.parts.length > 0, parts = isP ? d.parts : [{ p: '', teeth: d.teeth || [], wtid: d.wtid, label: '' }];
  const rows = (await db.prepare(`SELECT * FROM lab_inv WHERE lab=? AND st<>'void' AND COALESCE(kind,'')=''`).bind(l.id).all()).results, ops = [], now = nowIso(); let first = null;
  const other = rows.filter(r => isP ? !r.part : !!r.part), allP = (d.partsOld || []).concat(d.parts || []), billed = new Set();
  for (const r of other) { if (!r.fac) { ops.push(db.prepare(`UPDATE lab_inv SET st='void', upd=? WHERE id=?`).bind(now, r.id)); continue; }
    (r.part ? ((allP.filter(p => p.p === r.part).pop() || {}).teeth || []) : (d.teeth || [])).forEach(k => billed.add(k)); }
  for (const p of parts) {
    const ex = rows.find(r => !other.includes(r) && (r.part || '') === (p.p || '')); if (ex && (!force || ex.fac)) { first = first || ex.id; continue; }
    const tt = (p.teeth || []).filter(k => !billed.has(k)); if (!ex && billed.size && !tt.length) continue;
    const pr = await l5Price(db, l, Object.assign({}, d, { teeth: tt, wtid: p.wtid || d.wtid }), acct, A); if (p.label) pr.lines.forEach(x => { x.t += ' — ' + p.label; });
    if (ex && force === 'keep') { const ln = parse(ex.lines, []) || []; if (ln[0] && pr.lines[0]) { pr.lines[0].p = Number(ln[0].p) || 0; pr.lines[0].amt = Math.round(pr.lines[0].p * pr.lines[0].q + Number(pr.lines[0].b || 0)); } else if (ln.length && !pr.lines.length) pr.lines = ln; }
    const mat = ex ? Number(ex.mat) || 0 : 0, dpct = ex ? Number(ex.dpct) || 0 : 0, sum = pr.lines.reduce((s, x) => s + x.amt, 0) + mat, disc = Math.round(sum * dpct / 100), vat = Math.round((sum - disc) * (Number(S.vat) || 0) / 100);
    if (ex) { ops.push(db.prepare('UPDATE lab_inv SET acct=?, lines=?, sum=?, disc=?, vat=?, total=?, note=?, upd=? WHERE id=?').bind(acct, JSON.stringify(pr.lines), sum, disc, vat, sum - disc + vat, pr.note || ex.note || '', now, ex.id)); first = first || ex.id; }
    else { const id = uuid(); first = first || id; ops.push(db.prepare(`INSERT INTO lab_inv (id,no,lab,acct,at,day,lines,sum,disc,vat,total,st,note,by,upd,part,mat,dpct) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM lab_inv),?,?,?,?,?,?,0,?,?,'open',?,?,?,?,0,0)`).bind(id, l.id, acct, now, tehranDay(), JSON.stringify(pr.lines), sum, vat, sum + vat, pr.note || '', tcut(by, 60) || 'لابراتوار', now, p.p || null)); }
  }
  if (ops.length) await db.batch(ops);
  return { ok: true, id: first };
};
/* M6: invoice discount is taken before VAT */
l6FacSum = async function (db, fid) {
  const f = await db.prepare('SELECT * FROM lab_fac WHERE id=?').bind(fid).first(); if (!f) return;
  const r = await db.prepare(`SELECT COALESCE(SUM(total),0) s FROM lab_inv WHERE fac=? AND st<>'void' AND COALESCE(kind,'')<>'fdisc'`).bind(fid).first(), S = await l5Set(db);
  const disc = Math.min(Number(f.disc) || 0, r.s), dv = Math.round(disc * (Number(S.vat) || 0) / 100), cut = Math.min(r.s, disc + dv);
  await db.batch([db.prepare('UPDATE lab_fac SET sum=?, disc=?, total=? WHERE id=?').bind(r.s, disc, r.s - cut, fid), db.prepare(`UPDATE lab_inv SET sum=?, vat=?, total=?, upd=? WHERE fac=? AND kind='fdisc'`).bind(-disc, -(cut - disc), -cut, nowIso(), fid)]);
};
{ const _l6 = lab6; lab6 = async function (db, req, role, me, sup) {
  const op = String(req.op || '');
  if (op === 'test' || op === 'testClear') { if (!sup && !me.recep) return { ok: false, error: 'ارسال جهت تست با حساب سرپرست یا پذیرش لابراتوار است.' }; }
  if (op === 'invSet') { const i = await db.prepare('SELECT fac, mat, dpct FROM lab_inv WHERE id=?').bind(String(req.id || '')).first(); if (i && !i.fac && ((Number(i.mat) || 0) || (Number(i.dpct) || 0))) return { ok: false, error: 'این ردیف هزینه‌ی متریال یا درصد تخفیف دارد؛ از «دفتر معین فاکتورها» ویرایش کنید.' }; }
  if (op === 'madd' && sup) { await l6Init(db); const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); const d = l ? parse(l.data, {}) || {} : {};
    if (l && d.del) return { ok: false, error: 'این سفارش حذف شده است.' };
    const acct = String(req.acct || d.acct || ''); if (l && acct && !(await db.prepare('SELECT 1 x FROM lab_acct WHERE id=?').bind(acct).first())) return { ok: false, error: 'طرف حساب پیدا نشد.' }; }
  const r = await _l6(db, req, role, me, sup);
  try {
    if (r && r.ok && op === 'madd') { const S = await l5Set(db), v = Number(S.vat) || 0; if (v) await db.prepare(`UPDATE lab_inv SET vat=ROUND(sum*?/100.0), total=sum+ROUND(sum*?/100.0) WHERE id=(SELECT id FROM lab_inv WHERE lab=? AND kind='manual' ORDER BY no DESC LIMIT 1)`).bind(v, v, String(req.lid || '')).run(); }
    if (r && r.ok && op === 'facMake' && r.id) await l6FacSum(db, r.id);
  } catch (e) { }
  return r; }; }

async function taskDone(db, req) {
  if (req.undo) { const t0 = await db.prepare('SELECT plan FROM tasks WHERE id=?').bind(String(req.id || '')).first(); if (t0 && t0.plan) { const pq = await db.prepare('SELECT queue FROM plans WHERE id=?').bind(t0.plan).first(); if (pq && pq.queue === 'lost') return { ok: false, error: 'بیمار انصراف داده؛ از «برگرداندن انصراف» استفاده کنید' }; } }
  const r = await db.prepare(`UPDATE tasks SET done=?, doneAt=?, note=?, by=? WHERE id=?`).bind(req.undo ? 0 : 1, req.undo ? '' : nowIso(), tcut(req.note, 300), tcut(req.by, 60), String(req.id || '')).run();
  if (!r.meta.changes) return { ok: false, error: 'این مورد پیدا نشد.' };
  const tk = await db.prepare('SELECT * FROM tasks WHERE id=?').bind(String(req.id || '')).first();
  await db.prepare(`UPDATE appts SET st=? WHERE task=? AND st IN ('set','done')`).bind(req.undo ? 'set' : 'done', String(req.id || '')).run();
  if (tk && tk.kind === 'fol4' && !req.undo) { const po = await getRow(db, tk.plan); if (po && po.queue === 'undecided' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='fol3' AND done=0`).bind(tk.plan).first())) await taskIns(db, po, 'fol3', addDays(60), (parse(po.lost, {}) || {}).r || '').run(); }
  if (tk && tk.kind === 'recall' && !req.undo && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(tk.plan).first()))
    await db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(uuid(), tk.plan, tk.name, tk.phone, 'recall', addMonths(12, isDay(tk.due) && tk.due > addMonths(-1) ? tk.due : undefined), nowIso(), 'چکاپ سالانه').run();
  await bump(db).run();
  return { ok: true };
}
async function setPhoto(db, req) {
  const v = String(req.photo || '');
  if (v && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 600000)) return { ok: false, error: 'عکس نامعتبر یا خیلی بزرگ است.' };
  const r = await db.prepare('UPDATE plans SET photo=? WHERE id=?').bind(v, String(req.id || '')).run();
  if (!r.meta.changes) return { ok: false, error: 'این بیمار پیدا نشد؛ اول طرح را ذخیره کنید.' };
  return { ok: true };
}
async function settleDone(db, req) {
  const o = await getRow(db, req.id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.settle !== 'pending') return { ok: false, error: 'تسویه‌ی این بیمار قبلاً ثبت شده است.' };
  const sg = parse(o.surg, null) || {};
  if (req.actual !== undefined && (req._role === 'consultant' || req._role === 'manager') && !sg.arc) { const ac = Math.round(Number(req.actual)); if (Number.isFinite(ac) && ac >= 0 && ac < 1e13 && ac !== Number(sg.actual)) { await db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, nowIso(), tcut(req.by, 60), req._role, 'fx5ac', 'fin', 'هزینه‌ی جراحی هنگام تسویه دوباره حساب شد', 'از ' + (Number(sg.actual) || 0) + ' به ' + ac).run(); sg.fx4ac = { from: Number(sg.actual) || 0, to: ac, at: nowIso() }; sg.actual = ac; sg.diff = ac - (Number(sg.planned) || 0); } } /* fx4: counted again by the person who settles */
  const P = (Array.isArray(req.pays) ? req.pays : []).slice(0, 24).map(cleanPay), open = (Number(sg.diff) || 0) - (Number(sg.settledDiff) || 0);
  for (const p of P) {
    if (!p.kind || !p.amount) return { ok: false, error: 'نوع و مبلغ پرداخت را درست وارد کنید.' };
    if (p.kind === 'chq' && !p.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; { const e1 = id1Chq(p); if (e1) return { ok: false, error: e1 }; }
  }
  if (P.length && !(open > 0)) return { ok: false, error: 'برای این بیمار مبلغی برای دریافت نمانده است.' };
  const rfq = req.refund && typeof req.refund === 'object' ? req.refund : null, rfa = rfq ? Math.max(0, Math.min(1e13, parseInt(String(rfq.amount || '').replace(/[^\d]/g, ''), 10) || 0)) : 0;
  if (rfq && !(open < 0)) return { ok: false, error: 'این بیمار بستانکار نیست.' };
  if (rfq && (!rfa || rfa > -open)) return { ok: false, error: 'مبلغ استرداد درست نیست.' };
  if (P.length && P.reduce((a, p) => a + p.amount, 0) > open) return { ok: false, error: 'جمع مبلغ‌ها از اختلاف بیشتر است.' };
  { const wq = req.waive && typeof req.waive === 'object' ? req.waive : null, wv = wq ? Math.max(0, Math.min(1e13, parseInt(String(wq.amount || '').replace(/[^\d]/g, ''), 10) || 0)) : 0; /* fx4: free (waived) part of a higher surgery cost */
    if (wq) { if (!(open > 0)) return { ok: false, error: 'برای این بیمار مبلغی برای بخشودن نمانده است.' }; if (!wv) return { ok: false, error: 'مبلغ رایگان را وارد کنید.' }; if (tcut(wq.note, 300).length < 3) return { ok: false, error: 'دلیل رایگان بودن را بنویسید.' }; if (wv + P.reduce((a, p) => a + p.amount, 0) > open) return { ok: false, error: 'مبلغ رایگان و دریافتی از اختلاف بیشتر است.' };
      sg.waived = (Number(sg.waived) || 0) + wv; sg.waiveNote = tcut(wq.note, 300); req._wv = wv; } }
  if (rfa) { const pb = await fx4Bal(db, Object.assign({}, o, { surg: JSON.stringify(sg) })); if (rfa > pb.credit) return { ok: false, error: pb.credit > 0 ? 'حداکثر استرداد ' + pb.credit + ' تومان است (پرداختی بیمار منهای هزینه‌ی تازه‌ی درمان). باقی را «از مانده کم شود» ثبت کنید.' : (pb.rest > 0 ? 'بیمار با هزینه‌ی تازه‌ی درمان هنوز ' + pb.rest + ' تومان بدهکار است (یا چک در راه دارد)' : 'پرداختی بیمار از هزینه‌ی تازه‌ی درمان بیشتر نیست' + (pb.rfOpen ? ' (استرداد باز ' + pb.rfOpen + ' تومان قبلاً ثبت شده)' : '')) + '؛ «از مانده کم شود» را انتخاب کنید.' }; } /* fx4 */
  if (rfa) { const pr0 = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM pays WHERE plan=? AND st='ok'").bind(o.id).first(), rf0 = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st<>'cancel'").bind(o.id).first(), cr = (Number(pr0.s) || 0) - (Number(rf0.s) || 0); /* fx3 */
    if (rfa > cr) return { ok: false, error: 'مبلغ استرداد از پولی که بیمار واقعاً پرداخته بیشتر است' + (cr > 0 ? ' (حداکثر ' + cr + ' تومان)' : '؛ بیمار پرداختی ندارد') + '. باقی را «کم از بدهی» ثبت کنید.' }; }
  const now = nowIso(), by = tcut(req.by, 60), sn = (Number(sg.settleN) || 0) + 1;
  sg.settledAt = now; sg.settleNote = tcut(req.note, 500); sg.settleBy = by; sg.settledDiff = Number(sg.diff) || 0; sg.settleN = sn;
  if (rfa) sg.refund = { amount: rfa, at: now, by };
  const ops = [db.prepare(`UPDATE plans SET settle='done', surg=? WHERE id=? AND settle='pending'`).bind(JSON.stringify(sg), o.id), bump(db)];
  P.forEach((p, i) => ops.push(db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind('st-' + o.id + '-' + sn + '-' + i, o.id, o.name || '', p.kind, 's', p.amount, p.due, p.no, p.bank, p.kind === 'chq' ? 'wait' : 'ok', now, by, p.note || 'تسویه‌ی اختلاف جراحی', now, p.pos)));
  { const got = P.reduce((a, p) => a + p.amount, 0) + (req._wv || 0); if (open > 0 && got < open) ops.push(taskIns(db, o, 'collect', tehranDay(), tcut('تسویه‌ی اختلاف جراحی: ' + (open - got) + ' تومان مانده' + (req.note ? ' — ' + req.note : ''), 300))); } /* fx3 */
  if (rfa) ops.push(db.prepare('INSERT OR IGNORE INTO refunds (id,plan,name,amount,note,st,by,at,paidAt,paidBy,method,upd) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind('rf-' + o.id + '-' + sn, o.id, o.name || '', rfa, tcut(rfq.note, 300), 'open', by, now, '', '', '', now));
  await db.batch(ops);
  return { ok: true };
}