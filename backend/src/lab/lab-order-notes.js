/* ---- pk3 (owner request, 2026-11-09): the lab reads the notes addressed to it on its order cards and can write a note (stage «لابراتوار», only its own notes editable) ---- */
async function attachLabNotes(db, items) {
  await initPatientNotesTable(db); const plans = [...new Set(items.map(x => x && x.plan).filter(Boolean))].slice(0, 400); if (!plans.length) return;
  const q = `SELECT id, plan, at, stage, by, kind, text, img, author, tos FROM fx_note WHERE del=0 AND tos LIKE '%"lab"%' AND plan IN (${plans.map(() => '?').join(',')}) ORDER BY at DESC`;
  const N = (await db.prepare(q).bind(...plans).all()).results, by = {}; N.forEach(n => { (by[n.plan] = by[n.plan] || []).push(n); });
  items.forEach(x => { if (x && x.plan) x.notes = (by[x.plan] || []).slice(0, 8).map(n => ({ id: n.id, at: n.at, stage: n.stage, by: n.by, author: n.author, kind: n.kind, text: n.text, img: n.kind === 'pen' ? n.img : '' })); });
}
