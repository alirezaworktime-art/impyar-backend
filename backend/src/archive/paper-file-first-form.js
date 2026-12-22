async function writeFirstFormPaperFile(db, req, role) {
  if (role !== 'staff' && role !== 'consultant') return { ok: false, error: 'پرونده‌ی کاغذی را پذیرش (منشی) یا مشاور وارد می‌کند.' };
  const a = req.arc && typeof req.arc === 'object' ? req.arc : {}, who = tcut(req.by, 60) || '', now = nowIso(), td = tehranDay();
  const h = { name: tcut(a.name, 200), phone: tcut(normalizeDigitsAndTrim(a.phone), 30), nid: tcut(normalizeDigitsAndTrim(a.nid), 30), age: tcut(normalizeDigitsAndTrim(a.age), 10), city: tcut(a.city, 60), doc: tcut(a.doc, 80), file: normalizeDigitsAndTrim(a.file) };
  if (!h.name) return { ok: false, error: 'نام بیمار را بنویسید.' };
  if (h.file && !FX_FILE_RE.test(h.file)) return { ok: false, error: 'شماره پرونده را درست بنویسید (حداکثر ۲۰ حرف؛ عدد، حرف، / یا -).' };
  const okDay = v => isDay(v) && v <= td ? v : '';
  const imps = (Array.isArray(a.imps) ? a.imps : []).slice(0, 40).filter(x => x && typeof x === 'object' && /^(UR|UL|LL|LR)[1-8]$/.test(String(x.t)))
    .map(x => ({ t: String(x.t), b: tcut(x.b, 60), sys: tcut(x.sys, 60), g: ['ir', 'ko', 'it', 'sw', 'rt'].includes(x.g) ? x.g : '', d: tcut(normalizeDigitsAndTrim(x.d), 8), l: tcut(normalizeDigitsAndTrim(x.l), 8), day: okDay(x.day), by: tcut(x.by, 80) }));
  const day0 = okDay(a.day);
  const A3 = buildPaperSurgerySessions(a, td, now, h.doc); if (A3 && A3.error) return { ok: false, error: A3.error }; const A3d = Array.isArray(A3) ? A3.map(x => x.at.slice(0, 10)) : null; /* arc3 */
  const arc = { imps, other: tcut(a.other, 2000), note: tcut(a.note, 3000), day: day0 };
  const fx2amt = v => Math.max(0, Math.min(1e12, parseInt(normalizeDigitsAndTrim(v).replace(/[^\d]/g, ''), 10) || 0)); /* fx2 */
  const visits = (Array.isArray(a.visits) ? a.visits : []).slice(0, 100).filter(x => x && typeof x === 'object' && okDay(x.day)).map(x => ({ day: okDay(x.day), svc: tcut(x.svc, 120), teeth: tcut(x.teeth, 80), doc: tcut(x.doc, 80), cost: fx2amt(x.cost), paid: fx2amt(x.paid), method: FX2_M[x.method] ? x.method : 'cash', no: tcut(x.no, 40), note: tcut(x.note, 300) })).sort((p, q) => p.day < q.day ? -1 : 1);
  arc.visits = visits; const vTotal = visits.reduce((s, x) => s + x.cost, 0); arc.vt = vTotal; /* fx4 */ const aCost = parseLatinDigitAmount(a.cost); if (aCost) arc.cost = aCost; const aTotal = aCost || vTotal; /* arc4 */
  // one surgery session per surgery day (the implant card, the surgery report and the prosthesis use these)
  const byDay = {}; imps.forEach(x => { const k = x.day || day0 || td; (byDay[k] = byDay[k] || []).push(x); });
  const days = Object.keys(byDay).sort();
  const sessions = A3d ? A3 : days.map((dd, i) => { const imp = {}, sel = {}; byDay[dd].forEach(x => { let k = x.t; while (imp[k]) k += 'b'; imp[k] = { b: x.b, sys: x.sys, g: x.g, d: x.d, l: x.l, ht: 'heal', hs: '', rs: 'new', note: 'پرونده‌ی کاغذی' }; sel[k] = true; });
    return { n: i + 1, at: dd + 'T10:00:00+03:30', savedAt: now, by: byDay[dd].map(x => x.by).find(Boolean) || h.doc || '', s: { imp: { sel } }, imp, fu: [], note: 'از پرونده‌ی کاغذی (بایگانی)', arc: 1 }; });
  const lastDay = A3d ? (A3d.length ? A3d[A3d.length - 1] : '') : (days.length ? days[days.length - 1] : '');
  const surg = sessions.length ? { sessions, finished: true, finishedAt: lastDay + 'T12:00:00Z', lastDay, planned: 0, actual: 0, diff: 0, arc: 1, dis: { at: now, by: who, care: false, note: 'بایگانی (پرونده‌ی کاغذی)' } } : null;
  if (h.file) { const ex = await findPlanByFileNumber(db, h.file, tcut(req.id, 80)); if (ex) return { ok: false, error: 'شماره پرونده‌ی ' + h.file + ' قبلاً به «' + (ex.name || 'بیمار دیگر') + '» داده شده است.' }; }
  const fileOps = () => (/^\d{1,7}$/.test(h.file) ? highestFileNumber(db).then(m => Number(h.file) > m ? [kvSet(db, 'xl:fileno', h.file)] : []) : Promise.resolve([]));
  if (req.id) { /* edit an archived file: patient data, implants, other treatments, note (the prosthesis continues in its own flow) */
    const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
    const d = parse(o.data, {}) || {}; if (!(d.h && d.h.arc)) return { ok: false, error: 'این پرونده از بایگانی کاغذی نیست.' };
    const a0 = d.arc || {}; d.h = Object.assign(d.h, h, { arc: 1 }); if (!h.file) delete d.h.file;
    d.arc = Object.assign(arc, { at: a0.at || now, by: a0.by || '', upd: now, updBy: who });
    const sg0 = parse(o.surg, null), keep = ((sg0 && sg0.sessions) || []).filter(x => x && !x.arc); /* sessions done later on the site stay */
    let sg = surg ? Object.assign({}, sg0 || {}, keep.length ? { sessions: surg.sessions } : surg, { dis: (sg0 && sg0.dis) || surg.dis }) : (keep.length ? Object.assign({}, sg0) : null);
    if (sg) { sg.sessions = (surg ? surg.sessions : []).concat(keep).map((x, i) => Object.assign(x, { n: i + 1 })); if (keep.length) sg.lastDay = [sg.lastDay || '', ...keep.map(x => tehranDay(x.at))].sort().pop(); }
    await db.batch([db.prepare('UPDATE plans SET name=?, nid=?, data=?, surg=?, surgN=?, updatedAt=? WHERE id=?').bind(h.name, h.nid, JSON.stringify(d), sg ? JSON.stringify(sg) : '', sg ? (sg.sessions || []).length : 0, now, o.id), bump(db), ...(await fileOps())]);
    if (!d.fx4c) await db.prepare('UPDATE plans SET total=? WHERE id=?').bind(aTotal, o.id).run(); if (!req._arcSame) { await db.batch(paperVisitPaymentOps(db, Object.assign({}, o, { name: h.name }), visits, who, now)); FIN_FP = ''; FIN_SYNC_AT = 0; /* perf2: the next accounting read posts it */ } /* fx2 + fx4 */
    return { ok: true, id: o.id, edit: 1 };
  }
  const open = !!a.open, type = PR2_TYPES.includes(a.type) ? a.type : 'fix', P = getProsthesisPath(type);
  let st = String(a.stage || ''), task = '';
  if (open) { if (st === 'unc' || st === 'imprw') { task = st === 'unc' ? 'uncover' : 'impr'; st = P.includes('heal') ? 'heal' : P[0]; } else if (!P.includes(st) || st === 'done') return { ok: false, error: 'مرحله‌ی فعلی درمان را انتخاب کنید.' }; }
  const id = 'arc-' + uuid(), first = day0 || (A3d ? A3d[0] : days[0]) || td;
  const data = { h: Object.assign({}, h, { arc: 1, date: formatJalaliDay(first) }), arc: Object.assign(arc, { at: now, by: who }), s: {}, status: 'confirmed', updatedAt: now };
  if (!h.file) delete data.h.file;
  const o = { id, name: h.name, nid: h.nid, status: 'confirmed', jalali: formatJalaliDay(first), total: aTotal, edits: 0, createdAt: now, updatedAt: now, queue: surg ? 'surgdone' : 'done', queuedAt: now, doneAt: now, doneDay: td,
    data: JSON.stringify(data), surg: surg ? JSON.stringify(surg) : '', surgN: sessions.length, surgAt: surg ? now : '' };
  const pros = open ? { type, stage: st, at: now, ready: '', arc: 1, log: [{ k: st, at: now, by: who, note: 'ورود از پرونده‌ی کاغذی (بایگانی)؛ ادامه‌ی درمان' }] }
    : { type, stage: 'done', at: now, arc: 1, log: [{ k: 'done', at: now, by: who, note: 'پرونده‌ی کاغذی؛ درمان قبلاً تمام شده' }] };
  const ops = [putRow(db, o), db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pros), id), bump(db), ...(await fileOps())];
  if (task) ops.push(taskIns(db, o, task, okDay(a.due) || (isDay(a.due) ? a.due : td), imps.map(x => x.t).join(','), h.phone));
  await db.batch(ops);
  if (visits.length) { await db.batch(paperVisitPaymentOps(db, o, visits, who, now)); FIN_FP = ''; FIN_SYNC_AT = 0; /* perf2: the next accounting read posts it */ } /* fx2 */
  return { ok: true, id };
}
