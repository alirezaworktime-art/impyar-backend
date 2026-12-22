/* ---- patient images and documents (radiographs, photos, PDFs) ---- */
const FILE_KINDS = ['opg', 'cbct', 'pre', 'post', 'intra', 'doc', 'other'], FILE_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
async function fileAdd(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const f = req.file || {}, data = String(f.data || ''), thumb = String(f.thumb || '');
  if (!FILE_MIME.includes(f.mime)) return { ok: false, error: 'فقط عکس (JPG، PNG) یا PDF.' };
  if (!data || data.length > 1900000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return { ok: false, error: 'فایل بیش از حد بزرگ است (حداکثر حدود ۱٫۴ مگابایت).' };
  if (thumb && (thumb.length > 60000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(thumb))) return { ok: false, error: 'پیش‌نمایش نامعتبر است.' };
  const n = await db.prepare('SELECT COUNT(*) AS n FROM files WHERE plan=? AND del=0').bind(o.id).first();
  if (n && n.n >= 80) return { ok: false, error: 'برای این بیمار بیش از ۸۰ فایل ثبت شده است.' };
  const id = uuid(), now = nowIso();
  await db.batch([db.prepare('INSERT INTO files (id,plan,kind,name,mime,size,thumb,data,note,at,by,del) VALUES (?,?,?,?,?,?,?,?,?,?,?,0)')
    .bind(id, o.id, FILE_KINDS.includes(f.kind) ? f.kind : 'other', tcut(f.name, 120), f.mime, Math.round(data.length * 3 / 4), thumb, data, tcut(f.note, 300), now, tcut(req.by, 60)), bump(db)]);
  return { ok: true, id };
}
async function fileGet(db, req) {
  const f = await db.prepare('SELECT id, plan, kind, name, mime, data, at, by FROM files WHERE id=? AND del=0').bind(String(req.fid || '')).first();
  return f ? { ok: true, file: f } : { ok: false, error: 'این فایل پیدا نشد.' };
}
async function fileDel(db, req) {
  const r = await db.prepare('UPDATE files SET del=1 WHERE id=? AND del=0').bind(String(req.fid || '')).run();
  if (!r.meta.changes) return { ok: false, error: 'این فایل پیدا نشد.' };
  await bump(db).run(); return { ok: true };
}