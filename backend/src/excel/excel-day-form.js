/* the day's form is written automatically after a surgery / prosthesis session or a day work; the accountant's own form for that day is never overwritten */
async function autoWriteExcelDayForm(db, plan, day, by) {
  try {
    await finInit(db); await initExcelTables(db);
    if (!isDay(day)) day = tehranDay();
    const o = await getRow(db, plan); if (!o) return; await assignExcelFileNumber(db, o);
    const sug = await finSuggest(db, { id: plan, day }); if (!sug || !sug.ok) return;
    const pe = (await db.prepare('SELECT * FROM fin_payee WHERE active=1').all()).results, clinic = pe.find(p => p.kind === 'clinic');
    const lines = (sug.lines || []).filter(l => l.qty > 0).map(l => ({ svc: l.svc, payee: l.payee || (clinic ? clinic.id : ''), qty: l.qty, price: '', init: l.init || l.payee || (clinic ? clinic.id : ''), fee0: l.fee0, why: (l.why || '') + (l.payee ? '' : ' · پزشک مشخص نشد') }));
    const ex = (await db.prepare(`SELECT id, by, discC, discD, parts, note, pfile FROM fin_inv WHERE plan=? AND day=? AND st='ok' ORDER BY no`).bind(plan, day).all()).results;
    const auto = ex.find(v => v.by === 'خودکار'), human = ex.find(v => v.by !== 'خودکار');
    if (human) return;
    if (!lines.length) { if (auto) await db.batch([db.prepare(`UPDATE fin_inv SET st='void', note=COALESCE(note,'')||' — باطل: کارهای روز حذف شد' WHERE id=?`).bind(auto.id), ...((await db.prepare('SELECT doc FROM fin_inv WHERE id=?').bind(auto.id).first()).doc ? finVoidOps(db, (await db.prepare('SELECT doc FROM fin_inv WHERE id=?').bind(auto.id).first()).doc, 'خودکار', 'کارهای روز حذف شد') : [])]); return; }
    const d = parse(o.data, {}) || {}, h = d.h || {};
    const r = await finInvSave(db, { by: 'خودکار', inv: { id: auto ? auto.id : '', day, plan, lines, discC: auto ? auto.discC : 0, discD: auto ? auto.discD : 0, parts: auto ? auto.parts : 0, pays: [], note: auto ? auto.note : 'ثبت خودکار از کارهای روز', pfile: auto ? auto.pfile : (h.file || ''), nid: o.nid || h.nid || '', phone: h.phone || '' } }, 'accountant');
    if (!r.ok) console.error('xlAuto', plan, day, r.error);
  } catch (e) { console.error('xlAuto', e && e.message); }
}
/* the Excel form «1» for one file and one day */
async function readExcelDayForm(db, req, role) {
  await initExcelTables(db);
  const plan = tcut(req.id, 60), day = isDay(req.day) ? req.day : tehranDay();
  const o = await getRow(db, plan); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const file = role === 'manager' ? (((parse(o.data, {}) || {}).h || {}).file || '') : await assignExcelFileNumber(db, o), d = parse(o.data, {}) || {}, h = d.h || {}, sg = parse(o.surg, {}) || {}; /* sec8 XL1 */
  const bal = await db.prepare('SELECT COALESCE(SUM(dr-cr),0) b FROM fin_line WHERE live=1 AND acc=? AND party=? AND day<?').bind('1106', partyOfPlan(o.id), day).first();
  const inv = (await db.prepare(`SELECT * FROM fin_inv WHERE plan=? AND day=? AND st='ok' ORDER BY no`).bind(plan, day).all()).results.map(v => { v.lines = parse(v.lines, []); if (role !== 'accountant' && role !== 'manager') { delete v.fees; v.lines.forEach(l => { delete l.fee; delete l.feeNet; delete l.xfee; }); } return v; }); /* sec8 X5 */
  const pays = (await db.prepare(`SELECT kind, amount, st, due, no, bank FROM pays WHERE plan=? AND st<>'del' AND at>=? AND at<?`).bind(plan, tehStart(day), tehStart(addDays(1, day))).all()).results; /* sec8 X6 */
  const imps = []; (sg.sessions || []).forEach(ses => { if (tehranDay(ses.at || ses.savedAt) !== day) return; const S = ses.s || {}, aox = S.aox && S.aox.sel ? S.aox.sel : {};
    Object.entries(ses.imp || {}).forEach(([k, m]) => { if (!m) return; imps.push({ tooth: k, kind: aox[k] ? 'All on X' : 'ایمپلنت', rs: XL_RS[m.rs] || XL_RS.new, brand: [m.b, m.sys].filter(Boolean).join(' '), size: formatImplantSize(m), note: m.ht ? (m.ht === 'heal' ? 'هیلینگ اباتمنت' : 'کاور اسکرو') : '' }); }); });
  const works = (await db.prepare(`SELECT w.*, s.name sname FROM xl_work w LEFT JOIN fin_svc s ON s.id=w.svc WHERE w.plan=? AND w.day=? AND w.del=0 ORDER BY w.at`).bind(plan, day).all()).results;
  const sug = await finSuggest(db, { id: plan, day });
  return { ok: true, day, patient: { plan: o.id, name: o.name || h.name || '', nid: o.nid || h.nid || '', phone: h.phone || '', file, doc: h.doc || '', graphy: h.graphy || '' }, prev: bal.b, inv, pays, imps, works, sug: sug && sug.ok ? sug.lines : [] };
}