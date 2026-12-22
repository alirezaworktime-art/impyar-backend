/* addendum reports 21–31 */
R2.fail = async (db, C, q) => {
  const { rows: SS, plans } = await loadStockReportSessions(db, q.from, q.to), K = {}, rc = {};
  Object.values(C.I).forEach(i => { K[i.k] = i.id; });
  (await db.prepare(`SELECT item, day, sup FROM inv_moves WHERE type='in' AND delta>0 ORDER BY day, at`).all()).results.forEach(m => { (rc[m.item] = rc[m.item] || []).push(m); });
  const PS = {}; plans.forEach(o => { PS[o.id] = o; });
  const FL = {}; plans.forEach(o => { const pr = parse(o.pros, null); if (!pr) return; [].concat(pr.fails || [], pr.fail ? [pr.fail] : []).forEach(f => { (f.teeth || []).forEach(t => { (FL[o.id + '|' + t] = FL[o.id + '|' + t] || []).push(f.at); }); }); });
  const rows = [];
  SS.forEach(({ plan, sg, s, k, day }) => Object.keys(s.imp || {}).forEach(t => { const m = s.imp[t] || {}; if (!(m.b && m.d && m.l)) return;
    const spec = { kind: 'fix', b: m.b, sys: m.sys || '', d: m.d, l: m.l }, id = K[invSpec(spec).k] || '', at = s.savedAt || s.at || '';
    const nextAt = ((sg.sessions || []).slice(k + 1).find(x => (x.imp || {})[t]) || {}).savedAt || '9999';
    const fa = (FL[plan.id + '|' + t] || []).filter(x => x > at && x < nextAt).sort()[0] || '';
    const r = { day, ref: plan.id, name: plan.name, tooth: t, item: id, b: m.b, sys: m.sys || '', d: m.d, l: m.l, g: m.g || C.G[nrm(m.b)] || '', doc: s.by || '', sup: id ? findSupplierOnDay(rc, id, day) : '', failed: fa ? 1 : 0, fday: fa ? tehranDay(fa) : '', ttf: fa ? countDaysBetween(day, tehranDay(fa)) : null };
    r.supName = C.S[r.sup] || ''; if (q.F.doc && r.doc !== q.F.doc) return; if (q.F.b && nrm(r.b) !== q.F.b) return; if (q.F.sup && r.sup !== q.F.sup) return; rows.push(r); }));
  const n = rows.length, f = rows.filter(r => r.failed).length;
  return { rows, placed: n, failed: f, rate: n ? Math.round(f / n * 1000) / 10 : 0 };
};
R2.margin = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['use']), A = {};
  M.forEach(m => { if (!m.ref) return; const x = A[m.ref] || (A[m.ref] = { ref: m.ref, name: m.refName || '', day: m.day, doc: m.by || '', cost: 0, n: 0, fix: 0, est: false }); x.cost += -Math.round(getStockMovementValue(C, m)); x.n += -(Number(m.delta) || 0); if ((C.I[m.item] || {}).kind === 'fix') x.fix += -(Number(m.delta) || 0); if (isEstimatedMovementValue(m)) x.est = true; });
  const P = await loadStockReportPlans(db, Object.keys(A), 'id, data, surg, total'), rev = !!INV2_REV[q.role];
  const rows = Object.values(A).map(x => { const o = P[x.ref] || {}, d = parse(o.data, {}) || {}, sg = parse(o.surg, {}) || {};
    x.bg = ['ir', 'ko', 'it', 'sw', 'rt'].includes(sg.brand) ? sg.brand : (['ir', 'ko', 'it', 'sw', 'rt'].includes(d.brand) ? d.brand : '');
    if (rev) { x.rev = sg.finished && Number(sg.actual) > 0 ? Number(sg.actual) : (Number(o.total) || 0); x.margin = x.rev - x.cost; x.pct = x.rev ? Math.round(x.margin / x.rev * 1000) / 10 : null; }
    return x; });
  return { rows, rev };
};
R2.fore = async (db, C, q) => {
  const N = parseClampedInt(q.p.n, 30, 1, 180), td = tehranDay(), to = addDays(N, td);
  const AP = (await db.prepare(`SELECT id, plan, name, day, time, kind, doc FROM appts WHERE st='set' AND kind IN ('surg','tooth','soft') AND day>=? AND day<=? ORDER BY day, time`).bind(td, to).all()).results;
  const P = await loadStockReportPlans(db, AP.map(a => a.plan), 'id, name, data, surg'), seen = new Set(), need = {}, list = [];
  // a size recorded in the plan (brand + diameter + length; system only when written) → those items; otherwise the plan's brand group
  const spKey = sp => 'k:' + [nrm(sp.b), nrm(sp.sys || ''), nnum(sp.d), nnum(sp.l)].join('|');
  const match = (i, sp) => i.kind === 'fix' && nrm(i.b) === nrm(sp.b) && (!sp.sys || nrm(i.sys) === nrm(sp.sys)) && nnum(i.d) === nnum(sp.d) && nnum(i.l) === nnum(sp.l);
  const fixes = Object.values(C.I).filter(i => i.kind === 'fix'), SP = {};
  const stockOf = key => key.startsWith('k:') ? fixes.filter(i => match(i, SP[key])).reduce((a, i) => a + Math.max(0, Number(i.qty) || 0), 0) : fixes.filter(i => (C.G[nrm(i.b)] || '') === key.slice(2)).reduce((a, i) => a + Math.max(0, Number(i.qty) || 0), 0);
  AP.forEach(a => { const o = P[a.plan]; if (!o || seen.has(a.plan)) return; seen.add(a.plan); const d = parse(o.data, {}) || {}, pl = plannedImplantsOfPlan(d), sg = parse(o.surg, {}) || {}, done = new Set();
    (sg.sessions || []).forEach(s => Object.keys(s.imp || {}).forEach(t => done.add(t)));
    const req = {}; let left = pl.n - done.size;
    pl.teeth.filter(t => !done.has(t)).forEach(t => { const sp = pl.sp[t]; if (sp && sp.b && sp.d && sp.l) { const k = spKey(sp); SP[k] = { b: sp.b, sys: sp.sys || '', d: sp.d, l: sp.l }; req[k] = (req[k] || 0) + 1; left--; } });
    if (left > 0) { const k = 'g:' + (pl.g || '?'); req[k] = (req[k] || 0) + left; }
    if (!Object.keys(req).length) return;
    list.push({ day: a.day, time: a.time || '', plan: a.plan, name: a.name || o.name, doc: a.doc || '', n: Object.values(req).reduce((x, y) => x + y, 0), req });
    Object.keys(req).forEach(k => { const x = need[k] || (need[k] = { key: k, need: 0, first: a.day, risk: '', appts: 0, spec: k.startsWith('k:') ? SP[k] : null, g: k.startsWith('k:') ? (C.G[nrm(SP[k].b)] || '') : k.slice(2) }); x.need += req[k]; x.appts++; }); });
  // exact sizes take their own items first; the group need is checked against the group stock left after them
  const used = {}; Object.values(need).filter(x => x.spec).forEach(x => { used[x.g] = (used[x.g] || 0) + Math.min(x.need, stockOf(x.key)); });
  const rows = Object.values(need).map(x => { const st = x.spec ? stockOf(x.key) : Math.max(0, stockOf(x.key) - (used[x.g] || 0)); let cum = 0;
    for (const a of list) { if (!a.req[x.key]) continue; cum += a.req[x.key]; if (cum > st) { x.risk = a.day; break; } }
    return Object.assign(x, { stock: st, after: st - x.need, short: x.need > st ? x.need - st : 0 }); });
  return { rows, appts: list.map(a => Object.assign({}, a, { req: undefined })), n: N, to };
};
R2.pva = async (db, C, q) => {
  const { rows: SS } = await loadStockReportSessions(db, q.from, q.to), BY = {};
  SS.forEach(r => { const x = BY[r.plan.id] || (BY[r.plan.id] = { plan: r.plan, sg: r.sg, day: r.day, doc: r.s.by || '' }); if (r.day >= x.day) { x.day = r.day; x.doc = r.s.by || x.doc; } });
  const ids = Object.keys(BY), U = {};
  for (let i = 0; i < ids.length; i += 300) { const part = ids.slice(i, i + 300); (await db.prepare(`SELECT * FROM inv_moves WHERE type='use' AND day<=? AND ref IN (${part.map(() => '?').join(',')})`).bind(q.to, ...part).all()).results.forEach(m => { (U[m.ref] = U[m.ref] || []).push(m); }); }
  const rows = ids.map(id => { const x = BY[id], d = parse(x.plan.data, {}) || {}, pl = plannedImplantsOfPlan(d), fx = (U[id] || []).filter(m => (C.I[m.item] || {}).kind === 'fix'), un = fx.reduce((a, m) => a - (Number(m.delta) || 0), 0);
    const ug = [...new Set(fx.map(m => C.G[nrm((C.I[m.item] || {}).b)] || ''))].filter(Boolean), mis = [];
    if (pl.n !== un) mis.push('count'); if (pl.g && ug.some(g => g !== pl.g)) mis.push('brand');
    fx.forEach(m => { const t = (String(m.note || '').match(/(UR|UL|LR|LL)[1-8]/) || [''])[0], sp = pl.sp[t], i = C.I[m.item]; if (sp && sp.d && sp.l && i && (nnum(sp.d) !== nnum(i.d) || nnum(sp.l) !== nnum(i.l))) mis.push('size:' + t); });
    return { ref: id, name: x.plan.name || '', day: x.day, doc: x.doc, pn: pl.n, pg: pl.g, un, ug, items: fx.map(m => m.item), mis: [...new Set(mis)] }; }).filter(r => !q.F.doc || r.doc === q.F.doc);
  return { rows };
};
async function computeStockKpi(db, C, from, to, F) {
  const O = await stockBalancesBefore(db, C, from), E = await stockBalancesBefore(db, C, addDays(1, to)), M = await loadStockReportMoves(db, C, from, to, F), days = countDaysBetween(from, to) + 1;
  const ok = id => F.itemOk(C.I[id]), sum = (X, f) => Object.keys(X).filter(ok).reduce((a, id) => a + f(X[id]), 0);
  const ov = sum(O, x => x.v), cv = sum(E, x => x.v); let cogs = 0; const cons = new Set();
  M.forEach(m => { if (['use', 'out', 'waste'].includes(m.type)) cogs += -getStockMovementValue(C, m); if (isStockConsumption(m)) cons.add(m.item); });
  const avgInv = (ov + cv) / 2, turn = avgInv > 0 ? Math.round(cogs / avgInv * 100) / 100 : null, doh = cogs > 0 ? Math.round(avgInv / (cogs / days) * 10) / 10 : null;
  // stock-out: running end-of-day balance per tracked item (min set or ever received)
  const D = {}; (await db.prepare(`SELECT item, day, SUM(delta) d FROM inv_moves WHERE day>=? AND day<=? GROUP BY item, day`).bind(from, to).all()).results.forEach(x => { (D[x.item] = D[x.item] || {})[x.day] = Number(x.d) || 0; });
  const recv = new Set((await db.prepare(`SELECT DISTINCT item FROM inv_moves WHERE type='in' AND day<=?`).bind(to).all()).results.map(x => x.item));
  const early = new Set((await db.prepare(`SELECT DISTINCT item FROM inv_moves WHERE type='in' AND day<?`).bind(from).all()).results.map(x => x.item));
  const per = []; let ev = 0, sd = 0;
  // a day counts as stock-out only once the item has been in stock (opening balance, an earlier receipt, or a positive balance in the period)
  Object.values(C.I).filter(i => ok(i.id) && (i.act || D[i.id]) && (Number(i.min) > 0 || recv.has(i.id))).forEach(i => { let b = (O[i.id] || {}).q || 0, e = 0, n = 0, prev = b, live = b > 0 || early.has(i.id);
    for (let k = 0, day = from; k < days; k++, day = addDays(1, day)) { b += (D[i.id] || {})[day] || 0; if (b > 0) live = true; if (live && b <= 0) { n++; if (prev > 0) e++; } prev = b; }
    if (n || e) per.push({ item: i.id, days: n, events: e }); ev += e; sd += n; });
  const cs = (await db.prepare('SELECT lines FROM inv_cnt WHERE day>=? AND day<=?').bind(from, to).all()).results; let cl = 0, cz = 0;
  cs.forEach(s => (parse(s.lines, []) || []).forEach(l => { if (!ok(l.item)) return; cl++; if (l.cnt === l.sys) cz++; }));
  const slow = Object.keys(E).filter(id => ok(id) && E[id].q > 0 && !cons.has(id)).reduce((a, id) => a + E[id].v, 0);
  return { from, to, open: Math.round(ov), close: Math.round(cv), cogs: Math.round(cogs), turn, doh, events: ev, soDays: sd, counted: cl, exact: cz, acc: cl ? Math.round(cz / cl * 1000) / 10 : null, tied: Math.round(cv), slow: Math.round(slow), per };
}
R2.kpi = async (db, C, q) => { const len = countDaysBetween(q.from, q.to) + 1; const cur = await computeStockKpi(db, C, q.from, q.to, q.F), prev = await computeStockKpi(db, C, addDays(-len, q.from), addDays(-1, q.from), q.F); return { cur, prev, rows: cur.per }; };
R2.age = async (db, C, q) => {
  const td = tehranDay(), R = {};
  (await db.prepare(`SELECT item, day, delta, price, cost FROM inv_moves WHERE type='in' AND delta>0 ORDER BY day DESC, at DESC`).all()).results.forEach(m => { (R[m.item] = R[m.item] || []).push(m); });
  const B = [['b1', 30], ['b2', 90], ['b3', 180], ['b4', 1e9]];
  const rows = Object.values(C.I).filter(i => Number(i.qty) > 0 && q.F.itemOk(i)).map(i => { let left = Number(i.qty); const x = { item: i.id, qty: left, b1: 0, b2: 0, b3: 0, b4: 0, nd: 0, v1: 0, v2: 0, v3: 0, v4: 0, vnd: 0, oldest: '' }, avg = i.avg !== null && i.avg !== undefined ? i.avg : getFallbackUnitCost(C.FC, i);
    for (const m of R[i.id] || []) { if (left <= 0) break; const n = Math.min(left, Number(m.delta)), age = countDaysBetween(m.day, td), b = B.find(z => age <= z[1])[0], up = m.price !== null && m.price !== undefined ? Number(m.price) : (m.cost !== null && m.cost !== undefined ? m.cost : avg);
      x[b] += n; x['v' + b.slice(1)] += n * up; left -= n; x.oldest = m.day; }
    if (left > 0) { x.nd = left; x.vnd = left * avg; }
    ['v1', 'v2', 'v3', 'v4', 'vnd'].forEach(k => { x[k] = Math.round(x[k]); }); x.val = x.v1 + x.v2 + x.v3 + x.v4 + x.vnd; return x; });
  return { rows };
};
R2.price = async (db, C, q) => {
  const M = (await loadStockReportMoves(db, C, q.from, q.to, q.F, ['in'])).filter(m => m.price !== null && m.price !== undefined && Number(m.delta) > 0), A = {}, S = {};
  M.forEach(m => { const p = Number(m.price), n = Number(m.delta), x = A[m.item] || (A[m.item] = { item: m.item, first: p, fday: m.day, last: p, lday: m.day, min: p, max: p, qn: 0, qv: 0, lines: 0 });
    x.last = p; x.lday = m.day; x.min = Math.min(x.min, p); x.max = Math.max(x.max, p); x.qn += n; x.qv += n * p; x.lines++;
    const k = m.item + '|' + (m.sup || ''), s = S[k] || (S[k] = { item: m.item, sup: m.sup || '', supName: C.S[m.sup] || '', min: p, max: p, last: p, qn: 0, qv: 0, lines: 0 }); s.min = Math.min(s.min, p); s.max = Math.max(s.max, p); s.last = p; s.qn += n; s.qv += n * p; s.lines++; });
  const rows = Object.values(A).map(x => ({ item: x.item, first: x.first, fday: x.fday, last: x.last, lday: x.lday, min: x.min, max: x.max, avg: Math.round(x.qv / x.qn), n: x.qn, lines: x.lines, chg: x.first ? Math.round((x.last - x.first) / x.first * 1000) / 10 : null }));
  const bySup = Object.values(S).map(s => { const best = Math.min(...Object.values(S).filter(z => z.item === s.item).map(z => z.qv / z.qn)); return { item: s.item, sup: s.sup, supName: s.supName, min: s.min, max: s.max, last: s.last, avg: Math.round(s.qv / s.qn), n: s.qn, lines: s.lines, best: Math.round(s.qv / s.qn) === Math.round(best) ? 1 : 0 }; });
  return { rows, bySup };
};
R2.so = async (db, C, q) => {
  const M = (await loadStockReportMoves(db, C, q.from, q.to, q.F, ['use'])).filter(m => Number(m.qty) <= 0);
  return { rows: M.map(m => ({ day: m.day, at: m.at, ref: m.ref || '', name: m.refName || '', item: m.item, doc: m.by || '', qty: Number(m.qty) || 0, note: m.note || '' })) };
};
R2.pers = async (db, C, q) => {
  const M = await loadStockReportMoves(db, C, q.from, q.to, q.F, ['use']), S = {};
  M.forEach(m => { const k = (m.ref || '') + '|' + m.day, x = S[k] || (S[k] = { doc: m.by || '', g: {} }), g = stockItemGroup(C.I[m.item]); x.g[g] = (x.g[g] || 0) - (Number(m.delta) || 0); });
  const D = {}; Object.values(S).forEach(s => { (D[s.doc] = D[s.doc] || []).push(s); });
  const rows = []; Object.keys(D).forEach(doc => { const L = D[doc], gs = new Set(); L.forEach(s => Object.keys(s.g).forEach(g => gs.add(g)));
    INV2_GRP.filter(g => gs.has(g)).forEach(g => { const v = L.map(s => s.g[g] || 0), tot = v.reduce((a, b) => a + b, 0); rows.push({ doc, grp: g, surg: L.length, tot, avg: Math.round(tot / L.length * 100) / 100, min: Math.min(...v), max: Math.max(...v) }); }); });
  return { rows };
};
R2.bud = async (db, C, q) => {
  const months = (Array.isArray(q.p.months) ? q.p.months : []).slice(0, 36).filter(m => m && /^\d{4}-\d{2}$/.test(String(m.k)) && isDay(m.from) && isDay(m.to));
  if (!months.length) return { ok: false, error: 'ماه‌ها مشخص نیست.' };
  const B = {}; (await db.prepare(`SELECT * FROM inv_budget WHERE month IN (${months.map(() => '?').join(',')})`).bind(...months.map(m => m.k)).all()).results.forEach(b => { B[b.month + '|' + b.grp] = Number(b.amount) || 0; });
  const rows = [];
  for (const m of months) { const M = await loadStockReportMoves(db, C, m.from, m.to, q.F, ['in']), A = {}; M.forEach(x => { const g = stockItemGroup(C.I[x.item]); A[g] = (A[g] || 0) + Math.round(getStockMovementValue(C, x)); });
    INV2_GRP.forEach(g => { const b = B[m.k + '|' + g] || 0, a = A[g] || 0; if (b || a) rows.push({ month: m.k, grp: g, bud: b, act: a, var: a - b, pct: b ? Math.round(a / b * 1000) / 10 : null }); }); }
  return { rows };
};