/* 13. discharge after surgery (reception): prescription printed, care explained, difference settled */
async function discharge(db, req) {
  /* m35: drug tracking code at discharge (surg.dis.rxc); rxcOnly corrects it later */
  if (req && req.rxcOnly) return setPrescriptionTrackingCode(db, req, 'staff');
  const r = await dischargeCore.apply(this, arguments);
  try { const c = m35Rxc(req && req.rxc); if (r && r.ok && c) await db.batch([db.prepare(`UPDATE plans SET surg=json_set(surg,'$.dis.rxc',?) WHERE id=? AND json_valid(surg) AND json_extract(surg,'$.dis') IS NOT NULL`).bind(c, req.id), bump(db)]); } catch (e) { console.error('m35 rxc', e && e.message); }
  return r;
}
/* discharge without the m35 tracking code: fix7b A8 + fix6b B6 checks + the base */
async function dischargeCore(db, req) {
  /* fix7b A8: the prescription must be printed after the last surgery session (not earlier the same day) */
  const o7 = await getRow(db, req.id); if (o7) { const e = await checkSurgeryPrescription(db, o7); if (e) return { ok: false, error: e }; }
  /* fix6b B6: discharge says why it is refused */
  const o6 = await getRow(db, req.id); if (o6) { const sg = parse(o6.surg, null);
    if (o6.queue === 'surgery') return { ok: false, error: 'این بیمار هنوز در کارتابل جراحی است؛ ترخیص بعد از ثبت جلسه‌ی جراحی ممکن است.' };
    if (!sg || !(sg.sessions || []).length) return { ok: false, error: 'برای این بیمار جلسه‌ی جراحی ثبت نشده است؛ ترخیص بعد از ثبت جراحی ممکن است.' };
    if (!(o6.queue === 'surgdone' || o6.queue === 'surgpart')) return { ok: false, error: 'این بیمار در مرحله‌ی ترخیص نیست (جراحی او بسته شده یا طرح دوباره باز شده است).' };
    if (!sg.lastDay) return { ok: false, error: 'تاریخ آخرین جلسه‌ی جراحی این بیمار ثبت نشده است.' }; }
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const sg = parse(o.surg, null);
  if (!sg || !(o.queue === 'surgdone' || o.queue === 'surgpart') || !sg.lastDay) return { ok: false, error: 'این بیمار در مرحله‌ی ترخیص نیست.' }; /* m45b */
  if (sg.dis) return { ok: true };
  if (!((parse(o.data, {}) || {}).h || {}).file) return { ok: false, error: 'اول شماره پرونده‌ی بیمار را ثبت کنید.' }; /* fx1 */
  if (o.settle === 'pending') return { ok: false, error: 'اول تسویه‌ی اختلاف هزینه را تعیین تکلیف کنید.' };
  const rx = await db.prepare('SELECT at FROM rxlog WHERE plan=? ORDER BY at DESC LIMIT 1').bind(o.id).first();
  /* dm3: the prescription is optional */
  const dis = { at: nowIso(), by: tcut(req.by, 60), care: !!req.care, note: tcut(req.note, 500) };
  await db.batch([db.prepare(`UPDATE plans SET surg=json_set(surg,'$.dis',json(?)) WHERE id=? AND json_valid(surg)`).bind(JSON.stringify(dis), o.id), bump(db)]);
  return { ok: true };
}