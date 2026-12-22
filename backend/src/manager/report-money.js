/* ---- money ---- */
async function loadReportPayments(db, q) {
  return (await db.prepare(`SELECT plan, kind, part, amount, due, st, at, pos FROM pays WHERE st<>'del' AND kind<>'arc' AND ((kind<>'chq' AND at>=? AND at<?) OR (kind='chq' AND due>=? AND due<=?))`).bind(tehStart(q.from), tehStart(addDays(1, q.to)), q.from, q.to).all()).results;
}
MR.rev = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f), ids = new Set(P.map(p => p.id)), all = !q.f || (!q.f.doc && !q.f.brand), A = {};
  P.forEach(p => { const d = mrDay(p.ca); if (p.conf && mrIn(d, q)) mrAdd(A, d, { val: p.t, conf: 1 }); });
  (await loadReportPayments(db, q)).forEach(x => { if (!all && !ids.has(x.plan)) return; const v = Number(x.amount) || 0, d = x.kind === 'chq' ? x.due : mrDay(x.at);
    if (x.kind === 'chq') mrAdd(A, d, x.st === 'ok' ? { chq: v } : x.st === 'bounce' ? { bounce: v } : { chqw: v }); else if (x.st === 'ok') mrAdd(A, d, x.kind === 'card' ? { card: v } : { cash: v }); });
  const rf = await db.prepare(`SELECT plan, amount, paidAt FROM refunds WHERE st='paid' AND paidAt>=? AND paidAt<?`).bind(tehStart(q.from), tehStart(addDays(1, q.to))).all();
  rf.results.forEach(x => { if (!all && !ids.has(x.plan)) return; mrAdd(A, mrDay(x.paidAt), { ref: Number(x.amount) || 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })) };
};
MR.paym = async (db, q) => {
  await posInit(db); const T = {}; (await db.prepare(`SELECT id, name FROM fin_bank WHERE kind='pos'`).all()).results.forEach(b => { T[b.id] = b.name; });
  const L = (await loadReportPayments(db, q)).filter(x => x.st === 'ok'), K = {}, TM = {}, PT = {};
  L.forEach(x => { const v = Number(x.amount) || 0; mrAdd(K, x.kind, { n: 1, sum: v }); if (x.kind === 'card') mrAdd(TM, x.pos ? (T[x.pos] || 'کارتخوان حذف‌شده') : 'بدون کارتخوان', { n: 1, sum: v }); mrAdd(PT, x.part === 'p' ? 'پروتز' : x.part === 's' ? 'جراحی' : 'سایر', { n: 1, sum: v }); });
  return { kinds: Object.values(K), pos: Object.values(TM), parts: Object.values(PT) };
};
MR.ar = async (db, q) => { /* fx5: same balance as debtors (listDebtorsAndCreditors) */
  const P = filterReportPlans(await loadReportPlans(db), q.f).filter(p => p.conf), td = tehranDay(), M = {}; P.forEach(p => { M[p.id] = p; });
  const { debt } = await listDebtorsAndCreditors(db, 'manager');
  const B = [['0', 'تا ۳۰ روز', 30], ['1', '۳۱ تا ۹۰ روز', 90], ['2', '۹۱ تا ۱۸۰ روز', 180], ['3', '۱۸۱ تا ۳۶۵ روز', 365], ['4', 'بیش از یک سال', 1e9]], A = {}, D = {};
  debt.forEach(x => { const p = M[x.id]; if (!p) return; const owe = x.rest, age = mrDays(p.ca || p.c, new Date().toISOString()) || 0, b = B.find(y => age <= y[2]);
    mrAdd(A, b[0], { n: 1, owe, chq: x.wait || 0, tot: x.total }); mrAdd(D, p.doc || 'نامشخص', { n: 1, owe }); });
  return { rows: B.map(([k, l]) => Object.assign({ k, l, n: 0, owe: 0, chq: 0, tot: 0 }, A[k] || {}, { l })), byDoc: Object.values(D), today: td };
};
MR.chq = async (db, q) => {
  const td = tehranDay(), L = (await loadReportPayments(db, q)).filter(x => x.kind === 'chq'), A = {};
  L.forEach(x => { const v = Number(x.amount) || 0, s = x.st === 'ok' ? 'ok' : x.st === 'bounce' ? 'bounce' : 'wait'; mrAdd(A, x.due, { n: 1, sum: v, [s + 'n']: 1, [s]: v, latn: s === 'wait' && x.due < td ? 1 : 0, lat: s === 'wait' && x.due < td ? v : 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })), today: td };
};
MR.refund = async (db, q) => {
  const r = (await db.prepare(`SELECT amount, st, at, paidAt, method FROM refunds WHERE at>=? AND at<?`).bind(tehStart(q.from), tehStart(addDays(1, q.to))).all()).results, A = {}, M = {}, ML = { cash: 'نقد', card: 'کارت', bank: 'واریز به حساب' };
  r.forEach(x => { const v = Number(x.amount) || 0, pd = x.st === 'paid'; mrAdd(A, mrDay(x.at), { n: 1, sum: v, paid: pd ? v : 0, paidn: pd ? 1 : 0, open: x.st === 'open' ? v : 0, openn: x.st === 'open' ? 1 : 0, days: pd ? (mrDays(x.at, x.paidAt) || 0) : 0 });
    if (pd) mrAdd(M, ML[x.method] || x.method || 'نامشخص', { n: 1, sum: v }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })), methods: Object.values(M) };
};
MR.settle = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f).filter(p => p.sf && mrIn(mrDay(p.sf), q)), D = {};
  const T = { fin: P.length, up: 0, upv: 0, dn: 0, dnv: 0, pend: 0, pendv: 0, same: 0 };
  P.forEach(p => { const x = D[p.doc] || (D[p.doc] = { doc: p.doc || 'نامشخص', fin: 0, up: 0, upv: 0, dn: 0, dnv: 0, pend: 0 }); x.fin++;
    if (p.diff > 0) { T.up++; T.upv += p.diff; x.up++; x.upv += p.diff; } else if (p.diff < 0) { T.dn++; T.dnv += -p.diff; x.dn++; x.dnv += -p.diff; } else T.same++;
    if (p.settle === 'pending') { T.pend++; T.pendv += p.diff; x.pend++; } });
  return { tot: T, byDoc: Object.values(D) };
};
MR.pl = async (db, q) => {
  const A = {}, C = {};
  (await loadReportPayments(db, q)).forEach(x => { if (x.st !== 'ok') return; mrAdd(A, x.kind === 'chq' ? x.due : mrDay(x.at), { got: Number(x.amount) || 0 }); });
  (await db.prepare(`SELECT amount, paidAt FROM refunds WHERE st='paid' AND paidAt>=? AND paidAt<?`).bind(tehStart(q.from), tehStart(addDays(1, q.to))).all()).results.forEach(x => mrAdd(A, mrDay(x.paidAt), { ref: Number(x.amount) || 0 }));
  (await db.prepare(`SELECT day, cat, amount FROM exp WHERE del=0 AND day>=? AND day<=?`).bind(q.from, q.to).all()).results.forEach(x => { const v = Number(x.amount) || 0; mrAdd(A, x.day, { exp: v, ['e_' + x.cat]: v }); mrAdd(C, x.cat, { sum: v, n: 1 }); });
  try { (await db.prepare(`SELECT day, val FROM inv_moves WHERE type='use' AND day>=? AND day<=?`).bind(q.from, q.to).all()).results.forEach(x => mrAdd(A, x.day, { mat: Math.abs(Number(x.val) || 0) })); } catch (e) { }
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })), cats: Object.values(C) };
};
async function loadReportInvoices(db, q) {
  await finInit(db); return (await db.prepare(`SELECT day, lines, total, discC, discD, parts, net, fees FROM fin_inv WHERE st<>'void' AND day>=? AND day<=?`).bind(q.from, q.to).all()).results;
}
MR.svcrev = async (db, q) => {
  const S = {}, D = {};
  (await loadReportInvoices(db, q)).forEach(x => (parse(x.lines, []) || []).forEach(l => { const amt = Number(l.amt) || 0, fee = Number(l.feeNet != null ? l.feeNet : l.fee) || 0;
    mrAdd(S, l.name || l.svc || 'نامشخص', { qty: Number(l.qty) || 0, amt, fee, n: 1 }); mrAdd(D, l.pname || 'کلینیک', { qty: Number(l.qty) || 0, amt, fee, n: 1 }); }));
  return { rows: Object.values(S), byDoc: Object.values(D) };
};
MR.disc = async (db, q) => {
  const A = {}; (await loadReportInvoices(db, q)).forEach(x => mrAdd(A, x.day, { n: 1, total: x.total, discC: x.discC, discD: x.discD, parts: x.parts, net: x.net, fees: x.fees, dn: (Number(x.discC) || 0) + (Number(x.discD) || 0) ? 1 : 0 }));
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })) };
};