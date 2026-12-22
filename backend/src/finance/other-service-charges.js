/* ---- M4: invoices for services outside the plan (category «سایر» and parts sold) are owed in the patient's file too ---- */
let FX7_X = null, FX7_XT = 0;
async function loadOtherServiceCharges(db) {
  if (FX7_X && Date.now() - FX7_XT < 60000) return; const X = {};
  try { const rows = (await db.prepare(`SELECT plan, lines, total, discC, discD, parts FROM fin_inv WHERE st='ok' AND plan NOT LIKE 'x:%'`).all()).results;
    for (const r of rows) { const L = parse(r.lines, []) || [], tot = Number(r.total) || 0, oa = L.filter(l => l && l.cat === 'o').reduce((s, l) => s + (Number(l.amt) || 0), 0), parts = Number(r.parts) || 0;
      const x = (tot > 0 ? Math.round(oa * (tot - (Number(r.discC) || 0) - (Number(r.discD) || 0)) / tot) : 0) + parts; if (x > 0) X[r.plan] = (X[r.plan] || 0) + x; } } catch (e) { }
  FX7_X = X; FX7_XT = Date.now();
}
/* step2 batch 11: the M4 layers of calcPatientBalance, getPatientBalance, listDebtorsAndCreditors and paymentShortageForStep were folded into finance/026-fx4.js */