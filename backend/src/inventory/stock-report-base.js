function invLabel(i) { if (!i) return ''; if (i.kind === 'other' || i.kind === 'gen') return i.name || ''; const bs = [i.b, i.sys].filter(Boolean).join(' '); return bs + (i.kind === 'fix' ? ' ' + [i.d, i.l].filter(Boolean).join('×') : ' ' + (i.kind === 'heal' ? 'هیلینگ ' : i.kind === 'cover' ? 'کاور ' : i.kind === 'abut' ? 'اباتمنت ' : '') + (i.d || '')); }
/* ---------------- reports ---------------- */
const INV2_KINDS = ['stock', 'asof', 'kardex', 'flow', 'buy', 'bysup', 'bypat', 'bybrand', 'bydoc', 'monthly', 'suggest', 'stale', 'low', 'count', 'waste', 'value', 'recon', 'users', 'daily', 'abc',
  'fail', 'margin', 'fore', 'pva', 'kpi', 'age', 'price', 'so', 'pers', 'bud', 'po', 'po3', 'lead'];
const countDaysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
const parseClampedInt = (v, d, lo, hi) => { const n = parseInt(toEnD(v), 10); return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
async function loadStockReportContext(db) {
  const [it, sp] = await db.batch([db.prepare('SELECT * FROM inv_items'), db.prepare('SELECT * FROM inv_sup')]);
  const I = {}; it.results.forEach(x => { I[x.id] = x; });
  const S = {}; sp.results.forEach(x => { S[x.id] = x.name; });
  const st = parse(await kvGet(db, 'settings'), {}) || {}, G = {}; (st.catalog || []).forEach(c => { if (c && c.b) G[nrm(c.b)] = c.g || ''; });
  return { I, S, G, FC: await loadStockItemCosts(db), clinic: st.clinic || '' };
}
// filters: item, kind (fix / heal / cover / other / hc), b, sys, d, l (item); sup, doc, by, type (move)
function makeStockReportFilter(f) {
  f = f && typeof f === 'object' ? f : {}; const g = k => tcut(f[k], 80);
  const F = { item: g('item'), kind: g('kind'), b: nrm(g('b')), sys: nrm(g('sys')), d: g('d') ? nnum(g('d')) : '', l: g('l') ? nnum(g('l')) : '', sup: g('sup'), doc: g('doc'), by: g('by'), type: INV2_TYPES.includes(f.type) ? f.type : '' };
  F.itemOk = i => !!i && (!F.item || i.id === F.item) && (!F.kind || (F.kind === 'hc' ? (i.kind === 'heal' || i.kind === 'cover') : i.kind === F.kind)) && (!F.b || nrm(i.b) === F.b) && (!F.sys || nrm(i.sys) === F.sys) && (!F.d || nnum(i.d) === F.d) && (!F.l || nnum(i.l) === F.l);
  F.moveOk = m => (!F.type || m.type === F.type) && (!F.sup || m.sup === F.sup) && (!F.by || m.by === F.by) && (!F.doc || (m.type === 'use' && m.by === F.doc));
  return F;
}
const getStockMovementValue = (C, m) => (m.val !== null && m.val !== undefined ? Number(m.val) : (Number(m.delta) || 0) * getFallbackUnitCost(C.FC, C.I[m.item]));
const isEstimatedMovementValue = m => (m.val === null || m.val === undefined) && Number(m.delta) !== 0;
async function stockBalancesBefore(db, C, before) {
  const r = (await db.prepare(`SELECT item, SUM(delta) q, SUM(COALESCE(val,0)) v, SUM(CASE WHEN val IS NULL THEN delta ELSE 0 END) nq FROM inv_moves WHERE day<? GROUP BY item`).bind(before).all()).results, O = {};
  r.forEach(x => { O[x.item] = { q: Number(x.q) || 0, v: (Number(x.v) || 0) + (Number(x.nq) || 0) * getFallbackUnitCost(C.FC, C.I[x.item]), est: !!Number(x.nq) }; });
  return O;
}
async function loadStockReportMoves(db, C, from, to, F, types) {
  const r = (await db.prepare(`SELECT * FROM inv_moves WHERE day>=? AND day<=?${types ? ` AND type IN (${types.map(t => `'${t}'`).join(',')})` : ''} ORDER BY day, at LIMIT 30001`).bind(from, to).all()).results;
  const out = r.slice(0, 30000).filter(m => F.itemOk(C.I[m.item]) && F.moveOk(m)); out.trunc = r.length > 30000; return out;
}
const isStockConsumption = m => m.type === 'use' || m.type === 'out';
const buildStockItemMap = (C, ids) => { const o = {}; ids.forEach(id => { const i = C.I[id]; if (i && !o[id]) o[id] = { id, kind: i.kind, b: i.b, sys: i.sys, d: i.d, l: i.l, name: i.name, unit: i.unit, g: C.G[nrm(i.b)] || '' }; }); return o; };
const listSelectedTeeth = s => (Array.isArray(s) ? s : Object.keys(s || {}).filter(k => s[k]));
function plannedImplantsOfPlan(d) {
  const s = (d && d.s) || {}, imp = s.imp || {}, teeth = listSelectedTeeth(imp.sel).filter(k => I2_TOOTH.test(k)), sp = {};
  (Array.isArray(imp.sp) ? imp.sp : []).forEach(r => { if (r && r.k) sp[r.k] = r; });
  let n = teeth.length; ['aox', 'ovd'].forEach(id => { listSelectedTeeth((s[id] || {}).sel).filter(k => !I2_TOOTH.test(k) && k.includes(':')).forEach(k => { n += parseInt(k.split(':')[1], 10) || 0; }); });
  return { n, teeth, sp, g: ['ir', 'ko', 'it', 'sw', 'rt'].includes(d && d.brand) ? d.brand : '' };
}
async function loadStockReportPlans(db, ids, cols) {
  const out = {}; ids = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < ids.length; i += 300) { const part = ids.slice(i, i + 300); (await db.prepare(`SELECT ${cols} FROM plans WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results.forEach(o => { out[o.id] = o; }); }
  return out;
}
// surgery sessions (savedAt day in range) with their implants
async function loadStockReportSessions(db, from, to) {
  const r = (await db.prepare(`SELECT id, name, data, surg, pros, total FROM plans WHERE surg IS NOT NULL AND surg<>'' AND surgAt IS NOT NULL`).all()).results, out = [];
  r.forEach(o => { const sg = parse(o.surg, null); if (!sg) return; (sg.sessions || []).forEach((s, k) => { const day = tehranDay(s.savedAt || s.at); if (day >= from && day <= to) out.push({ plan: o, sg, s, k, day }); }); });
  return { rows: out, plans: r };
}
const findSupplierOnDay = (rc, id, day) => { const L = rc[id] || []; let s = ''; for (const x of L) { if (x.day > day) break; if (x.sup) s = x.sup; } return s; };