/* ---- id1 (owner, 2026-11-05): patient identity — mobile required at reception («موبایل ندارد» tick allowed), same-name prompt;
   other clinics: optional phone, same-name asks «same patient / new patient»; cheques: number and bank required everywhere. ---- */
const ID1_PH = /^09\d{9}$/;
const id1Chq = p => p && p.kind === 'chq' && (!String(p.no || '').trim() || !String(p.bank || '').trim()) ? 'شماره‌ی چک و بانک را بنویسید.' : '';
let ID1_OK = false;
async function initOtherClinicPhoneColumn(db) { if (ID1_OK) return; await initOtherClinicPlanTable(db); try { await db.prepare('ALTER TABLE oc_pat ADD COLUMN phone TEXT').run(); } catch (e) { } ID1_OK = true; }
/* handleOtherClinics: the id1 wrapper (same-name patient, optional phone) was folded into other-clinics/032-oc1.js */
