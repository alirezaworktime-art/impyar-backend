/* ---- m35: drug tracking code at discharge (one code for the whole prescription; optional), kept in surg.dis.rxc; can be corrected later ---- */
const cleanPrescriptionCode = v => tcut(normalizeDigitsAndTrim(String(v == null ? '' : v)).replace(/\s+/g, ' ').trim(), 60);
async function setPrescriptionTrackingCode(db, req, role) { if (!['staff', 'manager', 'surgery'].includes(role)) return { ok: false, error: 'اجازه‌ی این کار را ندارید.' };
  const o = await getRow(db, tcut(req.id, 80)); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' }; const sg = parse(o.surg, null); if (!sg || !sg.dis) return { ok: false, error: 'این بیمار هنوز ترخیص نشده است.' };
  const c = cleanPrescriptionCode(req.rxc); await db.batch([db.prepare(`UPDATE plans SET surg=json_set(surg,'$.dis.rxc',?) WHERE id=? AND json_valid(surg)`).bind(c, o.id), bump(db)]); return { ok: true, rxc: c }; }
