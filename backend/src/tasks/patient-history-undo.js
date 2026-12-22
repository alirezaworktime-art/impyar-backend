/* snapshot around a mutation, so it can be undone as a whole */
async function takePatientSnapshot(db, plan) {
  const [o, t, a, l] = await db.batch([db.prepare('SELECT pros FROM plans WHERE id=?').bind(plan), db.prepare('SELECT id, done, doneAt FROM tasks WHERE plan=?').bind(plan), db.prepare('SELECT id, st FROM appts WHERE plan=?').bind(plan), db.prepare('SELECT id, st, data FROM labs WHERE plan=?').bind(plan)]);
  const pr = o.results[0] ? parse(o.results[0].pros, null) : null;
  return { pros: pr ? JSON.stringify(Object.assign({}, pr, { log: undefined })) : '', labd: Object.fromEntries(l.results.map(x => [x.id, x.data || ''])), stage: pr ? pr.stage : null, tasks: Object.fromEntries(t.results.map(x => [x.id, [x.done, x.doneAt]])), appts: Object.fromEntries(a.results.map(x => [x.id, x.st])), labs: Object.fromEntries(l.results.map(x => [x.id, x.st])) };
}
function diffPatientSnapshots(b, a) {
  const u = { newTasks: Object.keys(a.tasks).filter(k => !(k in b.tasks)), newAppts: Object.keys(a.appts).filter(k => !(k in b.appts)), tasks: {}, appts: {}, labs: {}, stage: b.stage !== a.stage ? b.stage : undefined, pros: b.pros !== undefined && b.pros !== a.pros ? b.pros : undefined, labd: {} };
  for (const k in b.labd || {}) if (a.labd && k in a.labd && b.labd[k] !== a.labd[k]) u.labd[k] = b.labd[k];
  for (const k in b.tasks) if (k in a.tasks && (b.tasks[k][0] !== a.tasks[k][0])) u.tasks[k] = b.tasks[k];
  for (const k in b.appts) if (k in a.appts && b.appts[k] !== a.appts[k]) u.appts[k] = b.appts[k];
  for (const k in b.labs) if (k in a.labs && b.labs[k] !== a.labs[k]) u.labs[k] = b.labs[k];
  return u;
}
/* changes the status of an appointment and adds to the answer (_undo) what is needed to take the change back */
async function setAppointmentWithUndo(db, req) {
  if (req.sms) return applyAppointmentStatus(db, req);
  const a0 = await db.prepare('SELECT plan FROM appts WHERE id=?').bind(String(req.aid || '')).first();
  const before = a0 && a0.plan ? await takePatientSnapshot(db, a0.plan) : null;
  const out = await applyAppointmentStatus(db, req);
  if (out && out.ok && before) { const after = await takePatientSnapshot(db, a0.plan); out._undo = Object.assign(diffPatientSnapshots(before, after), { plan: a0.plan }); }
  return out;
}
async function undoPatientEvent(db, req) {
  /* fix6a: only the newest change of a patient can be undone */
  { const e6 = await db.prepare('SELECT id, plan, undone FROM events WHERE id=?').bind(String(req.eid || '')).first();
    if (e6 && e6.plan && !e6.undone) { const nw = await getNewestPatientEvent(db, e6.plan); if (nw && nw.id !== e6.id) return { ok: false, error: 'بعد از این مورد تغییر دیگری برای همین بیمار ثبت شده است؛ فقط آخرین تغییر را می‌شود برگرداند.' }; } }
  const e = await db.prepare('SELECT * FROM events WHERE id=?').bind(String(req.eid || '')).first();
  if (!e || !e.undo) return { ok: false, error: 'این مورد قابل برگرداندن نیست.' };
  if (e.undone) return { ok: false, error: 'قبلاً برگردانده شده است.' };
  if (Date.now() - Date.parse(e.at) > 864e5) return { ok: false, error: 'بیش از یک روز گذشته؛ دیگر قابل برگرداندن نیست.' };
  const u = parse(e.undo, null); if (!u) return { ok: false, error: 'اطلاعات برگرداندن ناقص است.' };
  const ops = [];
  for (const id of u.newTasks || []) ops.push(db.prepare('DELETE FROM tasks WHERE id=?').bind(id));
  for (const id of u.newAppts || []) ops.push(db.prepare('DELETE FROM appts WHERE id=?').bind(id));
  for (const id in u.tasks || {}) ops.push(db.prepare('UPDATE tasks SET done=?, doneAt=? WHERE id=?').bind(u.tasks[id][0], u.tasks[id][1] || '', id));
  for (const id in u.appts || {}) ops.push(db.prepare('UPDATE appts SET st=? WHERE id=?').bind(u.appts[id], id));
  for (const id in u.labs || {}) ops.push(db.prepare('UPDATE labs SET st=?, upd=? WHERE id=?').bind(u.labs[id], nowIso(), id));
  for (const id in u.labd || {}) ops.push(db.prepare('UPDATE labs SET data=? WHERE id=?').bind(u.labd[id], id));
  if (u.pros !== undefined && u.pros !== null) { const o = await getRow(db, u.plan); const cur = o ? parse(o.pros, null) : null, pb = u.pros ? parse(u.pros, null) : null;
    if (pb && o) { pb.log = ((cur && cur.log) || []).concat([{ k: pb.stage, at: nowIso(), by: tcut(req.by, 60), note: 'برگردانده شد' }]).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pb), u.plan)); }
    else if (!pb && o) ops.push(db.prepare('UPDATE plans SET pros=NULL WHERE id=?').bind(u.plan)); }
  else if (u.stage !== undefined && u.stage !== null) { const o = await getRow(db, u.plan); const pr = o ? parse(o.pros, null) : null; if (pr) { pr.log = (pr.log || []).filter(x => !(x.k === pr.stage && Date.parse(x.at) >= Date.parse(e.at) - 5000)); pr.stage = u.stage; pr.at = nowIso(); pr.log.push({ k: u.stage, at: pr.at, by: tcut(req.by, 60), note: 'برگردانده شد' }); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), u.plan)); } }
  ops.push(db.prepare('UPDATE events SET undone=1 WHERE id=?').bind(e.id), bump(db), lbump(db));
  await db.batch(ops);
  return { ok: true, title: e.title, id: u.plan };
}