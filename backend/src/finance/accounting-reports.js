/* ---- reports ---- */
async function finJournal(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), src = String(req.src || '');
  const ds = await db.prepare(`SELECT * FROM fin_doc WHERE day>=? AND day<=?${src ? ' AND src=?' : ''}${req.void ? '' : " AND st='ok'"} ORDER BY day, no LIMIT 3000`).bind(...[from, to].concat(src ? [src] : [])).all();
  const ids = ds.results.map(d => d.id), lines = [];
  for (let i = 0; i < ids.length; i += 400) { const part = ids.slice(i, i + 400); const r = await db.prepare(`SELECT * FROM fin_line WHERE doc IN (${part.map(() => '?').join(',')})`).bind(...part).all(); lines.push(...r.results); }
  const by = {}; lines.forEach(l => (by[l.doc] = by[l.doc] || []).push(l));
  return { ok: true, from, to, docs: ds.results.map(d => Object.assign(d, { lines: by[d.id] || [] })) };
}
async function finTrial(db, req) {
  const from = isDay(req.from) ? req.from : '0000-01-01', to = isDay(req.to) ? req.to : tehranDay();
  const [op, pe, ac] = await db.batch([db.prepare('SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day<? GROUP BY acc').bind(from), db.prepare('SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day>=? AND day<=? GROUP BY acc').bind(from, to), db.prepare('SELECT * FROM fin_acc ORDER BY code')]);
  const m = {}; op.results.forEach(r => { m[r.acc] = { odr: r.dr || 0, ocr: r.cr || 0, dr: 0, cr: 0 }; }); pe.results.forEach(r => { (m[r.acc] = m[r.acc] || { odr: 0, ocr: 0, dr: 0, cr: 0 }); m[r.acc].dr = r.dr || 0; m[r.acc].cr = r.cr || 0; });
  return { ok: true, from, to, accs: ac.results, rows: Object.keys(m).map(a => Object.assign({ acc: a }, m[a])) };
}
async function finLedger(db, req) {
  const acc = String(req.acc || ''), party = req.party !== undefined ? String(req.party) : null, from = isDay(req.from) ? req.from : '0000-01-01', to = isDay(req.to) ? req.to : tehranDay();
  const like = acc.length < 4 ? acc + '%' : acc, pc = party !== null ? ' AND l.party=?' : '', pa = party !== null ? [party] : [];
  const [ob, ln] = await db.batch([db.prepare(`SELECT COALESCE(SUM(dr),0) dr, COALESCE(SUM(cr),0) cr FROM fin_line l WHERE live=1 AND acc LIKE ? AND day<?${pc}`).bind(like, from, ...pa),
    db.prepare(`SELECT l.*, d.no, d.desc, d.src, d.ref FROM fin_line l JOIN fin_doc d ON d.id=l.doc WHERE l.live=1 AND l.acc LIKE ? AND l.day>=? AND l.day<=?${pc} ORDER BY l.day, d.no LIMIT 5000`).bind(like, from, to, ...pa)]);
  return { ok: true, acc, party, from, to, open: (ob.results[0].dr || 0) - (ob.results[0].cr || 0), lines: ln.results };
}
async function finParties(db, req) {
  const acc = String(req.acc || '1106'), to = isDay(req.to) ? req.to : tehranDay();
  const { results } = await db.prepare(`SELECT party, MAX(pname) pname, SUM(dr) dr, SUM(cr) cr, MAX(day) last FROM fin_line WHERE live=1 AND acc=? AND day<=? AND party<>'' GROUP BY party`).bind(acc, to).all();
  return { ok: true, acc, to, rows: results.map(r => Object.assign(r, { bal: (r.dr || 0) - (r.cr || 0) })).filter(r => req.all || r.bal !== 0).sort((a, b) => Math.abs(b.bal) - Math.abs(a.bal)) };
}
async function finPayee(db, req) {
  const pid = String(req.pid || ''), from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  const p = await db.prepare('SELECT * FROM fin_payee WHERE id=?').bind(pid).first(); if (!p) return { ok: false, error: 'پیدا نشد.' };
  const inv = await db.prepare(`SELECT id, no, day, pname, lines, discD FROM fin_inv WHERE st='ok' AND day>=? AND day<=? AND lines LIKE ? ORDER BY day`).bind(from, to, '%"payee":"' + pid + '"%').all();
  const rows = []; inv.results.forEach(v => parse(v.lines, []).forEach(l => { if (l.payee === pid) rows.push({ day: v.day, no: v.no, pname: v.pname, svc: l.name, qty: l.qty, amt: l.amt, fee: l.fee, feeNet: l.feeNet }); }));
  const led = await finLedger(db, { acc: '2103', party: 'd:' + pid, from, to });
  return { ok: true, payee: p, from, to, rows, open: led.open, lines: led.lines };
}
async function finStatements(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  const [pl, bs, ac] = await db.batch([db.prepare(`SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day>=? AND day<=? AND (acc LIKE '4%' OR acc LIKE '5%' OR acc LIKE '6%') GROUP BY acc`).bind(from, to),
    db.prepare(`SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day<=? GROUP BY acc`).bind(to), db.prepare('SELECT * FROM fin_acc ORDER BY code')]);
  return { ok: true, from, to, pl: pl.results, bs: bs.results, accs: ac.results };
}
async function finDash(db, req) {
  const td = tehranDay(), m0 = addDays(-29), w = addDays(7);
  const [bal, pl, cin, cout, ar, dp, mon] = await db.batch([db.prepare(`SELECT acc, SUM(dr-cr) b FROM fin_line WHERE live=1 AND (acc LIKE '1101%' OR acc LIKE '1102%' OR acc LIKE '1103%' OR acc LIKE '1104%') GROUP BY acc`),
    db.prepare(`SELECT SUBSTR(acc,1,1) g, SUM(cr-dr) v FROM fin_line WHERE live=1 AND day>=? AND (acc LIKE '4%' OR acc LIKE '5%' OR acc LIKE '6%') GROUP BY g`).bind(m0),
    db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM pays WHERE kind='chq' AND st='wait' AND due<=?`).bind(w), db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM fin_chqo WHERE st='wait' AND due<=?`).bind(w),
    db.prepare(`SELECT COALESCE(SUM(dr-cr),0) b FROM fin_line WHERE live=1 AND acc='1106'`), db.prepare(`SELECT COALESCE(SUM(cr-dr),0) b FROM fin_line WHERE live=1 AND acc='2103'`),
    db.prepare('SELECT 1')]);
  const months = [];
  for (const m of (Array.isArray(req.months) ? req.months : []).slice(0, 12).filter(m => m && isDay(m.from) && isDay(m.to))) {
    const r = await db.prepare(`SELECT SUM(CASE WHEN acc LIKE '4%' THEN cr-dr ELSE 0 END) inc, SUM(CASE WHEN acc LIKE '5%' OR acc LIKE '6%' THEN dr-cr ELSE 0 END) exp FROM fin_line WHERE live=1 AND day>=? AND day<=?`).bind(m.from, m.to).first();
    months.push({ m: m.k, inc: (r && r.inc) || 0, exp: (r && r.exp) || 0 }); }
  const accs = await loadFinanceAccountMap(db);
  return { ok: true, today: td, balances: bal.results.map(r => ({ acc: r.acc, name: (accs[r.acc] || {}).name || r.acc, b: r.b })), pl: pl.results, chqIn: cin.results[0], chqOut: cout.results[0], ar: ar.results[0].b, docPay: dp.results[0].b, months };
}
async function finProfit(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), set = await loadFinanceSettings(db);
  const [iv, co, mv, lb] = await db.batch([db.prepare(`SELECT * FROM fin_inv WHERE st='ok' AND day>=? AND day<=?`).bind(from, to), db.prepare('SELECT * FROM fin_cost'),
    db.prepare(`SELECT m.ref, m.delta, i.kind, i.b FROM inv_moves m JOIN inv_items i ON i.id=m.item WHERE m.type='use' AND m.at>=? AND m.at<?`).bind(new Date(from + 'T00:00:00+03:30').toISOString(), new Date(addDays(1, to) + 'T00:00:00+03:30').toISOString()),
    db.prepare(`SELECT plan, data FROM labs WHERE st<>'cancel' AND created>=? AND created<?`).bind(new Date(from + 'T00:00:00+03:30').toISOString(), new Date(addDays(1, to) + 'T00:00:00+03:30').toISOString())]);
  const C = {}; co.results.forEach(c => C[c.k] = c.cost);
  const P = {}, D = {}, pat = (party, name) => P[party] = P[party] || { party, name, rev: 0, disc: 0, parts: 0, fees: 0, imp: 0, lab: 0, docs: {} };
  iv.results.forEach(v => { const x = pat(v.party, v.pname); x.rev += v.total; x.disc += v.discC + v.discD; x.parts += v.parts; x.fees += v.fees;
    parse(v.lines, []).forEach(l => { const d = D[l.pname] = D[l.pname] || { name: l.pname, rev: 0, fees: 0, n: 0, pats: new Set() }; d.rev += l.amt; d.fees += l.feeNet || 0; d.n += l.qty; d.pats.add(v.party); x.docs[l.pname] = 1; }); });
  mv.results.forEach(m => { const x = pat('p:' + m.ref, ''); x.imp += -m.delta * (C[m.kind + ':' + m.b] || C[m.kind] || 0); });
  lb.results.forEach(l => { const x = pat('p:' + l.plan, ''); const d = parse(l.data, {}); x.lab += ((d.teeth || []).length || 1) * (set.labUnit || 0); });
  const names = Object.keys(P).filter(k => k.startsWith('p:') && !P[k].name).map(k => k.slice(2));
  for (let i = 0; i < names.length; i += 300) { const part = names.slice(i, i + 300); const r = await db.prepare(`SELECT id, name FROM plans WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all(); r.results.forEach(o => { if (P['p:' + o.id]) P['p:' + o.id].name = o.name; }); }
  const rows = Object.values(P).map(x => Object.assign(x, { docs: Object.keys(x.docs).join('، '), profit: x.rev - x.disc + x.parts - x.fees - x.imp - x.lab }));
  return { ok: true, from, to, rows: rows.sort((a, b) => b.profit - a.profit), docs: Object.values(D).map(d => Object.assign(d, { pats: d.pats.size, share: d.rev - d.fees })).sort((a, b) => b.rev - a.rev) };
}
async function finBudget(db, req) {
  if (req.op === 'save') { const ops = (Array.isArray(req.rows) ? req.rows : []).slice(0, 2000).map(r => pAmt(r.amount) ? db.prepare('INSERT OR REPLACE INTO fin_budget (month,acc,amount) VALUES (?,?,?)').bind(tcut(r.month, 10), tcut(r.acc, 10), pAmt(r.amount)) : db.prepare('DELETE FROM fin_budget WHERE month=? AND acc=?').bind(tcut(r.month, 10), tcut(r.acc, 10)));
    for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80)); return { ok: true }; }
  // months are jalali labels (1405-08) with their gregorian day ranges sent by the client
  const months = (Array.isArray(req.months) ? req.months : []).slice(0, 12).filter(m => m && isDay(m.from) && isDay(m.to));
  const bud = await db.prepare(`SELECT * FROM fin_budget WHERE month IN (${months.map(() => '?').join(',') || "''"})`).bind(...months.map(m => m.k)).all();
  const act = [];
  for (const m of months) { const r = await db.prepare(`SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day>=? AND day<=? AND (acc LIKE '4%' OR acc LIKE '5%' OR acc LIKE '6%') GROUP BY acc`).bind(m.from, m.to).all(); r.results.forEach(x => act.push(Object.assign({ month: m.k }, x))); }
  return { ok: true, budget: bud.results, actual: act };
}
async function finTax(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-90), to = isDay(req.to) ? req.to : tehranDay(), set = await loadFinanceSettings(db);
  const [iv, ln, pr] = await db.batch([db.prepare(`SELECT lines, parts, discC, discD, total FROM fin_inv WHERE st='ok' AND day>=? AND day<=?`).bind(from, to),
    db.prepare(`SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day>=? AND day<=? GROUP BY acc`).bind(from, to),
    db.prepare(`SELECT p.*, e.name FROM fin_payroll p LEFT JOIN fin_emp e ON e.id=p.emp WHERE p.st='posted' AND p.month>=? AND p.month<=?`).bind(String(req.m1 || ''), String(req.m2 || 'zzzz'))]);
  const by = { s: 0, p: 0, o: 0, parts: 0 }; iv.results.forEach(v => { parse(v.lines, []).forEach(l => { by[l.cat] = (by[l.cat] || 0) + l.amt; }); by.parts += v.parts; });
  const base = (set.vatCats || []).reduce((a, k) => a + (by[k] || 0), 0);
  return { ok: true, from, to, by, vatBase: base, vat: Math.round(base * (set.vatRate || 0) / 100), lines: ln.results, payroll: pr.results.map(p => Object.assign(p, { data: parse(p.data, {}) })), set };
}