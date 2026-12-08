/* ---- fix7e (2026-11-04): walker rv5 on the fix7d chain — task undo, prosthesis-only flag on re-referral, reviving a lost patient's surgery booking, stock move count.
   No wrappers left: confirm was folded into finance/021-pros2.js in step2 batch 13; invMove was folded into inventory/004-inv2.js in step2 batch 12; taskDone (lab/017), queueReopen (finance/021) and apptSet (surgery/007) were folded into their base definitions in step2 batch 6. ---- */
const FX7E_BK = ['surg', 'tooth', 'soft'];
/* confirm: the fix7e layer (no surgery booking for a patient already in the surgery room) was folded into finance/021-pros2.js (step2 batch 13) */
