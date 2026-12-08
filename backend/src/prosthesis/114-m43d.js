/* ---------- m43d (owner, 2026-11-17): temporary prosthesis — PMMA tooth by tooth, Essix and denture by jaw, each with its own tariff.
   Paper files: two new treatments «روکش موقت Essix» (esx) and «روکش موقت دنچر» (dnt), counted by jaw (scan U / L / B like the surgical guide);
   in «مراحل پروتز» the PMMA steps carry teeth and the Essix step carries the jaw. Accounting: two services so the manager can set tariff and
   doctor share for each. ---------- */
const M43D_ES = 'روکش موقت Essix', M43D_DN = 'روکش موقت دنچر';
try { ARC6_K.esx = 1; ARC6_K.dnt = 1; M2_NO_I.esx = 1; M2_NO_I.dnt = 1; M1_ARC_NM.esx = M43D_ES; M1_ARC_NM.dnt = M43D_DN; M14_SVC.tmp_es = M43D_ES; M14_SVC.tmp_dn = M43D_DN;
  if (!M35_KEYS.includes('esx')) M35_KEYS.push('esx', 'dnt'); A13_TEETH.pmma = 1; A13_TEETH.pmmail = 1; } catch (e) { console.error('m43d maps', e && e.message); }
let M43D_READY = false;
