/* doctor and surgery do not see money: parts, surgery amounts and money task texts are removed */
const FX4_SGM = ['planned', 'actual', 'diff', 'refund', 'settledDiff', 'waived', 'waiveNote', 'settleNote', 'fx4ac', 'm52d']; /* m52d: m52a surgery-part cash discount */
function stripMoneyFields(r) {
  if (!r || typeof r !== 'object') return r;
  if (r.data && typeof r.data === 'object') { r.data = Object.assign({}, r.data); delete r.data.parts; delete r.data.fx4chg; delete r.data.ctot; if (r.data.arc && typeof r.data.arc === 'object') { r.data.arc = Object.assign({}, r.data.arc); delete r.data.arc.vt; if (Array.isArray(r.data.arc.visits)) r.data.arc.visits = r.data.arc.visits.map(v => Object.assign({}, v, { cost: 0, paid: 0 })); } }
  if (r.surg && typeof r.surg === 'object') { r.surg = Object.assign({}, r.surg); FX4_SGM.forEach(k => delete r.surg[k]); }
  if (Array.isArray(r.tasks)) r.tasks = r.tasks.map(t => ['collect', 'paylost', 'payok'].includes(t.kind) ? Object.assign({}, t, { info: '' }) : t);
  delete r.bal;
  return r;
}
async function applyMoneyVisibility(db, r, action, role) {
  r = await applyMoneyVisibilityCore(db, r, action, role);
  /* fix6b A4: every plan the client opens carries its version (queue also reaches the client through ping) */
  try { if (r && r.ok !== false) { const tag = d => { if (d && typeof d === 'object') d._v = String(d.updatedAt || ''); };
    if (action === 'queue') (r.items || []).forEach(it => tag(it.data)); else tag(r.data); } } catch (e) { }
  return r;
}
/* applyMoneyVisibility's own rule (called only by applyMoneyVisibility) */
async function applyMoneyVisibilityCore(db, r, action, role) {
  if (!r || r.ok === false) return r;
  if (role === 'surgery' || role === 'doctor') {
    if (action === 'queue') { (r.items || []).forEach(stripMoneyFields); if (Array.isArray(r.tasks)) stripMoneyFields(r); }
    else stripMoneyFields(r);
    return r;
  }
  if ((action === 'get' || action === 'pdfFull') && FX4_MONEYR[role] && r.id) { const o = await getRow(db, r.id); if (o) r.bal = await getPatientBalance(db, o); }
  return r;
}
/* debtors and creditors from the same balance */
async function listDebtorsAndCreditors(db, role) {
  await loadOtherServiceCharges(db); /* M4 */
  const [pl, pa, rf] = await db.batch([db.prepare(`SELECT id, name, total, data, settle, surg, queue, surgN, pros, status FROM plans`), db.prepare(`SELECT plan, kind, amount, st FROM pays WHERE st<>'del'`), db.prepare('SELECT plan, amount, st FROM refunds')]);
  const P = {}, R = {}; pa.results.forEach(p => (P[p.plan] = P[p.plan] || []).push(p)); rf.results.forEach(x => (R[x.plan] = R[x.plan] || []).push(x));
  const debt = [], cred = [];
  for (const o of pl.results) {
    const ps = P[o.id] || [], rs = R[o.id] || []; if (!ps.length && !rs.length && !['confirmed', 'modified'].includes(o.status || '')) continue;
    const b = calcPatientBalance(o, ps, rs), d = parse(o.data, {}) || {}, ph = role === 'manager' ? '' : (((d.h) || {}).phone || '');
    const started = b.paid > 0 || b.wait > 0 || b.treated;
    if (b.rest > 0 && started && b.total > 0 && !b.hold) debt.push({ id: o.id, name: o.name, phone: ph, total: b.total, paid: b.paid, wait: b.wait, rest: b.rest, q: o.queue || '' });
    if (b.credit > 0) cred.push({ id: o.id, name: o.name, phone: ph, total: b.total, paid: b.paid, credit: b.credit, rfOpen: b.rfOpen, q: o.queue || '' });
  }
  debt.sort((x, y) => y.rest - x.rest); cred.sort((x, y) => y.credit - x.credit);
  return { debt, cred };
}