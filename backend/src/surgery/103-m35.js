/* ---- m35: drug tracking code at discharge (one code for the whole prescription; optional), kept in surg.dis.rxc; can be corrected later ---- */
const m35Rxc = v => tcut(fxNum(String(v == null ? '' : v)).replace(/\s+/g, ' ').trim(), 60);
{ const _d = discharge; discharge = async function (db, req) { if (req && req.rxcOnly) return m35RxcSet(db, req, 'staff'); const r = await _d.apply(this, arguments);
  try { const c = m35Rxc(req && req.rxc); if (r && r.ok && c) await db.batch([db.prepare(`UPDATE plans SET surg=json_set(surg,'$.dis.rxc',?) WHERE id=? AND json_valid(surg) AND json_extract(surg,'$.dis') IS NOT NULL`).bind(c, req.id), bump(db)]); } catch (e) { console.error('m35 rxc', e && e.message); }
  return r; }; }
async function m35RxcSet(db, req, role) { if (!['staff', 'manager', 'surgery'].includes(role)) return { ok: false, error: 'اجازه‌ی این کار را ندارید.' };
  const o = await getRow(db, tcut(req.id, 80)); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' }; const sg = parse(o.surg, null); if (!sg || !sg.dis) return { ok: false, error: 'این بیمار هنوز ترخیص نشده است.' };
  const c = m35Rxc(req.rxc); await db.batch([db.prepare(`UPDATE plans SET surg=json_set(surg,'$.dis.rxc',?) WHERE id=? AND json_valid(surg)`).bind(c, o.id), bump(db)]); return { ok: true, rxc: c }; }
