/* writes the status of an appointment with its task; then closes booking tasks the patient does not need, and takes a waiting surgery patient back to booking */
async function applyAppointmentStatus(db, req) {
  /* fix7a: R5 / A4 / A5 / W3b / W3c — noshow, cancel or «set again» of an appointment never creates or reopens a booking task for a patient who does not need one (open tasks read before) */
  const preAid = String((req && req.aid) || '');
  const preAp = !req || req.sms || !preAid ? null : await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(preAid).first();
  const before = preAp && preAp.plan ? new Set((await db.prepare(`SELECT id FROM tasks WHERE plan=? AND done=0 AND kind IN ('book','reno')`).bind(preAp.plan).all()).results.map(x => x.id)) : null;
  const id = String(req.aid || '');
  if (req.sms) { const r = await db.prepare('UPDATE appts SET sms=? WHERE id=?').bind(nowIso(), id).run(); if (!r.meta.changes) return { ok: false, error: 'این نوبت پیدا نشد.' }; await bump(db).run(); return { ok: true }; }
  const st = ['set', 'done', 'cancel', 'noshow'].includes(req.st) ? req.st : '';
  if (!st) return { ok: false, error: 'وضعیت نامعتبر است.' };
  if (st === 'done') { const a0 = await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(id).first(); if (a0 && a0.plan && ['surg', 'tooth', 'soft'].includes(a0.kind)) { const pq = await db.prepare('SELECT queue FROM plans WHERE id=?').bind(a0.plan).first(); if (pq && !['surgery', 'surgpart', 'surgdone'].includes(pq.queue || '')) return { ok: false, error: 'برای نوبت جراحی از «ارجاع به جراح» استفاده کنید' }; } }
  const doc = tcut(req.doc, 80);
  const r = await (doc ? db.prepare('UPDATE appts SET st=?, doc=? WHERE id=?').bind(st, doc, id) : db.prepare('UPDATE appts SET st=? WHERE id=?').bind(st, id)).run();
  if (!r.meta.changes) return { ok: false, error: 'این نوبت پیدا نشد.' };
  const a = await db.prepare('SELECT plan, name, phone, kind, task, doc FROM appts WHERE id=?').bind(id).first();
  if (a && a.task) await db.prepare('UPDATE tasks SET done=?, doneAt=? WHERE id=?').bind(st === 'done' ? 1 : 0, st === 'done' ? nowIso() : '', a.task).run();
  if (a && a.plan && st === 'set' && !a.task) await db.prepare(`UPDATE tasks SET done=1, doneAt=?, note='نیامد برگردانده شد' WHERE plan=? AND done=0 AND created>=? AND ((kind='reno' AND info=?) OR (kind='book' AND info IN ('noshow','cancel')))`).bind(nowIso(), a.plan, new Date(Date.now() - 864e5).toISOString(), a.kind).run();
  const BK = ['surg', 'tooth', 'soft'];
  if (a && a.plan && st === 'cancel' && !a.task && BK.includes(a.kind) && !(await db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft') AND id<>?`).bind(a.plan, tehranDay(), id).first())) {
    const pq = await db.prepare('SELECT queue FROM plans WHERE id=?').bind(a.plan).first();
    if (pq && !['lost', 'undecided'].includes(pq.queue || '') && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(a.plan).first())) await taskIns(db, { id: a.plan, name: a.name, data: '{}' }, 'book', tehranDay(), pq.queue === 'surgpart' ? 'cont' : 'cancel', a.phone).run();
  }
  if (a && a.plan && st === 'noshow' && !a.task) {
    const po = { id: a.plan, name: a.name, data: '{}' };
    if (BK.includes(a.kind)) { if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(a.plan).first())) await taskIns(db, po, 'book', tehranDay(), 'noshow', a.phone).run(); }
    else if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='reno' AND done=0 AND info=?`).bind(a.plan, a.kind).first())) await taskIns(db, po, 'reno', tehranDay(), a.kind, a.phone).run();
  }
  if (a && a.plan && st === 'done') await advanceProsthesisAfterAppt(db, a, id, doc);
  await bump(db).run();
  const out = { ok: true };
  /* fix7a: close the booking tasks this change made or reopened for a patient who does not need one */
  if (preAp && preAp.plan) {
    try { const o = await getRow(db, preAp.plan); let why = surgeryBookingBlockReason(o); if (why === 'ponly') why = ''; /* prosthesis-only: reno for its prosthesis visits stays */
      if (why) { const kinds = why === 'lost' ? ['book', 'reno'] : ['book'];
        const nw = (await db.prepare(`SELECT id, kind FROM tasks WHERE plan=? AND done=0 AND kind IN (${kinds.map(() => '?').join(',')})`).bind(preAp.plan, ...kinds).all()).results.filter(x => !before.has(x.id) || ['lost', 'undecided'].includes(why) && x.kind === 'book');
        if (nw.length) await db.batch([...nw.map(x => db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=? AND done=0`).bind(nowIso(), 'نوبت‌دهی لازم نیست: ' + (FX7A_WHY[why] || ''), x.id)), bump(db)]); }
    } catch (e) { console.error('fx7a apptSet', e && e.message); }
  }
  /* m38 (owner, 2026-11-17): a surgery appointment marked «نیامد» / «لغو» while its patient still waits in the surgery cartable (referred, no
     session recorded) takes the patient back to booking, exactly like «امروز جراحی نشد». Only for the appointment(s) that this referral itself closed. */
  try { if (req && !req.sms && (req.st === 'noshow' || req.st === 'cancel')) {
    const aid = String(req.aid || ''), ap = aid ? await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(aid).first() : null;
    if (ap && ap.plan && ['surg', 'tooth', 'soft'].includes(ap.kind)) { const o = await getRow(db, ap.plan);
      if (o && o.queue === 'surgery') { const back = (parse(o.surg, null) || {}).fx7back;
        if (back && Array.isArray(back.ap) && back.ap.map(String).includes(aid)) {
          const sc = await cancelSurgeryDay(db, { id: o.id, reason: req.st === 'noshow' ? 'بیمار نیامد (نوبت جراحی «نیامد» ثبت شد)' : 'نوبت جراحی لغو شد', by: req.by, _user: req._user }, 'staff');
          if (sc && sc.ok) out.m38back = sc.back; else console.error('m38 apptSet back', sc && sc.error); } } } } }
  catch (e) { console.error('m38 apptSet', e && e.message); }
  return out;
}
async function apptList(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-7), to = isDay(req.to) ? req.to : addDays(60);
  const { results } = await db.prepare('SELECT * FROM appts WHERE day>=? AND day<=? ORDER BY day, time').bind(from, to).all();
  return { ok: true, items: results };
}
