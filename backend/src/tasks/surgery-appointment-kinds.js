/* ---- fix7e (2026-11-04): walker rv5 on the fix7d chain — task undo, prosthesis-only flag on re-referral, reviving a lost patient's surgery booking, stock move count.
   No wrappers left: confirm in step2 batch 13; invMove in step2 batch 12; taskDone (lab/017), queueReopen (finance/021) and apptSet (surgery/007) were folded into their base definitions in step2 batch 6. ---- */
const FX7E_BK = ['surg', 'tooth', 'soft'];
