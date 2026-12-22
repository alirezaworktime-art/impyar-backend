async function setPhoto(db, req) {
  const v = String(req.photo || '');
  if (v && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 600000)) return { ok: false, error: 'عکس نامعتبر یا خیلی بزرگ است.' };
  const r = await db.prepare('UPDATE plans SET photo=? WHERE id=?').bind(v, String(req.id || '')).run();
  if (!r.meta.changes) return { ok: false, error: 'این بیمار پیدا نشد؛ اول طرح را ذخیره کنید.' };
  return { ok: true };
}