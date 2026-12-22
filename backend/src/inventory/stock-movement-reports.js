const R2 = {};
R2.stock = async (db, C, q) => {
  const O = await stockBalancesBefore(db, C, '9999-12-31'), last = {};
  (await db.prepare('SELECT item, MAX(day) d FROM inv_moves GROUP BY item').all()).results.forEach(x => { last[x.item] = x.d; });
  const rows = Object.values(C.I).filter(i => (i.act || Number(i.qty)) && q.F.itemOk(i)).map(i => { const o = O[i.id] || { q: 0, v: 0, est: false }, qty = Number(i.qty) || 0, fc = getFallbackUnitCost(C.FC, i);
    return { item: i.id, qty, min: Number(i.min) || 0, cost: i.avg !== null && i.avg !== undefined ? Math.round(i.avg) : fc, val: Math.round(o.v), est: i.avg === null || i.avg === undefined, low: qty <= 0 || (Number(i.min) > 0 && qty <= Number(i.min)), last: last[i.id] || '' }; });
  return { rows };
};
R2.asof = async (db, C, q) => {
  const O = await stockBalancesBefore(db, C, addDays(1, q.to));
  const rows = Object.keys(O).filter(id => q.F.itemOk(C.I[id]) && (O[id].q || Math.round(O[id].v))).map(id => ({ item: id, qty: O[id].q, val: Math.round(O[id].v), cost: O[id].q ? Math.round(O[id].v / O[id].q) : 0, est: O[id].est }));
  return { rows, at: q.to };
};
R2.kardex = async (db, C, q) => {
  if (!q.F.item || !C.I[q.F.item]) return { ok: false, error: 'برای کاردکس یک قلم را انتخاب کنید.' };
  const O = (await stockBalancesBefore(db, C, q.from))[q.F.item] || { q: 0, v: 0 }, F2 = makeStockReportFilter({ item: q.F.item }), M = await loadStockReportMoves(db, C, q.from, q.to, F2);
  let b = O.q, bv = O.v; const fc = getFallbackUnitCost(C.FC, C.I[q.F.item]);
  const rows = M.map(m => { const d = Number(m.delta) || 0, v = getStockMovementValue(C, m); b += d; bv += v;
    return { day: m.day, at: m.at, type: m.type, inq: d > 0 ? d : 0, outq: d < 0 ? -d : 0, bal: b, cost: m.cost !== null && m.cost !== undefined ? Math.round(m.cost) : (m.price !== null && m.price !== undefined ? m.price : fc), val: Math.round(v), runv: Math.round(bv), est: isEstimatedMovementValue(m),
      sup: m.sup ? (C.S[m.sup] || '') : '', inv: m.inv || '', ref: m.ref || '', refName: m.refName || '', by: m.by || '', note: m.note || '', po: m.po || '' }; });
  return { rows, open: { q: O.q, v: Math.round(O.v) }, close: { q: b, v: Math.round(bv) }, trunc: M.trunc };
};
const I2_FK = { in: 'in', use: 'use', out: 'out', ret: 'ret', waste: 'waste' };
R2.flow = async (db, C, q) => {
  const O = await stockBalancesBefore(db, C, q.from), M = await loadStockReportMoves(db, C, q.from, q.to, q.F), A = {};
  const a = id => A[id] || (A[id] = { item: id, oq: (O[id] || {}).q || 0, ov: (O[id] || {}).v || 0, inq: 0, inv: 0, useq: 0, usev: 0, outq: 0, outv: 0, retq: 0, retv: 0, wasteq: 0, wastev: 0, apq: 0, apv: 0, amq: 0, amv: 0 });
  Object.keys(O).forEach(id => { if (q.F.itemOk(C.I[id])) a(id); });
  M.forEach(m => { const x = a(m.item), d = Number(m.delta) || 0, v = getStockMovementValue(C, m), k = I2_FK[m.type];
    if (k) { x[k + 'q'] += Math.abs(d); x[k + 'v'] += Math.abs(v); } else if (m.type === 'adj') { if (d > 0 || (d === 0 && v > 0)) { x.apq += d; x.apv += v; } else { x.amq += -d; x.amv += -v; } } });
  const rows = Object.values(A).map(x => { x.cq = x.oq + x.inq - x.useq - x.outq - x.retq - x.wasteq + x.apq - x.amq; x.cv = x.ov + x.inv - x.usev - x.outv - x.retv - x.wastev + x.apv - x.amv;
    Object.keys(x).forEach(k => { if (k !== 'item') x[k] = Math.round(x[k]); }); return x; }).filter(x => x.oq || x.cq || x.inq || x.useq || x.outq || x.retq || x.wasteq || x.apq || x.amq || x.ov || x.cv);
  return { rows, trunc: M.trunc };
};
R2.buy = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['in']), BS = {}, BI = {};
  const rows = M.filter(m => Number(m.delta) > 0).map(m => { const v = Math.round(getStockMovementValue(C, m)), n = Number(m.delta), sup = m.sup || '';
    const s = BS[sup] || (BS[sup] = { sup, name: C.S[sup] || '', lines: 0, n: 0, val: 0, inv: new Set() }); s.lines++; s.n += n; s.val += v; s.inv.add(m.inv || ('-' + m.day));
    const i = BI[m.item] || (BI[m.item] = { item: m.item, n: 0, val: 0, pn: 0, pv: 0, min: null, max: null, last: null, lastDay: '' });
    i.n += n; i.val += v; if (m.price !== null && m.price !== undefined) { const p = Number(m.price); i.pn += n; i.pv += p * n; i.min = i.min === null ? p : Math.min(i.min, p); i.max = i.max === null ? p : Math.max(i.max, p); if (m.day >= i.lastDay) { i.last = p; i.lastDay = m.day; } }
    return { day: m.day, sup, supName: C.S[sup] || '', inv: m.inv || '', item: m.item, n, price: m.price, val: v, est: isEstimatedMovementValue(m), by: m.by || '', po: m.po || '' }; });
  return { rows, bySup: Object.values(BS).map(s => ({ sup: s.sup, name: s.name, lines: s.lines, invs: s.inv.size, n: s.n, val: s.val })), byItem: Object.values(BI).map(i => ({ item: i.item, n: i.n, val: i.val, min: i.min, max: i.max, last: i.last, avgp: i.pn ? Math.round(i.pv / i.pn) : null })), trunc: M.trunc };
};
R2.bysup = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['in', 'ret']), A = {};
  M.forEach(m => { const s = m.sup || '', x = A[s] || (A[s] = { sup: s, name: C.S[s] || '', inv: new Set(), items: new Set(), lines: 0, n: 0, val: 0, retn: 0, retv: 0 }), v = Math.abs(Math.round(getStockMovementValue(C, m))), n = Math.abs(Number(m.delta) || 0);
    if (m.type === 'in') { x.lines++; x.n += n; x.val += v; x.inv.add(m.inv || ('-' + m.day)); x.items.add(m.item); } else { x.retn += n; x.retv += v; } });
  return { rows: Object.values(A).map(x => ({ sup: x.sup, name: x.name, invs: x.inv.size, items: x.items.size, lines: x.lines, n: x.n, val: x.val, retn: x.retn, retv: x.retv, net: x.val - x.retv })) };
};
R2.bypat = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['use']), P = {};
  const nidOk = q.role === 'inventory' || q.role === 'accountant', pl = nidOk ? await loadStockReportPlans(db, M.map(m => m.ref), 'id, nid, data') : {};
  const rows = M.map(m => { const n = -(Number(m.delta) || 0), v = -Math.round(getStockMovementValue(C, m)), x = P[m.ref] || (P[m.ref] = { ref: m.ref, name: m.refName || '', n: 0, val: 0, lines: 0 }); x.n += n; x.val += v; x.lines++;
    const r = { day: m.day, ref: m.ref || '', name: m.refName || '', item: m.item, n, cost: n ? Math.round(v / n) : 0, val: v, est: isEstimatedMovementValue(m), doc: m.by || '', note: m.note || '' }; if (nidOk) { const o = pl[m.ref] || {}; r.nid = o.nid || ((parse(o.data, {}) || {}).h || {}).nid || ''; } return r; });
  return { rows, byPat: Object.values(P), trunc: M.trunc };
};
const buildStockGroupLabel = (C, id, g) => { const i = C.I[id] || {}; if (i.kind === 'other') return i.name || ''; const bs = [i.b, i.sys].filter(Boolean).join(' ');
  if (g === 'b') return i.b || ''; if (g === 'sys') return bs; return bs + ' ' + (i.kind === 'fix' ? i.d + '×' + i.l : (i.kind === 'heal' ? 'هیلینگ ' : 'کاور ') + i.d); };
R2.bybrand = async (db, C, q) => {
  const g = ['b', 'sys', 'size'].includes(q.p.g) ? q.p.g : 'b', len = countDaysBetween(q.from, q.to) + 1, pf = addDays(-len, q.from), pt = addDays(-1, q.from);
  const [M, P] = [await loadStockReportMoves(db, C, q.from, q.to, q.F, ['use', 'out']), await loadStockReportMoves(db, C, pf, pt, q.F, ['use', 'out'])], A = {};
  const add = (m, cur) => { const k = buildStockGroupLabel(C, m.item, g), x = A[k] || (A[k] = { k, kind: (C.I[m.item] || {}).kind || '', n: 0, val: 0, pn: 0, pval: 0 }), n = -(Number(m.delta) || 0), v = -Math.round(getStockMovementValue(C, m)); if (cur) { x.n += n; x.val += v; } else { x.pn += n; x.pval += v; } };
  M.forEach(m => add(m, 1)); P.forEach(m => add(m, 0));
  const tn = Object.values(A).reduce((a, x) => a + x.n, 0), tv = Object.values(A).reduce((a, x) => a + x.val, 0);
  return { rows: Object.values(A).map(x => Object.assign(x, { shq: tn ? Math.round(x.n / tn * 1000) / 10 : 0, shv: tv ? Math.round(x.val / tv * 1000) / 10 : 0, chg: x.pval ? Math.round((x.val - x.pval) / x.pval * 1000) / 10 : null })), g, prev: { from: pf, to: pt } };
};
R2.bydoc = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['use']), A = {}, D = {};
  M.forEach(m => { const doc = m.by || '', b = (C.I[m.item] || {}).b || (C.I[m.item] || {}).name || '', n = -(Number(m.delta) || 0), v = -Math.round(getStockMovementValue(C, m));
    const x = A[doc + '|' + b] || (A[doc + '|' + b] = { doc, b, n: 0, val: 0 }); x.n += n; x.val += v;
    const d = D[doc] || (D[doc] = { doc, n: 0, val: 0, pats: new Set(), surg: new Set(), fix: 0 }); d.n += n; d.val += v; d.pats.add(m.ref); d.surg.add(m.ref + '|' + m.day); if ((C.I[m.item] || {}).kind === 'fix') d.fix += n; });
  return { rows: Object.values(A), byDoc: Object.values(D).map(d => ({ doc: d.doc, n: d.n, val: d.val, fix: d.fix, pats: d.pats.size, surg: d.surg.size })) };
};
R2.monthly = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['use', 'out']), A = {};
  M.forEach(m => { const g = stockItemGroup(C.I[m.item]), k = m.day + '|' + g, x = A[k] || (A[k] = { day: m.day, grp: g, n: 0, val: 0 }); x.n += -(Number(m.delta) || 0); x.val += -Math.round(getStockMovementValue(C, m)); });
  return { rows: Object.values(A) };
};