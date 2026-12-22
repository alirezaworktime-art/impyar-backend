/* ---------- surgery day ---------- */
/* send the patient to the surgeon's list */
async function toSurgery(db, id) {
  /* remember where the patient came from when sent to the surgeon */
  const o = await getRow(db, id), pq = o ? (o.queue || '') : null, sg0 = o ? (parse(o.surg, null) || {}) : {};
  const ap = o ? (await db.prepare("SELECT id FROM appts WHERE plan=? AND day=? AND st='set' AND kind IN ('surg','tooth','soft')").bind(o.id, tehranDay()).all()).results.map(x => x.id) : [];
  const r = await sendPatientToSurgery(db, id);
  if (r && r.ok && o && pq !== 'surgery') {
    const back = { q: pq, fin: !!sg0.finished, at: nowIso(), ap: ap.slice(0, 20) };
    await db.prepare("UPDATE plans SET surg=json_set(CASE WHEN json_valid(surg) THEN surg ELSE '{}' END,'$.fx7back',json(?)) WHERE id=? AND queue='surgery'").bind(JSON.stringify(back), o.id).run();
  }
  return r;
}
/* check the plan, consent and queue, then move the patient to the surgery queue */
async function sendPatientToSurgery(db, id) {
  /* a prosthesis-only patient is never referred to surgery */
  const o7 = await getRow(db, id);
  if (o7 && isProsthesisOnlyPatient(o7) && o7.queue !== 'surgery') return { ok: false, error: 'این بیمار «فقط پروتز» است (ایمپلنت جای دیگر کاشته شده)؛ ارجاع به جراحی ندارد. برای کار پروتز از «ارجاع به پزشک…» قالب‌گیری یا مرحله‌ی پروتز را بزنید.' };
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue === 'lost') return { ok: false, error: 'بیمار انصراف داده است' };
  if (o.status !== 'confirmed' && o.status !== 'modified') return { ok: false, error: 'فقط طرح درمانِ تأییدشده به جراحی فرستاده می‌شود.' };
  if (o.queue === 'surgery') return { ok: true };
  if (!o.sign) return { ok: false, error: 'رضایت‌نامه‌ی این بیمار امضا نشده؛ اول مشاور امضا بگیرد.' };
  if (!['', 'done', 'surgdone', 'surgpart'].includes(o.queue || '')) return { ok: false, error: 'این بیمار هنوز در کارتابل پزشک طرح درمان یا مشاور است.' };
  const sg = parse(o.surg, null) || { sessions: [] };
  sg.finished = false;
  await db.batch([db.prepare(`UPDATE plans SET queue='surgery', surgAt=?, surg=? WHERE id=? AND COALESCE(queue,'')=?`).bind(nowIso(), JSON.stringify(sg), o.id, o.queue || ''), db.prepare(`UPDATE tasks SET done=1, doneAt=? WHERE plan=? AND kind='book' AND done=0`).bind(nowIso(), o.id),
    db.prepare(`UPDATE appts SET st='done' WHERE plan=? AND day=? AND st='set' AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay()), bump(db)]);
  return { ok: true };
}