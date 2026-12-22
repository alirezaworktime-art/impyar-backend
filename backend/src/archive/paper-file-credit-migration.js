/* ---------- m41b (owner, 2026-11-17): a paper file whose earlier payments are more than its cost after discount leaves the patient in credit
   (the owner's new rule; it replaces the 22 Aban rule that raised the file total to the payments). Only when the file neither says «حساب تسویه است»
   nor gives a remaining debt: those two still fix the balance the file states. Files stored under the old rule are recomputed once. ---------- */
/* syncPaperFileBalance: folded into archive/036-arc6.js */
/* once: the files stored with a raised total */
let M41B_DONE = false;
async function recomputeOverpaidPaperFiles(db) {
  if (M41B_DONE) return; M41B_DONE = true;
  try { if (await kvGet(db, 'm41bArc')) return;
    const ids = (await db.prepare(`SELECT id FROM plans WHERE id LIKE 'arc-%' AND data LIKE '%"over":%'`).all()).results.map(r => r.id); let n = 0;
    for (const id of ids) { try { const o = await getRow(db, id), a = ((parse(o && o.data, {}) || {}).arc) || {}; if ((Number(a.over) || 0) > 0) { await syncPaperFileBalance(db, id); n++; } } catch (e) { console.error('m41b mig', id, e && e.message); } }
    await kvSet(db, 'm41bArc', nowIso() + ' ' + n).run();
  } catch (e) { M41B_DONE = false; console.error('m41b mig', e && e.message); }
}
/* handle: the m41b migration call was folded into core/022-xl3.js */
