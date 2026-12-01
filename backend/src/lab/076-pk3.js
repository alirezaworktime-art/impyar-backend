/* ---- pk3 (owner request, 2026-11-09): the lab reads the notes addressed to it on its order cards and can write a note (stage «لابراتوار», only its own notes editable) ---- */
Object.assign(LAB_ACTIONS, { fxNote: 1 }); FX_W.lab = 1;
{ const _n = fxNote; fxNote = async function (db, req, role) {
  if (role === 'lab') { const op = String((req && req.op) || 'list');
    if (op === 'add' || op === 'edit') { req.stage = 'lab'; if (!tcut(String(req.author || '').trim(), 60)) req.author = tcut(req.by, 60) || 'لابراتوار'; }
    if (op === 'edit' || op === 'del') { const n = await db.prepare('SELECT role FROM fx_note WHERE id=? AND del=0').bind(tcut(req.nid, 60)).first(); if (!n) return { ok: false, error: 'این توضیح پیدا نشد.' }; if (n.role !== 'lab') return { ok: false, error: 'لابراتوار فقط توضیح‌های خودش را می‌تواند تغییر دهد.' }; } }
  return _n.apply(this, arguments); }; }
async function pk3Attach(db, items) {
  await fxInit(db); const plans = [...new Set(items.map(x => x && x.plan).filter(Boolean))].slice(0, 400); if (!plans.length) return;
  const q = `SELECT id, plan, at, stage, by, kind, text, img, author, tos FROM fx_note WHERE del=0 AND tos LIKE '%"lab"%' AND plan IN (${plans.map(() => '?').join(',')}) ORDER BY at DESC`;
  const N = (await db.prepare(q).bind(...plans).all()).results, by = {}; N.forEach(n => { (by[n.plan] = by[n.plan] || []).push(n); });
  items.forEach(x => { if (x && x.plan) x.notes = (by[x.plan] || []).slice(0, 8).map(n => ({ id: n.id, at: n.at, stage: n.stage, by: n.by, author: n.author, kind: n.kind, text: n.text, img: n.kind === 'pen' ? n.img : '' })); });
}
{ const _l = labList; labList = async function (db, ver, role) {
  const r = await _l.apply(this, arguments);
  try { if (role === 'lab' && r && r.ok && !r.same && Array.isArray(r.items) && r.items.length) await pk3Attach(db, r.items); } catch (e) { console.error('pk3 labList', e && e.message); }
  return r; }; }
{ const _l = l6List; l6List = async function (db, req) {
  const r = await _l.apply(this, arguments);
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) await pk3Attach(db, r.items); } catch (e) { console.error('pk3 l6List', e && e.message); }
  return r; }; }
{ const _l = l5List; l5List = async function (db, req) {
  const r = await _l.apply(this, arguments);
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) await pk3Attach(db, r.items); } catch (e) { console.error('pk3 l5List', e && e.message); }
  return r; }; }
