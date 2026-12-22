async function loadLastStockReceipts(db) { const L = {}; (await db.prepare(`SELECT item, day, sup, price FROM inv_moves WHERE type='in' AND delta>0 ORDER BY day, at`).all()).results.forEach(m => { L[m.item] = { day: m.day, sup: m.sup || '', price: m.price }; }); return L; }
R2.suggest = async (db, C, q) => {
  const N = parseClampedInt(q.p.n, 90, 7, 730), cov = parseClampedInt(q.p.cover, 60, 7, 365), td = tehranDay(), since = addDays(-N + 1, td), U = {}, L = await loadLastStockReceipts(db);
  (await db.prepare(`SELECT item, -SUM(delta) n FROM inv_moves WHERE type IN ('use','out') AND day>=? AND day<=? GROUP BY item`).bind(since, td).all()).results.forEach(x => { U[x.item] = Number(x.n) || 0; });
  const rows = Object.values(C.I).filter(i => i.act && q.F.itemOk(i)).map(i => { const qty = Number(i.qty) || 0, used = U[i.id] || 0, daily = used / N, min = Number(i.min) || 0, target = Math.max(Math.ceil(cov * daily), min), sug = target - qty, l = L[i.id] || {};
    const up = l.price !== null && l.price !== undefined ? Number(l.price) : (i.avg !== null && i.avg !== undefined ? Math.round(i.avg) : getFallbackUnitCost(C.FC, i));
    return { item: i.id, qty, used, daily: Math.round(daily * 100) / 100, cover: daily ? Math.round(qty / daily) : null, min, target, sug: sug > 0 ? sug : 0, sup: l.sup || '', supName: C.S[l.sup] || '', price: up, cost: sug > 0 ? sug * up : 0 }; })
    .filter(x => x.sug > 0);
  return { rows, n: N, cover: cov };
};
R2.stale = async (db, C, q) => {
  const N = parseClampedInt(q.p.n, 90, 7, 1000), mode = q.p.mode === 'any' ? 'any' : 'use', td = tehranDay(), LA = {}, LU = {}, O = await stockBalancesBefore(db, C, '9999-12-31');
  (await db.prepare(`SELECT item, MAX(day) a, MAX(CASE WHEN type IN ('use','out') THEN day END) u FROM inv_moves GROUP BY item`).all()).results.forEach(x => { LA[x.item] = x.a || ''; LU[x.item] = x.u || ''; });
  const rows = Object.values(C.I).filter(i => Number(i.qty) > 0 && q.F.itemOk(i)).map(i => { const last = mode === 'any' ? LA[i.id] : LU[i.id];
    return { item: i.id, qty: Number(i.qty), val: Math.round((O[i.id] || {}).v || 0), lastAny: LA[i.id] || '', lastUse: LU[i.id] || '', days: last ? countDaysBetween(last, td) : null }; }).filter(x => x.days === null || x.days > N);
  return { rows, n: N, mode };
};
R2.low = async (db, C, q) => {
  const L = await loadLastStockReceipts(db);
  const rows = Object.values(C.I).filter(i => i.act && q.F.itemOk(i) && (Number(i.qty) <= 0 || (Number(i.min) > 0 && Number(i.qty) <= Number(i.min)))).map(i => { const l = L[i.id] || {};
    return { item: i.id, qty: Number(i.qty) || 0, min: Number(i.min) || 0, st: Number(i.qty) < 0 ? 'neg' : Number(i.qty) === 0 ? 'out' : 'low', lastIn: l.day || '', sup: l.sup || '', supName: C.S[l.sup] || '', price: l.price === undefined ? null : l.price }; });
  return { rows };
};
R2.count = async (db, C, q) => {
  const S = (await db.prepare('SELECT * FROM inv_cnt WHERE day>=? AND day<=? ORDER BY at').bind(q.from, q.to).all()).results, V = {};
  (await db.prepare(`SELECT cid, item, val, delta FROM inv_moves WHERE type='adj' AND cid IS NOT NULL AND day>=? AND day<=?`).bind(q.from, q.to).all()).results.forEach(m => { V[m.cid + '|' + m.item] = m; });
  const rows = [], sess = [];
  S.forEach(s => { const L = parse(s.lines, []) || []; let nd = 0, dv = 0;
    L.forEach(l => { if (!q.F.itemOk(C.I[l.item])) return; const m = V[s.id + '|' + l.item], v = m ? Math.round(getStockMovementValue(C, m)) : 0; if (l.cnt !== l.sys) nd++; dv += v;
      rows.push({ cid: s.id, day: s.day, by: s.by || '', item: l.item, sys: l.sys, cnt: l.cnt, diff: l.cnt - l.sys, val: v, est: m ? isEstimatedMovementValue(m) : false }); });
    sess.push({ cid: s.id, day: s.day, at: s.at, by: s.by || '', note: s.note || '', n: L.length, nd, val: dv }); });
  const adj = (await loadStockReportMoves(db, C, q.from, q.to, q.F, ['adj'])).filter(m => !m.cid).map(m => ({ day: m.day, item: m.item, delta: Number(m.delta) || 0, val: Math.round(getStockMovementValue(C, m)), by: m.by || '', note: m.note || '', est: isEstimatedMovementValue(m) }));
  return { rows, sess, adj };
};
R2.waste = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['waste', 'ret']);
  return { rows: M.map(m => { const n = -(Number(m.delta) || 0), v = -Math.round(getStockMovementValue(C, m)); return { day: m.day, type: m.type, item: m.item, n, cost: n ? Math.round(v / n) : 0, val: v, est: isEstimatedMovementValue(m), note: m.note || '', sup: m.sup || '', supName: C.S[m.sup] || '', inv: m.inv || '', by: m.by || '' }; }) };
};
R2.value = async (db, C, q) => {
  const O = await stockBalancesBefore(db, C, q.from), E = await stockBalancesBefore(db, C, addDays(1, q.to)), M = await loadStockReportMoves(db, C, q.from, q.to, makeStockReportFilter({ kind: q.F.kind, b: q.F.b, sys: q.F.sys, item: q.F.item, d: q.F.d, l: q.F.l })), G = {};
  const g = k => G[k] || (G[k] = { grp: k, open: 0, buy: 0, cogs: 0, adj: 0, ret: 0, close: 0, est: false });
  Object.keys(O).forEach(id => { if (q.F.itemOk(C.I[id])) { const x = g(stockItemGroup(C.I[id])); x.open += O[id].v; x.est = x.est || O[id].est; } });
  Object.keys(E).forEach(id => { if (q.F.itemOk(C.I[id])) { const x = g(stockItemGroup(C.I[id])); x.close += E[id].v; x.est = x.est || E[id].est; } });
  M.forEach(m => { const x = g(stockItemGroup(C.I[m.item])), v = getStockMovementValue(C, m); if (isEstimatedMovementValue(m)) x.est = true;
    if (m.type === 'in') x.buy += v; else if (m.type === 'ret') x.ret += -v; else if (m.type === 'adj') x.adj += v; else x.cogs += -v; });
  const rows = INV2_GRP.filter(k => G[k]).map(k => { const x = G[k]; ['open', 'buy', 'cogs', 'adj', 'ret', 'close'].forEach(f => { x[f] = Math.round(x[f]); }); x.diff = x.close - (x.open + x.buy - x.cogs + x.adj - x.ret); return x; });
  const T = { grp: 'all', est: rows.some(x => x.est) }; ['open', 'buy', 'cogs', 'adj', 'ret', 'close', 'diff'].forEach(f => { T[f] = rows.reduce((a, x) => a + x[f], 0); });
  return { rows, total: T, ok: rows.every(x => x.diff === 0), trunc: M.trunc };
};
R2.recon = async (db, C, q) => {
  const { rows: SS } = await loadStockReportSessions(db, q.from, q.to), M = await loadStockReportMoves(db, C, q.from, q.to, makeStockReportFilter({}), ['use']), K = {};
  Object.values(C.I).forEach(i => { K[i.k] = i.id; });
  const E = {}, A = {}, out = [], key = (p, t, c) => p + '|' + t + '|' + c;
  SS.forEach(({ plan, s, day }) => Object.keys(s.imp || {}).forEach(t => { const m = s.imp[t] || {}, by = s.by || '';
    if (m.b && m.d && m.l) E[key(plan.id, t, 'f')] = { plan: plan.id, name: plan.name, t, c: 'f', day, by, k: invSpec({ kind: 'fix', b: m.b, sys: m.sys, d: m.d, l: m.l }).k, spec: { kind: 'fix', b: m.b, sys: m.sys || '', d: m.d, l: m.l } };
    if ((m.ht === 'heal' || m.ht === 'cover') && m.b) E[key(plan.id, t, 'h')] = { plan: plan.id, name: plan.name, t, c: 'h', day, by, k: invSpec({ kind: m.ht, b: m.b, sys: m.sys, d: m.hs || '-' }).k, spec: { kind: m.ht, b: m.b, sys: m.sys || '', d: m.hs || '-' } }; }));
  M.forEach(m => { const i = C.I[m.item]; if (!i || !['fix', 'heal', 'cover'].includes(i.kind)) return; const t = (String(m.note || '').match(/(UR|UL|LR|LL)[1-8]/) || [''])[0], k = key(m.ref, t, i.kind === 'fix' ? 'f' : 'h');
    (A[k] = A[k] || []).push(m); });
  Object.keys(E).forEach(k => { const e = E[k], a = A[k]; const f = q.F; if (f.doc && e.by !== f.doc) return;
    if (!a || !a.length) out.push({ st: 'miss', day: e.day, ref: e.plan, name: e.name, tooth: e.t, exp: e.spec, item: '', doc: e.by });
    else { const m = a.shift(); if (C.I[m.item].k !== e.k) out.push({ st: 'diff', day: e.day, ref: e.plan, name: e.name, tooth: e.t, exp: e.spec, item: m.item, doc: e.by }); if (!a.length) delete A[k]; } });
  Object.keys(A).forEach(k => A[k].forEach(m => { if (q.F.doc && m.by !== q.F.doc) return; out.push({ st: 'extra', day: m.day, ref: m.ref || '', name: m.refName || '', tooth: (String(m.note || '').match(/(UR|UL|LR|LL)[1-8]/) || [''])[0], exp: null, item: m.item, doc: m.by || '' }); }));
  return { rows: out.sort((a, b) => a.day.localeCompare(b.day)), checked: Object.keys(E).length, moves: M.filter(m => ['fix', 'heal', 'cover'].includes((C.I[m.item] || {}).kind)).length };
};
R2.users = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F), A = {};
  M.forEach(m => { const k = (m.by || '') + '|' + m.type, x = A[k] || (A[k] = { by: m.by || '', type: m.type, cnt: 0, n: 0, val: 0, last: '' }); x.cnt++; x.n += Math.abs(Number(m.delta) || 0); x.val += Math.abs(Math.round(getStockMovementValue(C, m))); if (m.at > x.last) x.last = m.at; });
  return { rows: Object.values(A) };
};
R2.daily = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F), A = {};
  M.forEach(m => { const x = A[m.day] || (A[m.day] = { day: m.day, cnt: 0, inq: 0, outq: 0, inv: 0, outv: 0 }), d = Number(m.delta) || 0, v = Math.round(getStockMovementValue(C, m)); x.cnt++;
    if (d > 0) x.inq += d; else x.outq += -d; if (v > 0) x.inv += v; else x.outv += -v; });
  return { rows: Object.values(A).map(x => Object.assign(x, { net: x.inv - x.outv })) };
};
R2.abc = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['use', 'out']), A = {};
  M.forEach(m => { const x = A[m.item] || (A[m.item] = { item: m.item, n: 0, val: 0 }); x.n += -(Number(m.delta) || 0); x.val += -Math.round(getStockMovementValue(C, m)); });
  const R = Object.values(A).filter(x => x.val > 0 || x.n > 0).sort((a, b) => b.val - a.val || b.n - a.n), T = R.reduce((a, x) => a + x.val, 0); let cum = 0;
  return { rows: R.map((x, i) => { const prev = cum; cum += x.val; return Object.assign(x, { rank: i + 1, sh: T ? Math.round(x.val / T * 1000) / 10 : 0, cum: T ? Math.round(cum / T * 1000) / 10 : 0, cls: !T ? 'C' : prev / T < 0.8 ? 'A' : prev / T < 0.95 ? 'B' : 'C' }); }), total: T };
};