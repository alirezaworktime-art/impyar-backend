/* ---- fix7a (owner, 2026-11-04): patient journey, admission → consultant outcome → surgery booking (review rv1 A1–A13, walker W3/W10; decisions R3 R4 R5 R8).
   No wrappers left: the fix7a parts live in queue (core/001-core2.js), checkUndecidedAllowed (finance/026-fx4.js), toSurgery (core/003-fix5.js), confirm (finance/021-pros2.js),
   patientEventTitle (tasks/018-flow4.js) and routeEarlyActions (archive/036-arc6.js) (new actions markPatientLeft / returnPlanToDoctor / savePatientName + online-form claim).
   apptSave, applyAppointmentStatus, bookLost, bookUndo, undecided (core/003), undecidedSet (consultant/008), queueReopen (finance/021) and gatedPaymentStep (finance/025) were folded into their base definitions in step2 batch 6. ---- */
const FX7A_BK = ['surg', 'tooth', 'soft'];
const FX7A_CART = ['waiting', 'reviewing', 'consult', 'consulting'];
const fx7aConf = o => !!o && (o.status === 'confirmed' || o.status === 'modified');
const fx7aPOnly = o => { try { return !!((parse(o.data, {}) || {}).h || {}).pOnly; } catch (e) { return false; } };
/* R5: a surgery booking only makes sense for a confirmed, active patient */
function surgeryBookingBlockReason(o) {
  if (!o) return 'gone';
  const q = o.queue || '';
  if (q === 'lost') return 'lost';
  if (q === 'undecided') return 'undecided';
  if (q === 'surgery' || q === 'surgdone') return 'surgery';
  if (!fx7aConf(o)) return 'unconfirmed';
  if (fx7aPOnly(o)) return 'ponly';
  return '';
}
const FX7A_WHY = { lost: 'این بیمار انصراف داده است (بایگانی).', undecided: 'این بیمار هنوز تصمیم نگرفته است (پیگیری مردد).', unconfirmed: 'طرح درمان این بیمار هنوز تأیید نشده است.', ponly: 'این بیمار «فقط پروتز» است و جراحی ندارد.', surgery: 'این بیمار همین حالا در جراحی است یا جراحی‌اش انجام شده است.' };
async function cancelOpenSurgeryAppointments(db, planId, from) { /* every still-open surgery appointment (past ones too: A4/A11) */
  const r = await db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND kind IN ('surg','tooth','soft')${from ? ' AND day<?' : ''}`).bind(...(from ? [planId, from] : [planId])).all();
  const ids = r.results.map(x => x.id);
  if (ids.length) await db.batch(ids.map(id => db.prepare(`UPDATE appts SET st='cancel' WHERE id=? AND st='set'`).bind(id)));
  return ids;
}
async function addPatientJourneyEvent(db, plan, role, title, detail) {
  await db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), plan, nowIso(), 'خودکار', role || '', 'fx7a', 'plan', tcut(title, 200), tcut(detail || '', 500)).run();
}
/* R3 / A1: «جراحی امروز» (consultant, no time) that did not happen → the next day an automatic booking task «جراحی امروز انجام نشد» */
async function closeMissedTodaySurgeries(db) {
  const td = tehranDay();
  const r = await db.prepare(`SELECT a.id, a.plan, a.day, a.phone, p.queue, p.status FROM appts a JOIN plans p ON p.id=a.plan WHERE a.kind='surg' AND a.st='set' AND a.time='' AND a.note='جراحی خارج نوبت' AND a.day<? AND a.day>=?`).bind(td, addDays(-60)).all();
  if (!r.results.length) return;
  for (const a of r.results) {
    const o = await getRow(db, a.plan); if (!o) continue;
    const q = o.queue || '';
    if (q === 'surgery' || q === 'surgdone' || q === 'surgpart') { await db.prepare(`UPDATE appts SET st='done' WHERE id=? AND st='set'`).bind(a.id).run(); continue; }
    const ok = (q === '' || q === 'done') && fx7aConf(o) && !fx7aPOnly(o);
    const ops = [db.prepare(`UPDATE appts SET st=? WHERE id=? AND st='set'`).bind(ok ? 'noshow' : 'cancel', a.id)];
    if (ok && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'book', td, 'tnd', a.phone || undefined));
    ops.push(bump(db)); await db.batch(ops);
    if (ok) await addPatientJourneyEvent(db, o.id, '', 'جراحی امروز انجام نشد', 'روز ' + a.day + ' «جراحی امروز» داشت ولی به جراح ارجاع نشد؛ کار نوبت‌دهی جراحی برای پذیرش ساخته شد.');
  }
}
/* A9: «فکر می‌کند» only for a plan the patient has not signed (or a changed plan waiting for a new signature) — step2 batch 11: folded into checkUndecidedAllowed, finance/026-fx4.js */
/* undecided (consultant) and «بیمار رفت»: no surgery booking stays open (W10) */
async function closeSurgeryBookingOfPatient(db, id, lost) {
  const ca = await cancelOpenSurgeryAppointments(db, id, '');
  await db.batch([closeTasks(db, id, lost ? ['book', 'reno', 'impr', 'labready', 'uncover'] : ['book'], lost ? 'انصراف قطعی' : 'بیمار مردد شد'), bump(db)]);
  return ca;
}
/* A13: confirming the same plan twice (two tabs, double tap) is not an «edit» — folded into confirm, finance/021-pros2.js (step2 batch 13) */
/* history titles: folded into EV_CAT, tasks/018-flow4.js */
/* patientEventTitle: folded into tasks/018-flow4.js */
/* R4: reception «بیمار رفت» — a patient in the plan doctor's or the consultant's cartable becomes undecided with a phone follow-up tomorrow */
async function markPatientLeft(db, req, role) {
  if (role !== 'staff' && role !== 'consultant') return { ok: false, error: 'این کار با ورود منشی است.' };
  const o = await getRow(db, tcut(req.id, 60)); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const q = o.queue || '';
  if (!FX7A_CART.includes(q)) return { ok: false, error: 'این بیمار دیگر در کارتابل پزشک یا مشاور نیست؛ صفحه را تازه کنید.' };
  const now = nowIso(), note = tcut(req.note, 500), by = tcut(req.by, 60);
  const lost = Object.assign(parse(o.lost, {}) || {}, { r: 'بیمار رفت', note, at: now, by, left: q });
  const r = await db.prepare(`UPDATE plans SET queue='undecided', lost=? WHERE id=? AND queue=?`).bind(JSON.stringify(lost), o.id, q).run();
  if (!r.meta.changes) return { ok: false, error: 'وضعیت این بیمار همین حالا عوض شد؛ صفحه را تازه کنید.' };
  await db.batch([closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'جایگزین شد'), taskIns(db, o, 'fol1', addDays(1), 'بیمار رفت'), taskIns(db, o, 'fol4', addDays(28), 'بیمار رفت'), bump(db)]);
  await closeSurgeryBookingOfPatient(db, o.id);
  return { ok: true, id: o.id, from: q };
}
/* R8: consultant «برگشت به پزشک طرح درمان» with a required note */
async function returnPlanToDoctor(db, req, role) {
  if (role !== 'consultant') return { ok: false, error: 'این کار با ورود مشاور است.' };
  const note = tcut(req.note, 500).trim(); if (note.length < 3) return { ok: false, error: 'توضیح برای پزشک طرح درمان را بنویسید.' };
  const o = await getRow(db, tcut(req.id, 60)); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (!['consult', 'consulting'].includes(o.queue || '')) return { ok: false, error: 'این بیمار در کارتابل مشاور نیست؛ صفحه را تازه کنید.' };
  const now = nowIso(), back = { note, at: now, by: tcut(req.by, 60) || 'مشاور' };
  const r = await db.prepare(`UPDATE plans SET queue='waiting', queuedAt=?, updatedAt=?, data=json_set(json_set(data,'$.fx7back',json(?)),'$.updatedAt',?) WHERE id=? AND queue IN ('consult','consulting') AND json_valid(data)`).bind(now, now, JSON.stringify(back), now, o.id).run();
  if (!r.meta.changes) return { ok: false, error: 'وضعیت این بیمار همین حالا عوض شد؛ صفحه را تازه کنید.' };
  await bump(db).run();
  return { ok: true, id: o.id };
}
/* nameless patients: the name is written into the file before a booking */
async function savePatientName(db, req, role) {
  if (role !== 'staff' && role !== 'consultant') return { ok: false, error: 'ثبت نام بیمار با ورود منشی یا مشاور است.' };
  const name = tcut(String(req.name || '').trim(), 200); if (name.length < 2) return { ok: false, error: 'نام بیمار را بنویسید.' };
  const o = await getRow(db, tcut(req.id, 60)); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.name) return { ok: true, id: o.id, name: o.name, same: 1 };
  const r = await db.prepare(`UPDATE plans SET name=?, data=json_set(data,'$.h.name',?) WHERE id=? AND COALESCE(name,'')='' AND json_valid(data)`).bind(name, name, o.id).run();
  if (!r.meta.changes) { const o2 = await getRow(db, o.id); return { ok: true, id: o.id, name: (o2 && o2.name) || name }; }
  await db.batch([db.prepare(`UPDATE tasks SET name=? WHERE plan=? AND COALESCE(name,'')=''`).bind(name, o.id), db.prepare(`UPDATE appts SET name=? WHERE plan=? AND COALESCE(name,'')=''`).bind(name, o.id), bump(db)]);
  return { ok: true, id: o.id, name };
}
/* A8: one filled online form = one file (atomic claim before queueAdd) */
async function claimIntakeForm(db, req) {
  const tok = String(req.intake || ''); if (!tok) return null;
  if (!req.id) req.id = uuid();
  const id = tcut(req.id, 60);
  const c = await db.prepare(`UPDATE intake SET plan=? WHERE tok=? AND st='filled' AND COALESCE(plan,'')=''`).bind(id, tok).run();
  if (c.meta.changes) return null;
  const r = await db.prepare('SELECT st, plan FROM intake WHERE tok=?').bind(tok).first();
  if (r && r.plan === id) return null; /* the same receptionist's retry */
  if (!r) return { ok: false, error: 'این فرم آنلاین پیدا نشد؛ صفحه را تازه کنید.' };
  if (r.st === 'new') return { ok: false, error: 'بیمار هنوز این فرم را نفرستاده است.' };
  if (r.plan && (await getRow(db, r.plan))) return { ok: false, error: 'این فرم را همکارتان همین حالا پذیرش کرد؛ بیمار در صف هست.', id: r.plan };
  return { ok: false, error: 'این فرم حذف یا بسته شده است؛ صفحه را تازه کنید.' };
}
/* routeEarlyActions: the fix7a layer was folded into archive/036-arc6.js */
