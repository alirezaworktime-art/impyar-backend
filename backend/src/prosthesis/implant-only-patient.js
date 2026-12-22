/* ---- pl11 (owner, 2026-11-05): reception «فقط ایمپلنت» (surgery only; no prosthesis stage, impression or lab tasks) and «فقط اوردنچر» ---- */
const isImplantOnlyPatient = o => { try { return !!(((parse(o && o.data, {}) || {}).h || {}).iOnly); } catch (e) { return false; } };
async function clearImplantOnlyProsthesis(db, id) {
  if (!id) return; const o = await getRow(db, String(id)); if (!o || !isImplantOnlyPatient(o)) return;
  await db.batch([db.prepare('UPDATE plans SET pros=NULL WHERE id=? AND pros IS NOT NULL').bind(o.id), closeTasks(db, o.id, ['impr', 'labready', 'pcall', 'pweek', 'pfail'], 'فقط ایمپلنت — پروتز جای دیگر'), bump(db)]);
}
