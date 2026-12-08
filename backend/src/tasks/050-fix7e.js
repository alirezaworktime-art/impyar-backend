/* ---- fix7e (2026-11-04): walker rv5 on the fix7d chain — task undo, prosthesis-only flag on re-referral, reviving a lost patient's surgery booking, stock move count.
   Wrappers only (binding reassigned): confirm. invMove was folded into inventory/004-inv2.js in step2 batch 12; taskDone (lab/017), queueReopen (finance/021) and apptSet (surgery/007) were folded into their base definitions in step2 batch 6. ---- */
const FX7E_BK = ['surg', 'tooth', 'soft'];
/* fix7e: the consultant confirms (again) a plan of a patient who is already in the surgery room — no surgery booking task / «surgery today» appointment */
{ const _cf7e = confirm; confirm = async function (db, req) {
  const rec = req && req.record, o = rec && rec.id ? await getRow(db, String(rec.id)) : null;
  if (o && o.queue === 'surgery' && req.next) req = Object.assign({}, req, { next: '' });
  return _cf7e.call(this, db, req); }; }
