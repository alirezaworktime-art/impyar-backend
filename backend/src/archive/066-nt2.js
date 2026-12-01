/* ---- nt2: notes with date, writer and recipients — paper-file notes (data.arc.msgs: day + by typed by hand, recipients) and stage notes (fx_note: date automatic, writer + recipients by hand) ---- */
const NT2_K = ['surg', 'unc', 'pros', 'lab', 'plan', 'cons', 'staff'];
a10Msgs = v => (Array.isArray(v) ? v : []).slice(0, 20).map(m => m && typeof m === 'object' ? { t: tcut(String(m.t || '').trim(), 1000), to: [...new Set((Array.isArray(m.to) ? m.to : []).map(String).filter(k => NT2_K.includes(k)))], day: isDay(m.day) ? m.day : '', by: tcut(String(m.by || '').trim(), 60) } : null).filter(m => m && m.t && m.to.length);
let NT2_MIG = false;
{ const _i = fxInit; fxInit = async function (db) { await _i.apply(this, arguments); if (NT2_MIG) return; for (const c of ['author', 'tos']) { try { await db.prepare('ALTER TABLE fx_note ADD COLUMN ' + c + ' TEXT').run(); } catch (e) { } } NT2_MIG = true; }; }
{ const _n = fxNote; fxNote = async function (db, req, role) {
  const op = String((req && req.op) || 'list');
  if (op === 'add' || op === 'edit') { if (!tcut(String(req.author || '').trim(), 60)) return { ok: false, error: 'نویسنده‌ی توضیح را بنویسید.' }; }
  const r = await _n.apply(this, arguments);
  if (r && r.ok && r.nid && (op === 'add' || op === 'edit')) {
    const to = [...new Set((Array.isArray(req.to) ? req.to : []).map(String).filter(k => NT2_K.includes(k)))];
    await db.prepare('UPDATE fx_note SET author=?, tos=? WHERE id=?').bind(tcut(String(req.author || '').trim(), 60), JSON.stringify(to), r.nid).run();
  }
  return r;
}; }
