/* ---- pk1 (owner request, 2026-11-09): the consultant's global discount goes into the day's automatic invoice (clinic / doctor / proportional share);
   the surgical guide (amount per jaw) becomes a service line on the first surgery day ---- */
const PK1_SVC = 'سرجیکال گاید', PK1_TAG = 'تخفیف کلی مشاور';
const parsePositiveAmount = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[^\d.]/g, ''))); return Number.isFinite(n) && n > 0 && n <= 1e13 ? n : 0; };
const getGlobalDiscount = d => { const p = (d && d.pay) || {}; const amt = parsePositiveAmount(p.gdAmt); if (!amt) return null; return { amt, w: ['c', 'd', 't'].includes(p.gdw) ? p.gdw : 'c', why: tcut(String(p.gdwhy || '').trim(), 200) }; };
const getSurgicalGuideCharge = d => { const p = (d && d.pay) || {}; const j = ['U', 'L', 'B'].includes(p.sgdj) ? p.sgdj : ''; const a = parsePositiveAmount(p.sgda); if (!j || !a) return null; const n = j === 'B' ? 2 : 1; return { n, a, amt: n * a, j }; };
async function ensureSurgicalGuideService(db) {
  let s = await db.prepare('SELECT id FROM fin_svc WHERE name=?').bind(PK1_SVC).first();
  if (!s) { await db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,1)').bind('svpk1sgd', PK1_SVC, 's', 0, 'doctor', 990).run(); s = { id: 'svpk1sgd' }; }
  return s.id;
}
