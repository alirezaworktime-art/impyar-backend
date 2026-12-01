/* ---- M4: invoices for services outside the plan (category «سایر» and parts sold) are owed in the patient's file too ---- */
let FX7_X = null, FX7_XT = 0;
async function fx7XLoad(db) {
  if (FX7_X && Date.now() - FX7_XT < 60000) return; const X = {};
  try { const rows = (await db.prepare(`SELECT plan, lines, total, discC, discD, parts FROM fin_inv WHERE st='ok' AND plan NOT LIKE 'x:%'`).all()).results;
    for (const r of rows) { const L = parse(r.lines, []) || [], tot = Number(r.total) || 0, oa = L.filter(l => l && l.cat === 'o').reduce((s, l) => s + (Number(l.amt) || 0), 0), parts = Number(r.parts) || 0;
      const x = (tot > 0 ? Math.round(oa * (tot - (Number(r.discC) || 0) - (Number(r.discD) || 0)) / tot) : 0) + parts; if (x > 0) X[r.plan] = (X[r.plan] || 0) + x; } } catch (e) { }
  FX7_X = X; FX7_XT = Date.now();
}
{ const _bc = fx4BalCalc; fx4BalCalc = function (o, pays, rfs) {
  const r = _bc(o, pays, rfs), x = (FX7_X && o && FX7_X[o.id]) || 0; if (!x) return r;
  if (o._fx7gate && o._fx7gate !== 'deliv') { const used = Math.min(Math.max(0, r.paid), x); r.paid -= used; r.rest = r.total - r.paid - r.wait; return r; } /* the plan's payment gate does not count money paid for other services */
  r.total += x; r.rest = r.total - r.paid - r.wait; r.credit = r.hold ? 0 : Math.max(0, r.paid - r.total - r.rfOpen); r.xtra = x; return r; }; }
{ const _fb = fx4Bal; fx4Bal = async (db, o) => { await fx7XLoad(db); return _fb(db, o); }; }
{ const _fl = fx4Lists; fx4Lists = async (db, role) => { await fx7XLoad(db); return _fl(db, role); }; }
{ const _fs = fx4Short; fx4Short = (db, o, step) => _fs(db, o ? Object.assign({}, o, { _fx7gate: step }) : o, step); }