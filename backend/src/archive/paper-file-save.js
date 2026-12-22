/* one surgery session per treatment day of a paper file */
function paperFileSessionsFromLines(lines, now, hdoc) {
  const by = {}; lines.forEach(l => { (by[l.day] = by[l.day] || []).push(l); });
  const S = Object.keys(by).sort().map((day, i) => {
    const L = by[day], solo = L.find(l => ARC6_SOLO[l.k]), imp = {}, sel = [];
    L.filter(l => l.k === 'imp' || l.k === 'sub' || l.k === 'reimp').forEach(l => l.teeth.forEach(t => { let k = t; while (imp[k]) k += 'b'; const m = l.imp[t] || {}; imp[k] = { b: m.b || '', sys: '', g: getImplantBrandGroup(m.b), d: m.d || '', l: m.l || '', ht: '', hs: '', rs: (l.k === 'reimp' || l.ri > 0) ? 'redo' : 'new', note: (l.k === 'reimp' || l.ri > 0) ? 'پرونده‌ی کاغذی — کاشت مجدد' : 'پرونده‌ی کاغذی' }; if (l.k === 'imp' && !(l.ri > 0)) sel.push(t); }));
    const s = sel.length ? { imp: { sel: [...new Set(sel)] } } : {};
    return { n: i + 1, at: day + 'T10:00:00+03:30', jalali: formatJalaliDay(day), savedAt: now, by: (solo || L[0]).doc || hdoc || '', asst: '', sa: {}, sa2: {}, s, imp, fu: [], uncN: L.filter(l => l.k === 'unc').reduce((a, l) => a + l.n, 0),
      arcL: L.map(l => ({ id: l.id, k: l.k, txt: l.txt, n: l.n, teeth: l.teeth, doc: l.doc, sut: l.sut })), note: 'از پرونده‌ی کاغذی (بایگانی)', arc: 1 };
  });
  /* «فیل اولیه»: rs = fail, counted by the failure reports; the fixture still leaves the store */
  try { S.forEach(ses => { const day = String(ses.at || '').slice(0, 10), used = {};
    lines.filter(l => l.day === day && (l.k === 'imp' || l.k === 'sub' || l.k === 'reimp')).forEach(l => (l.teeth || []).forEach(t => { if (!((l.imp || {})[t] || {}).f) return;
      const k = Object.keys(ses.imp || {}).find(x => !used[x] && x.replace(/b+$/, '') === t); if (!k) return; used[k] = 1; ses.imp[k].rs = 'fail'; ses.imp[k].note = 'پرونده‌ی کاغذی — فیل اولیه'; })); }); } catch (e) { console.error('m2 fail', e && e.message); }
  return S;
}
const describePaperFileMoneyChanges = (o, n) => {
  const t = []; if (!o) return '';
  if (o.cost !== n.cost) t.push('هزینه ' + o.cost + ' ← ' + n.cost);
  if (o.dc !== n.dc || o.dd !== n.dd) t.push('تخفیف کلینیک ' + o.dc + ' ← ' + n.dc + ' / پزشک ' + o.dd + ' ← ' + n.dd);
  if (o.settled !== n.settled) t.push(n.settled ? 'حساب تسویه است' : 'تیک «حساب تسویه است» برداشته شد');
  if (o.rem !== n.rem) t.push('مانده‌ی بدهی طبق پرونده ' + (o.rem == null ? '—' : o.rem) + ' ← ' + (n.rem == null ? '—' : n.rem));
  return t.join(' · ');
};
/* m33 (owner, 2026-11-16): «بیمار مشابه»: who was found (file no., last digits of mobile, entry date, what matched), so a namesake can be told apart; '' when nobody can be described */
async function describeSimilarPatients(db, a, dup) {
  try {
    const nn = normN(a.name), ph = getLastTenPhoneDigits(a.phone), ni = String(a.nid || '').replace(/[^\d]/g, '');
    const parts = [];
    for (const d of dup.slice(0, 5)) { const o = await getRow(db, d.id); if (!o) continue; const x = parse(o.data, {}) || {}, h = x.h || {};
      const p = getLastTenPhoneDigits(h.phone), n2 = String(o.nid || h.nid || '').replace(/[^\d]/g, ''), why = [];
      if (nn && normN(o.name) === nn) why.push('نام'); if (ph.length === 10 && p === ph) why.push('موبایل'); if (ni.length >= 8 && n2 === ni) why.push('کد ملی');
      const f = d.f || h.file || h.pfile || '', day = String(o.createdAt || '').slice(0, 10);
      parts.push([o.name || d.name || '', f ? 'پرونده ' + f : 'بدون شماره پرونده', p ? 'موبایل …' + p.slice(-4) : 'بدون موبایل', n2 ? 'کد ملی …' + n2.slice(-3) : '', day ? 'ثبت ' + day : '', why.length ? 'یکسان: ' + why.join(' و ') : ''].filter(Boolean).join('، ')); }
    return parts.join(' ؛ ');
  } catch (e) { console.error('m33 dup', e && e.message); return ''; }
}
/* checks the whole paper-file form (a) and writes the patient, the payments and the balance; called only by savePaperFile, which adds the stock, the file kind and the follow-up tasks */
async function writePaperFile(db, req, a, role) {
  if (!['staff', 'consultant', 'accountant'].includes(role)) return { ok: false, error: 'پرونده‌ی کاغذی را منشی، مشاور یا حسابدار ویرایش می‌کند.' };
  if (role === 'accountant' && !req.id) return { ok: false, error: 'ورود پرونده‌ی تازه با منشی یا مشاور است؛ حسابدار اطلاعات مالی پرونده را ویرایش می‌کند.' };
  await initPaymentMethodColumn(db);
  const who = tcut(req.by, 60) || '', now = nowIso(), td = tehranDay();
  const h = { name: tcut(a.name, 200), phone: tcut(normalizeDigitsAndTrim(a.phone), 30), nid: tcut(normalizeDigitsAndTrim(a.nid), 30), age: tcut(normalizeDigitsAndTrim(a.age), 10), city: tcut(a.city, 60), doc: tcut(a.doc, 80), pfile: normalizeDigitsAndTrim(a.pfile) };
  if (!h.name) return { ok: false, error: 'نام بیمار را بنویسید.' };
  if (h.pfile && !FX_FILE_RE.test(h.pfile)) return { ok: false, error: 'شماره پرونده‌ی کاغذی را درست بنویسید (حداکثر ۲۰ حرف؛ عدد، حرف، / یا -).' };
  const LL = checkPaperFileLines(a.lines, td); if (LL.err) return { ok: false, error: LL.err, line: LL.line };
  const lines = LL.lines, cost = lines.reduce((s, l) => s + l.amt, 0);
  const DQ = checkPaperFileDiscount(a.disc, cost); if (DQ.err) return { ok: false, error: DQ.err };
  const net = cost - DQ.dc - DQ.dd, settled = !!a.settled, rem = a.rem === '' || a.rem == null ? null : parsePaperFileAmount(a.rem);
  if (settled && rem) return { ok: false, error: '«حساب تسویه است» و «مانده‌ی بدهی طبق پرونده» با هم نمی‌شوند؛ یکی را بزنید.' };
  if (rem != null && rem > net) return { ok: false, error: 'مانده‌ی بدهی طبق پرونده از هزینه‌ی خالص (' + net + ') بیشتر است.' };
  const PP = checkPaperFilePayments(a.pays, td); if (PP.err) return { ok: false, error: PP.err };
  const id0 = tcut(req.id, 80), o = id0 ? await getRow(db, id0) : null;
  if (id0 && !o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const d = o ? (parse(o.data, {}) || {}) : null; if (o && !(d.h && d.h.arc)) return { ok: false, error: 'این پرونده از بایگانی کاغذی نیست.' };
  const a0 = (d && d.arc) || {}, old = o ? (a0.v6 ? { cost: Number(a0.cost) || 0, dc: Number(a0.dc) || 0, dd: Number(a0.dd) || 0, settled: !!a0.settled, rem: a0.rem == null ? null : Number(a0.rem) } : { cost: d.fx4c ? (Number(a0.vt) || 0) : (Number(o.total) || 0), dc: 0, dd: 0, settled: false, rem: null }) : null;
  const oldNet = old ? old.cost - old.dc - old.dd : 0;
  if (o && oldNet !== net && Number(req.ackTotal) !== net) return { ok: false, ack: 'total', error: 'A6TOT|' + oldNet + '|' + net };
  if (!o && !req.ackDup) { /* the same patient entered before (name, mobile or national id) */
    const nn = normN(h.name), ph = getLastTenPhoneDigits(h.phone), ni = String(h.nid || '').replace(/[^\d]/g, '');
    const { results } = await db.prepare(`SELECT id, name, nid, CASE WHEN json_valid(data) THEN json_extract(data,'$.h.phone') END ph, CASE WHEN json_valid(data) THEN COALESCE(json_extract(data,'$.h.file'), json_extract(data,'$.h.pfile')) END f FROM plans`).all();
    const hit = results.filter(r => (nn && normN(r.name) === nn) || (ph.length === 10 && getLastTenPhoneDigits(r.ph) === ph) || (ni.length >= 8 && String(r.nid || '').replace(/[^\d]/g, '') === ni)).slice(0, 5);
    if (hit.length) { const dup = hit.map(r => ({ id: r.id, name: r.name || '', f: r.f || '' }));
      return { ok: false, ack: 'dup', dup, error: 'A6DUP|' + (await describeSimilarPatients(db, a, dup) || hit.map(r => r.name + (r.f ? ' (پرونده ' + r.f + ')' : '')).join('، ')) }; }
  }
  if (h.pfile) { const ex10 = await findPlanByFileNumber(db, h.pfile, o ? o.id : ''); if (ex10) return { ok: false, error: 'شماره پرونده‌ی ' + h.pfile + ' قبلاً به «' + (ex10.name || 'بیمار دیگر') + '» داده شده است.' }; h.file = h.pfile; if (/^\d{1,7}$/.test(h.pfile) && Number(h.pfile) > await highestFileNumber(db)) await kvSet(db, 'xl:fileno', h.pfile).run(); } /* arc10: the paper number is the site file number */
  if (h.pfile && !req.ackFile) { const ex = await db.prepare("SELECT id, name FROM plans WHERE json_valid(data) AND CAST(json_extract(data,'$.h.pfile') AS TEXT)=? AND id<>? LIMIT 1").bind(h.pfile, o ? o.id : '').first();
    if (ex) return { ok: false, ack: 'file', error: 'A6FILE|' + h.pfile + '|' + (ex.name || '') }; }
  const set = await loadFinanceSettings(db), lock = set.lockDay || '';
  const first = lines.map(l => l.day).concat(PP.pays.map(p => p.day)).sort()[0] || (o ? (a0.day || td) : td);
  /* payments: kept by id; new ones added, changed ones updated, removed ones soft-deleted */
  const cur = o ? (await db.prepare(`SELECT id, amount, at, meth, pos, bank, no, due, note, st FROM pays WHERE plan=? AND kind='arc' AND st<>'del'`).bind(o.id).all()).results : [];
  const C = {}; cur.forEach(p => C[p.id] = p); const pops = [], pc = { add: 0, upd: 0, del: 0 }, nm = h.name, pid = o ? o.id : 'arc-' + uuid();
  for (const p of PP.pays) {
    const c = C[p.id], at = p.day + 'T08:30:00.000Z', note = buildPriorPaymentNote(p);
    if (c) { delete C[p.id];
      if (Number(c.amount) === p.amount && tehranDay(c.at) === p.day && (c.meth || '') === p.meth && (c.pos || '') === p.pos && (c.bank || '') === p.bank && (c.no || '') === p.no && (c.due || '') === p.due && (c.note || '') === note) continue;
      if (lock && (tehranDay(c.at) <= lock || p.day <= lock)) return { ok: false, error: 'پرداخت‌های قبل از ' + lock + ' (دوره‌ی بسته‌شده‌ی حسابداری) تغییر نمی‌کند؛ با حسابدار هماهنگ کنید.' };
      pops.push(db.prepare('UPDATE pays SET amount=?, at=?, meth=?, pos=?, bank=?, no=?, due=?, note=?, name=?, upd=? WHERE id=?').bind(p.amount, at, p.meth, p.pos, p.bank, p.no, p.due, note, nm, now, p.id)); pc.upd++;
    } else {
      const ex = await db.prepare('SELECT plan, st FROM pays WHERE id=?').bind(p.id).first();
      if (ex && ex.plan !== pid) return { ok: false, error: 'شناسه‌ی پرداخت تکراری است؛ صفحه را تازه کنید.' };
      if (ex) continue; /* already saved by an earlier attempt of this same save */
      if (lock && p.day <= lock) return { ok: false, error: 'پرداخت با تاریخ قبل از ' + lock + ' (دوره‌ی بسته‌شده) ثبت نمی‌شود.' };
      pops.push(db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(p.id, pid, nm, 'arc', 's', p.amount, p.due, p.no, p.bank, 'ok', at, who, note, now, p.pos, p.meth)); pc.add++;
    }
  }
  for (const c of Object.values(C)) { if (lock && tehranDay(c.at) <= lock) return { ok: false, error: 'پرداخت‌های قبل از ' + lock + ' (دوره‌ی بسته‌شده‌ی حسابداری) حذف نمی‌شود.' }; pops.push(db.prepare(`UPDATE pays SET st='del', upd=?, note=COALESCE(note,'')||' — حذف از فرم پرونده‌ی کاغذی' WHERE id=?`).bind(now, c.id)); pc.del++; }
  if (lock && o && (old.cost !== cost || old.dc !== DQ.dc || old.dd !== DQ.dd) && (a0.day || first) <= lock) return { ok: false, error: 'هزینه و تخفیف پرونده‌ای که در دوره‌ی بسته‌شده (' + lock + ') ثبت شده تغییر نمی‌کند؛ با حسابدار هماهنگ کنید.' };
  const arc = { v6: 1, lines, disc: DQ.disc, dc: DQ.dc, dd: DQ.dd, cost, net, settled, rem, imp: a0.v6 ? a0.imp || 0 : 0, vt: net, other: tcut(a.other, 2000), note: tcut(a.note, 3000), day: first, visits: [], vt0: a0.v6 ? undefined : (a0.vt != null ? a0.vt : undefined), gd: cleanClinicDiscount(a.gd), msgs: cleanPaperFileMessages(a.msgs) }; /* arc10 */
  delete arc.vt0;
  const sessions = paperFileSessionsFromLines(lines, now, h.doc);
  let money = describePaperFileMoneyChanges(old, { cost, dc: DQ.dc, dd: DQ.dd, settled, rem }); if (pc.add + pc.upd + pc.del) money = [money, 'پرداخت‌های قبلی: ' + [pc.add ? pc.add + ' افزوده' : '', pc.upd ? pc.upd + ' ویرایش' : '', pc.del ? pc.del + ' حذف' : ''].filter(Boolean).join('، ')].filter(Boolean).join(' · ');
  if (o) { /* edit: patient data, treatment lines, money; sessions done later on the site stay */
    d.h = Object.assign(d.h || {}, h, { arc: 1 }); if (!h.pfile) delete d.h.pfile;
    const a8 = await changePaperFileNextStage(db, o, a0, a, lines, h, who, now, td); if (a8.err) return { ok: false, error: a8.err }; d.arc = Object.assign(arc, { at: a0.at || now, by: a0.by || '', upd: now, updBy: who, open: a8.open, type: a8.type, stage: a8.stage });
    const sg0 = parse(o.surg, null), keep = ((sg0 && sg0.sessions) || []).filter(x => x && !x.arc);
    const all = sessions.concat(keep).sort((p, q) => String(p.at) < String(q.at) ? -1 : 1).map((x, i) => Object.assign(x, { n: i + 1 }));
    let sg = null; if (all.length) { sg = Object.assign({ planned: 0, actual: 0, diff: 0 }, sg0 || {}, { sessions: all, arc: 1 }); sg.finished = (a8.open && a8.stage === 'impw') ? false : (a0.stage === 'impw' ? true : (sg0 ? sg0.finished !== false : true)); /* arc9 */ sg.lastDay = all.map(x => tehranDay(x.at) || String(x.at).slice(0, 10)).sort().pop(); if (!sg.finishedAt) sg.finishedAt = sg.lastDay + 'T12:00:00Z'; if (!sg.dis) sg.dis = { at: now, by: who, care: false, note: 'بایگانی (پرونده‌ی کاغذی)' }; }
    await db.batch([db.prepare('UPDATE plans SET name=?, nid=?, data=?, surg=?, surgN=?, updatedAt=? WHERE id=?').bind(h.name, h.nid, JSON.stringify(d), sg ? JSON.stringify(sg) : '', all.length, now, o.id), ...pops, bump(db)]);
    if (!d.fx4c) await db.prepare('UPDATE plans SET total=? WHERE id=?').bind(net, o.id).run();
    await syncPaperFileBalance(db, o.id); FIN_FP = ''; FIN_SYNC_AT = 0;
    return { ok: true, id: o.id, edit: 1, money };
  }
  const open = !!a.open, type = PR2_TYPES.includes(a.type) ? a.type : 'fix', P = getProsthesisPath(type);
  let st = String(a.stage || ''), task = '', mo = 0;
  if (open) { if (ARC6_ST[st]) { [task, mo] = ARC6_ST[st]; st = P.includes('heal') ? 'heal' : P[0]; } else if (!P.includes(st) || st === 'done') return { ok: false, error: 'مرحله‌ی فعلی درمان را انتخاب کنید.' }; }
  const last = lines.map(l => l.day).sort().pop() || td;
  let due = isDay(a.due) ? a.due : (task === 'suture' ? addDays(14, last) : addMonths(mo || 3, last)); if (due < td) due = td; /* never overdue on the day it is entered */
  const data = { h: Object.assign({}, h, { arc: 1, date: formatJalaliDay(first) }), arc: Object.assign(arc, { at: now, by: who, open, type, stage: open ? String(a.stage || '') : '' }), s: {}, status: 'confirmed', updatedAt: now };
  if (!h.pfile) delete data.h.pfile;
  const surg = sessions.length ? { sessions, finished: true, finishedAt: last + 'T12:00:00Z', lastDay: last, planned: 0, actual: 0, diff: 0, arc: 1, dis: { at: now, by: who, care: false, note: 'بایگانی (پرونده‌ی کاغذی)' } } : null;
  const row = { id: pid, name: h.name, nid: h.nid, status: 'confirmed', jalali: formatJalaliDay(first), total: net, edits: 0, createdAt: now, updatedAt: now, queue: surg ? 'surgdone' : 'done', queuedAt: now, doneAt: now, doneDay: td,
    data: JSON.stringify(data), surg: surg ? JSON.stringify(surg) : '', surgN: sessions.length, surgAt: surg ? now : '' };
  const pros = open ? { type, stage: st, at: now, ready: '', arc: 1, log: [{ k: st, at: now, by: who, note: 'ورود از پرونده‌ی کاغذی (بایگانی)؛ ادامه‌ی درمان' }] }
    : { type, stage: 'done', at: now, arc: 1, log: [{ k: 'done', at: now, by: who, note: 'پرونده‌ی کاغذی؛ درمان قبلاً تمام شده' }] };
  const ops = [putRow(db, row), db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pros), pid), ...pops, bump(db)];
  if (task) ops.push(taskIns(db, row, task, due, task === 'book' ? 'cont' : lines.filter(l => l.k === 'imp').flatMap(l => l.teeth).join(','), h.phone));
  if (task === 'book') { ops.push(db.prepare("UPDATE plans SET queue='surgpart' WHERE id=?").bind(pid)); if (surg) ops.push(db.prepare("UPDATE plans SET surg=json_set(surg,'$.finished',json('false')) WHERE id=?").bind(pid)); } /* arc9: the rest of the surgery is still to come */
  await db.batch(ops);
  await syncPaperFileBalance(db, pid); FIN_FP = ''; FIN_SYNC_AT = 0;
  return { ok: true, id: pid, money };
}