/* ---- payroll ---- */
async function finPayroll(db, req) {
  const set = await loadFinanceSettings(db), month = String(req.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: 'ماه نامعتبر' };
  const from = isDay(req.from) ? req.from : '', to = isDay(req.to) ? req.to : ''; if (!from || !to) return { ok: false, error: 'بازه‌ی ماه نامعتبر' };
  const [em, pr, at] = await db.batch([db.prepare('SELECT * FROM fin_emp WHERE active=1 ORDER BY name'), db.prepare('SELECT * FROM fin_payroll WHERE month=?').bind(month), db.prepare('SELECT uid, day, inAt, outAt FROM att WHERE day>=? AND day<=?').bind(from, to)]);
  const hrs = {}, days = {}; at.results.forEach(a => { if (!a.outAt) return; hrs[a.uid] = (hrs[a.uid] || 0) + Math.max(0, (Date.parse(a.outAt) - Date.parse(a.inAt)) / 36e5); (days[a.uid] = days[a.uid] || new Set()).add(a.day); });
  const adv = await db.prepare(`SELECT party, SUM(dr-cr) b FROM fin_line WHERE live=1 AND acc='1107' GROUP BY party`).all(), A = {}; adv.results.forEach(r => A[r.party] = r.b);
  const saved = {}; pr.results.forEach(p => saved[p.emp] = p);
  const rows = em.results.map(e => { const s = saved[e.id], d = s ? parse(s.data, {}) : {}, h = Math.round((hrs[e.uid] || 0) * 10) / 10;
    const r = { emp: e.id, name: e.name, uid: e.uid, st: s ? s.st : 'new', doc: s ? s.doc : '', hours: h, days: days[e.uid] ? days[e.uid].size : 0, base: d.base ?? e.base, allow: d.allow ?? e.allow, hourly: e.hourly,
      otH: d.otH ?? Math.max(0, Math.round((h - (set.stdHours || 176)) * 10) / 10), bonus: d.bonus ?? 0, advance: d.advance ?? Math.max(0, A['s:' + e.id] || 0), other: d.other ?? 0, insured: e.insured, note: d.note || '' };
    return finPayCalc(r, set); });
  return { ok: true, month, rows, set };
}
function finPayCalc(r, set) {
  const ot = Math.round((Number(r.otH) || 0) * (Number(r.hourly) || 0) * (set.otRate || 1.4)), gross = pAmt(r.base) + pAmt(r.allow) + ot + pAmt(r.bonus);
  const insE = r.insured ? Math.round(gross * (set.insEmp || 0) / 100) : 0, insR = r.insured ? Math.round(gross * (set.insEr || 0) / 100) : 0, tax = Math.max(0, Math.round((gross - insE - (set.taxFree || 0)) * (set.taxRate || 0) / 100));
  return Object.assign(r, { ot, gross, insE, insR, tax, net: gross - insE - tax - pAmt(r.advance) - pAmt(r.other) });
}
async function finPayrollSave(db, req) {
  const set = await loadFinanceSettings(db), month = String(req.month || ''), post = !!req.post, day = isDay(req.day) ? req.day : '';
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: 'ماه نامعتبر' }; if (post && !day) return { ok: false, error: 'تاریخ سند حقوق را بنویسید.' };
  const em = {}; (await db.prepare('SELECT * FROM fin_emp').all()).results.forEach(e => em[e.id] = e);
  const ops = [], L = []; let n = 0;
  for (const x of (Array.isArray(req.rows) ? req.rows : []).slice(0, 300)) {
    const e = em[x.emp]; if (!e) continue; const old = await db.prepare('SELECT * FROM fin_payroll WHERE month=? AND emp=?').bind(month, e.id).first();
    if (old && old.st === 'posted') continue;
    const r = finPayCalc({ base: pAmt(x.base), allow: pAmt(x.allow), hourly: e.hourly, otH: Math.max(0, Number(x.otH) || 0), bonus: pAmt(x.bonus), advance: pAmt(x.advance), other: pAmt(x.other), insured: e.insured, note: tcut(x.note, 200) }, set);
    const id = old ? old.id : uuid(); n++;
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_payroll (id,month,emp,data,gross,net,st,doc,at,by) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id, month, e.id, JSON.stringify(r), r.gross, r.net, post ? 'posted' : 'draft', '', nowIso(), tcut(req.by, 60)));
    if (post) { const party = 's:' + e.id; L.push({ acc: '6101', dr: r.gross, party, pname: e.name }); if (r.insR) L.push({ acc: '6102', dr: r.insR, party, pname: e.name });
      if (r.insE + r.insR) L.push({ acc: '2105', cr: r.insE + r.insR, party, pname: e.name }); if (r.tax) L.push({ acc: '2106', cr: r.tax, party, pname: e.name });
      if (r.advance) L.push({ acc: '1107', cr: r.advance, party, pname: e.name }); if (r.other) L.push({ acc: '2109', cr: r.other, party, pname: e.name, note: 'سایر کسورات' });
      if (r.net) L.push(r.net > 0 ? { acc: '2104', cr: r.net, party, pname: e.name } : { acc: '2104', dr: -r.net, party, pname: e.name }); }
  }
  if (post) { if (!L.length) return { ok: false, error: 'ردیفی برای ثبت نیست.' }; const v = buildVoucherOps(db, { day, desc: 'سند حقوق ماه ' + month, src: 'payroll', ref: month, by: req.by, lines: L }, set); if (v.error) return { ok: false, error: v.error };
    ops.push(...v.ops, db.prepare(`UPDATE fin_payroll SET doc=? WHERE month=? AND st='posted' AND (doc='' OR doc IS NULL)`).bind(v.id, month)); }
  for (let i = 0; i < ops.length; i += 60) await db.batch(ops.slice(i, i + 60));
  return { ok: true, n };
}