/* ---- appointments ---- */
function cleanAppt(a) {
  a = a || {};
  return { plan: tcut(a.plan, 60), name: tcut(a.name, 200), phone: tcut(a.phone, 30), day: isDay(a.day) ? a.day : '', time: /^\d{2}:\d{2}$/.test(String(a.time || '')) ? a.time : '',
    dur: Math.max(10, Math.min(480, parseInt(a.dur, 10) || 60)), kind: APPT_KINDS.includes(a.kind) ? a.kind : 'other', doc: tcut(a.doc, 80), note: tcut(a.note, 500), by: tcut(a.by, 60), onl: ['1', '0'].includes(String(a.onl)) ? String(a.onl) : '' };
}
/* apptSave: saves an appointment: reads the booking task first, then the checks, the write, and the next checkup / «ready» tasks */
async function apptSave(db, req) {
  /* fix7c A7: the recall task booked from (read before the booking) */
  const t0 = nowIso(), tid = req.task ? tcut(req.task, 60) : '', tk0 = tid ? await db.prepare('SELECT kind, plan FROM tasks WHERE id=?').bind(tid).first() : null;
  /* fix7a: nameless (name required, way to add it), A3 (two receptionists on one booking task), R5 (warning before a surgery booking that makes no sense) — own block: its names are local */
  { const a = (req && req.appt && typeof req.appt === 'object') ? req.appt : {};
  const plan = tcut(a.plan, 60), o = plan ? await getRow(db, plan) : null;
  if (!tcut(a.name, 200)) {
    if (o && !o.name) return { ok: false, error: 'NONAME|' + o.id + '|این بیمار نام ندارد. برای گرفتن نوبت، نام بیمار لازم است؛ نام را بنویسید تا در پرونده ثبت شود.' };
    if (o && o.name) a.name = o.name;
  }
  const kind = String(a.kind || ''), aid = tcut(req.aid, 60), task = tcut(req.task, 60);
  if (task && !aid) {
    const ex = await db.prepare(`SELECT id, day, time FROM appts WHERE task=? AND st='set'`).bind(task).first();
    if (ex && (ex.day !== String(a.day || '') || ex.time !== String(a.time || ''))) return { ok: false, error: 'همکارتان همین حالا برای این بیمار نوبت داده است: ' + ex.day + (ex.time ? ' ساعت ' + ex.time : '') + '. اگر باید جابه‌جا شود، از تقویم همان نوبت را ویرایش کنید.', aid: ex.id };
    if (!ex) { const tk = await db.prepare('SELECT kind, done, plan FROM tasks WHERE id=?').bind(task).first();
      if (tk && Number(tk.done) && tk.kind === 'book') { const fu = await db.prepare(`SELECT id, day, time FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft') ORDER BY day LIMIT 1`).bind(tk.plan, tehranDay()).first();
        if (fu) return { ok: false, error: 'برای این بیمار نوبت جراحی داده شده است: ' + fu.day + (fu.time ? ' ساعت ' + fu.time : '') + '. اگر باید جابه‌جا شود، از تقویم همان نوبت را ویرایش کنید.', aid: fu.id }; } }
  }
  if (o && FX7A_BK.includes(kind) && !req.force) {
    let why = surgeryBookingBlockReason(o); if (why === 'surgery' && o.queue === 'surgdone') why = '';
    if (why && why !== 'gone') return { ok: false, needForce: 1, error: 'FORCE|' + FX7A_WHY[why] + ' با وجود این نوبت جراحی ثبت شود؟' };
  } }
  const a = cleanAppt(req.appt);
  if (!a.name) return { ok: false, error: 'بیمار را انتخاب کنید.' };
  if (!a.day) return { ok: false, error: 'تاریخ نوبت را درست وارد کنید.' };
  if (!a.time) return { ok: false, error: 'ساعت نوبت را انتخاب کنید.' };
  let id = tcut(req.aid, 60); const ops = [];
  if (!id && req.task) { const ex = await db.prepare(`SELECT id FROM appts WHERE task=? AND st='set'`).bind(tcut(req.task, 60)).first(); if (ex) id = ex.id; }
  const old8 = id ? await db.prepare('SELECT id, day FROM appts WHERE id=?').bind(id).first() : null; /* sec8 P2 */
  if (old8)
    ops.push(db.prepare(`UPDATE appts SET day=?, time=?, dur=?, kind=?, doc=?, note=?, phone=?, onl=?, st=CASE WHEN st IN ('cancel','noshow') THEN 'set' ELSE st END, sms=CASE WHEN day=? AND time=? THEN sms ELSE '' END, ref=CASE WHEN day=? THEN ref ELSE NULL END, refBy=CASE WHEN day=? THEN refBy ELSE NULL END WHERE id=?`).bind(a.day, a.time, a.dur, a.kind, a.doc, a.note, a.phone, a.onl, a.day, a.time, a.day, a.day, id));
  else ops.push(db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,onl,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id || uuid(), a.plan, a.name, a.phone, a.day, a.time, a.dur, a.kind, a.doc, a.note, 'set', '', nowIso(), a.by, a.onl, req.task ? tcut(req.task, 60) : null));
  if (req.task) ops.push(db.prepare('UPDATE tasks SET done=1, doneAt=?, note=?, by=? WHERE id=? AND done=0').bind(nowIso(), 'نوبت داده شد: ' + a.day + ' ' + a.time, a.by, tcut(req.task, 60)));
  ops.push(bump(db));
  await db.batch(ops);
  if (old8 && old8.day !== a.day) await clearProsthesisReferral(db, id); /* sec8 P2 */
  if (req.task) { const tk = await db.prepare('SELECT * FROM tasks WHERE id=?').bind(tcut(req.task, 60)).first();
    if (tk && tk.kind === 'recall' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(tk.plan).first()))
      await db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(uuid(), tk.plan, tk.name, tk.phone, 'recall', addMonths(12, isDay(a.day) ? a.day : undefined), nowIso(), 'چکاپ سالانه').run(); }
  if (a.plan) { if (['surg', 'tooth', 'soft'].includes(a.kind)) await db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind='book'`).bind(nowIso(), 'نوبت داده شد: ' + a.day + ' ' + a.time, a.plan).run();
    else await db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind='reno' AND info=?`).bind(nowIso(), 'نوبت داده شد: ' + a.day + ' ' + a.time, a.plan, a.kind).run(); }
  const day = await db.prepare(`SELECT COUNT(*) AS n FROM appts WHERE day=? AND kind='surg' AND st<>'cancel'`).bind(a.day).first();
  const r = { ok: true, surgCount: day ? day.n : 0 };
  /* fix7c: A7 the next checkup is planned when this one is done (not when it is booked); A8 a test / delivery visit booked from the calendar closes «ready» */
  { const ra = req.appt || {}, rplan = tcut(ra.plan, 60), ops = [];
  if (tk0 && tk0.kind === 'recall') ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='recall' AND done=0 AND created>=? AND id<>?`).bind(tk0.plan, t0, tid));
  if (rplan && ['tryin', 'rscr', 'rabt', 'deliv'].includes(ra.kind) && isDay(ra.day) && ra.day >= tehranDay()) ops.push(closeTasks(db, rplan, ['labready'], 'نوبت داده شد: ' + ra.day + ' ' + (ra.time || '')));
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); } }
  return r;
}