/* ---- fix7b: surgery day → discharge → follow-ups → uncovering (journey review 2026-11-04) ---- */
const FX7B_SK = ['surg', 'tooth', 'soft'];
const fx7bFri = d => (isDay(d) && new Date(d + 'T12:00:00Z').getUTCDay() === 5) ? addDays(1, d) : d;
/* R1 / A1 / A4: remember where the patient came from when sent to the surgeon */
toSurgery = (orig => async function (db, id) {
  const o = await getRow(db, id), pq = o ? (o.queue || '') : null, sg0 = o ? (parse(o.surg, null) || {}) : {};
  const ap = o ? (await db.prepare("SELECT id FROM appts WHERE plan=? AND day=? AND st='set' AND kind IN ('surg','tooth','soft')").bind(o.id, tehranDay()).all()).results.map(x => x.id) : [];
  const r = await orig.apply(this, arguments);
  if (r && r.ok && o && pq !== 'surgery') {
    const back = { q: pq, fin: !!sg0.finished, at: nowIso(), ap: ap.slice(0, 20) };
    await db.prepare("UPDATE plans SET surg=json_set(CASE WHEN json_valid(surg) THEN surg ELSE '{}' END,'$.fx7back',json(?)) WHERE id=? AND queue='surgery'").bind(JSON.stringify(back), o.id).run();
  }
  return r;
})(toSurgery);
/* «امروز جراحی نشد»: every patient on the surgeon's list goes back where he came from; today's surgery appointment is not «done» */
fx5SurgCancel = async function (db, req, role) {
  if (!['staff', 'surgery', 'consultant', 'manager'].includes(role)) return { ok: false, error: 'این کار با این ورود ممکن نیست.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'surgery') return { ok: false, error: 'این بیمار در کارتابل جراحی نیست.' };
  const why = tcut(req.reason, 300); if (why.length < 3) return { ok: false, error: 'دلیل را بنویسید.' };
  const sg = parse(o.surg, null) || {}, back = sg.fx7back && typeof sg.fx7back === 'object' ? sg.fx7back : null, n = (sg.sessions || []).length || Number(o.surgN) || 0;
  const to = !n ? 'done' : back ? (back.q === 'surgdone' || back.q === 'surgpart' ? back.q : (back.fin ? 'surgdone' : 'surgpart')) : (sg.finishedAt ? 'surgdone' : 'surgpart');
  delete sg.fx7back; if (to === 'surgdone') sg.finished = true; else if (to === 'surgpart') sg.finished = false;
  const now = nowIso(), td = tehranDay(), who = tcut((req._user && req._user.name) || req.by, 60), ops = [];
  ops.push(db.prepare("UPDATE plans SET queue=?, surg=?, surgAt=CASE WHEN ?='done' THEN '' ELSE surgAt END WHERE id=? AND queue='surgery'").bind(to, JSON.stringify(sg), to, o.id));
  const apIds = back && Array.isArray(back.ap) ? back.ap.map(String).slice(0, 20) : null, apNote = 'انجام نشد — ' + why;
  const apSet = "UPDATE appts SET st='cancel', note=substr(CASE WHEN COALESCE(note,'')='' THEN ? ELSE note || ' · ' || ? END,1,300) WHERE plan=? AND st='done' AND ";
  if (apIds) { if (apIds.length) ops.push(db.prepare(apSet + 'id IN (' + apIds.map(() => '?').join(',') + ')').bind(apNote, apNote, o.id, ...apIds)); }
  else ops.push(db.prepare(apSet + "day=? AND kind IN ('surg','tooth','soft')").bind(apNote, apNote, o.id, td));
  let title;
  if (to === 'done') { ops.push(closeTasks(db, o.id, ['book'], 'جایگزین شد'), taskIns(db, o, 'book', td, tcut('جراحی انجام نشد: ' + why, 300))); title = 'جراحی انجام نشد؛ بیمار به نوبت‌دهی برگشت'; }
  else if (to === 'surgpart') { if (!(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0").bind(o.id).first())) ops.push(taskIns(db, o, 'book', td, 'cont')); title = 'جلسه‌ی امروز جراحی انجام نشد؛ بیمار به «ادامه‌ی جراحی» برگشت'; }
  else title = 'جلسه‌ی اضافه‌ی جراحی انجام نشد؛ بیمار به «جراحی‌شده» برگشت';
  ops.push(db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, now, who, role, 'fx5sc', 'plan', title, tcut(why, 500)), bump(db));
  await db.batch(ops);
  return { ok: true, back: to };
};
/* A7: the approximate uncovering date follows the surgeon's 3 / 4 months */
cov_ready = (orig => function (ses, brand) { const m = Number(ses && ses.unc); return (m >= 2 && m <= 7) ? addMonths(Math.round(m)) : orig.apply(this, arguments); })(cov_ready);
/* A3: a prosthesis record without a stage (uncovering recorded before the last session) does not stop the prosthesis start */
async function fx7bStash(db, o) { const p = o && o.pros ? parse(o.pros, null) : null; if (!o || !o.pros || (p && p.stage)) return null; await db.prepare('UPDATE plans SET pros=NULL WHERE id=?').bind(o.id).run(); return p || {}; }
async function fx7bUnstash(db, id, stash, ok) {
  const o = await getRow(db, id); const p = o && o.pros ? parse(o.pros, null) : null;
  if (ok && p && p.stage) { if (stash.unc) p.unc = Object.assign({}, stash.unc, p.unc || {}); p.log = (Array.isArray(stash.log) ? stash.log : []).concat(p.log || []).slice(-80); await db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p), id).run(); }
  else if (!p) await db.prepare('UPDATE plans SET pros=? WHERE id=? AND pros IS NULL').bind(JSON.stringify(stash), id).run();
}
const FX7B_AK = { uncover: ['uncover', 'آنکاوری ایمپلنت‌ها'], impr: ['impr', 'قالب‌گیری'] };
/* after a saved session: Friday shift and no months-long delay of merged dates (A6, B1), no duplicate calls (W4), «تعیین انکاوری» (R9) */
async function fx7bAfterSurg(db, o, req, before) {
  const id = o.id, ses = req.session || {}, ops = [], now = nowIso(), pd = parse(o.data, {}) || {}, ph = tcut((pd.h || {}).phone, 30), doc = tcut((pd.h || {}).doc, 80);
  const newTask = (kind, due, info, note, appt) => { const tid = uuid(); ops.push(db.prepare("INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,'',?,'',?,?)").bind(tid, id, o.name, ph, kind, due, note || '', now, tcut(info, 300)));
    if (appt) ops.push(db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), id, o.name, ph, due, '', 30, appt[0], doc, appt[1] + (kind === 'uncover' && info ? ' — دندان ' + info : ''), 'set', '', now, 'خودکار', tid)); };
  for (const b of before) {
    const cur = await db.prepare('SELECT id, due, info, done FROM tasks WHERE id=?').bind(b.id).first(); if (!cur || Number(cur.done)) continue;
    if (cur.due === b.due && cur.info === b.info) continue;
    const gap = (Date.parse(cur.due + 'T12:00:00Z') - Date.parse(b.due + 'T12:00:00Z')) / 864e5;
    const age = (Date.parse(tehranDay() + 'T12:00:00Z') - Date.parse((tehranDay(b.created) || tehranDay()) + 'T12:00:00Z')) / 864e5;
    if (gap > 30 && age > 30) { /* B1 (sessions more than a month apart only): keep the earlier implants on their own date, the new ones get their own task */
      const old = new Set(String(b.info || '').split(',').filter(Boolean)), add = String(cur.info || '').split(',').filter(k => k && !old.has(k));
      ops.push(db.prepare('UPDATE tasks SET due=?, info=? WHERE id=?').bind(b.due, b.info || '', b.id), db.prepare("UPDATE appts SET day=? WHERE task=? AND st='set'").bind(b.due, b.id));
      if (add.length) newTask(b.kind, fx7bFri(cur.due), add.join(','), '', FX7B_AK[b.kind]);
    } else if (fx7bFri(cur.due) !== cur.due) { const d = fx7bFri(cur.due); ops.push(db.prepare('UPDATE tasks SET due=? WHERE id=?').bind(d, b.id), db.prepare("UPDATE appts SET day=? WHERE task=? AND st='set'").bind(d, b.id)); }
  }
  /* W4: two sessions the same day → one call of each kind per day */
  const calls = (await db.prepare("SELECT id, kind, due FROM tasks WHERE plan=? AND done=0 AND kind IN ('numb','week') ORDER BY created, id").bind(id).all()).results, seen = new Set();
  calls.forEach(t => { const k = t.kind + '|' + t.due; if (seen.has(k)) ops.push(db.prepare("UPDATE tasks SET done=1, doneAt=?, note='تکراری (دو جلسه در یک روز)' WHERE id=?").bind(now, t.id)); seen.add(k); });
  /* R9: cover screws without the uncovering tick → reception decides the uncovering 3 months later */
  const imp = ses.imp && typeof ses.imp === 'object' ? ses.imp : {}, cov = Object.keys(imp).filter(k => (imp[k] || {}).ht === 'cover');
  if (cov.length && ses.unc !== undefined && ses.unc !== null && ses.unc !== '' && Number(ses.unc) === 0 && !(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='uncover' AND done=0").bind(id).first()))
    newTask('uncover', fx7bFri(addMonths(3)), cov.join(','), 'تعیین انکاوری', null);
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
}
surgSave = (orig => async function (db, req) {
  const ses = req.session && typeof req.session === 'object' ? req.session : {}, imp = ses.imp && typeof ses.imp === 'object' ? ses.imp : {};
  const bad = Object.keys(imp).filter(k => { const m = imp[k] || {}; return !String(m.b == null ? '' : m.b).trim() || !String(m.d == null ? '' : m.d).trim() || !String(m.l == null ? '' : m.l).trim(); });
  if (bad.length) return { ok: false, error: 'برند، قطر و طول فیکسچر این دندان‌ها ثبت نشده: ' + bad.slice(0, 12).map(k => tcut(k, 4)).join('، ') }; /* A9 */
  const id = String(req.id || ''), o = await getRow(db, id);
  const stash = o && o.queue === 'surgery' && req.finish ? await fx7bStash(db, o) : null;
  const before = o ? (await db.prepare("SELECT id, kind, due, info, created FROM tasks WHERE plan=? AND done=0 AND kind IN ('uncover','impr')").bind(id).all()).results : [];
  let r; try { r = await orig.apply(this, arguments); } catch (e) { if (stash) await fx7bUnstash(db, id, stash, false); throw e; }
  if (stash) await fx7bUnstash(db, id, stash, !!(r && r.ok !== false));
  if (r && r.ok !== false && o) await fx7bAfterSurg(db, o, req, before).catch(e => console.error('fix7b surg', e && e.message));
  return r;
})(surgSave);
surgStop = (orig => async function (db, req) {
  const id = String(req.id || ''), o = await getRow(db, id), stash = o && o.queue === 'surgpart' ? await fx7bStash(db, o) : null;
  let r; try { r = await orig.apply(this, arguments); } catch (e) { if (stash) await fx7bUnstash(db, id, stash, false); throw e; }
  if (stash) await fx7bUnstash(db, id, stash, !!(r && r.ok !== false));
  return r;
})(surgStop);
/* A8: the prescription must be printed after the last surgery session (not earlier the same day) */
async function fx7bRxErr(db, o) {
  const sg = parse(o.surg, null) || {}; if (sg.dis || !['surgdone', 'surgpart'].includes(o.queue || '') || !sg.lastDay) return ''; /* m45b */
  if (!((parse(o.data, {}) || {}).h || {}).file || o.settle === 'pending') return '';
  const last = (sg.sessions || []).reduce((m, s) => String(s && s.savedAt || '') > m ? String(s.savedAt) : m, '');
  const rx = await db.prepare('SELECT at FROM rxlog WHERE plan=? ORDER BY at DESC LIMIT 1').bind(o.id).first();
  if (rx && last && String(rx.at) < last) return 'نسخه‌ی چاپ‌شده مال قبل از آخرین جلسه‌ی جراحی است؛ نسخه و دستورات بعد از جراحی را دوباره چاپ کنید.';
  return '';
}
discharge = (orig => async function (db, req) {
  const o = await getRow(db, req.id); if (o) { const e = await fx7bRxErr(db, o); if (e) return { ok: false, error: e }; }
  return orig.apply(this, arguments);
})(discharge);
/* A5 / W1: the payment gate asks only for a step that can happen, and its note / «collect» task are written only after the step succeeded */
function fx7bRefBad(o) { const q = o.queue || ''; return q === 'lost' || q === 'surgery' || (o.status !== 'confirmed' && o.status !== 'modified') || !o.sign || !['', 'done', 'surgdone', 'surgpart'].includes(q); }
async function fx7bDisBad(db, o) {
  const sg = parse(o.surg, null), q = o.queue || '';
  if (!sg || !(sg.sessions || []).length || !(q === 'surgdone' || q === 'surgpart') || !sg.lastDay || sg.dis) return true; /* m45b */
  if (!((parse(o.data, {}) || {}).h || {}).file || o.settle === 'pending') return true;
  const rx = await db.prepare('SELECT at FROM rxlog WHERE plan=? ORDER BY at DESC LIMIT 1').bind(o.id).first();
  if (!rx || tehranDay(Date.parse(rx.at)) < sg.lastDay) return true;
  return !!(await fx7bRxErr(db, o));
}
fx3Step = (orig => async function (db, req) {
  const n = await orig.apply(this, arguments); if (!n) return n;
  try { if (n.step === 'surg' || n.step === 'dis') { const o = n.o || await getRow(db, n.id); if (!o) return null; if (n.step === 'surg' ? fx7bRefBad(o) : await fx7bDisBad(db, o)) return null; } } catch (e) { console.error('fix7b step', e && e.message); }
  return n;
})(fx3Step);
fx4Gate = (orig => async function (db, req, role) { req._fx7defer = 1; try { return await orig.apply(this, arguments); } finally { req._fx7defer = 0; } })(fx4Gate);
fx4AckLog = (orig => async function (db, o, step, short, why, req, role) {
  if (req && req._fx7defer) { (req._fx7acks = req._fx7acks || []).push([o, step, short, why, role]); return; }
  return orig.apply(this, arguments);
})(fx4AckLog);
handle = (orig => async function (req, env) {
  const out = await orig.apply(this, arguments);
  if (req && Array.isArray(req._fx7acks) && req._fx7acks.length) { const A = req._fx7acks; req._fx7acks = [];
    if (out && typeof out === 'object' && out.ok !== false) for (const a of A) { try { await fx4AckLog(env.DB, a[0], a[1], a[2], a[3], req, a[4]); } catch (e) { console.error('fix7b ack', e && e.message); } } }
  return out;
})(handle);
/* W4 (follow-up): «undo» of a closed follow-up does not create a second open one of the same kind */
taskDone = (orig => async function (db, req) {
  if (req && req.undo) { const t = await db.prepare('SELECT plan, kind, due FROM tasks WHERE id=?').bind(String(req.id || '')).first();
    if (t && t.plan && ['numb', 'week', 'suture', 'uncover', 'impr'].includes(t.kind)) { const sameDay = t.kind === 'numb' || t.kind === 'week';
      const ex = await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?' + (sameDay ? ' AND due=?' : '')).bind(...[t.plan, t.kind, String(req.id || '')].concat(sameDay ? [t.due] : [])).first();
      if (ex) return { ok: false, error: 'برای این بیمار همین کار یک مورد باز دیگر دارد؛ برگرداندن لازم نیست.' }; } }
  return orig.apply(this, arguments);
})(taskDone);
/* an appointment set back to «تعیین‌شده» reopens its follow-up task; another open task of the same kind is merged, not doubled */
apptSet = (orig => async function (db, req) {
  const r = await orig.apply(this, arguments);
  try { if (r && r.ok !== false && req && req.st === 'set' && req.aid) { const a = await db.prepare('SELECT plan, task FROM appts WHERE id=?').bind(String(req.aid)).first();
    const t = a && a.task ? await db.prepare('SELECT id, plan, kind, done FROM tasks WHERE id=?').bind(a.task).first() : null;
    if (t && !Number(t.done) && ['suture', 'uncover', 'impr'].includes(t.kind)) {
      const others = (await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?').bind(t.plan, t.kind, t.id).all()).results, now = nowIso(), ops = [];
      for (const x of others) { const booked = await db.prepare("SELECT id FROM appts WHERE task=? AND st='set' AND COALESCE(time,'')<>''").bind(x.id).first();
        if (booked) { ops.push(db.prepare("UPDATE tasks SET done=1, doneAt=?, note='نوبت دیگری برای همین کار تعیین شده' WHERE id=?").bind(now, t.id)); break; }
        ops.push(db.prepare("UPDATE tasks SET done=1, doneAt=?, note='ادغام با نوبت برگردانده‌شده' WHERE id=?").bind(now, x.id), db.prepare("UPDATE appts SET st='cancel' WHERE task=? AND st='set'").bind(x.id)); }
      if (ops.length) { ops.push(bump(db)); await db.batch(ops); } } } } catch (e) { console.error('fix7b apptSet', e && e.message); }
  return r;
})(apptSet);
/* R10: automatic appointments without an hour whose day passed are listed with the unresolved past visits */
queue0 = (orig => async function (db, v, sv, role, td) {
  const r = await orig.apply(this, arguments);
  if (role === 'staff' && r && Array.isArray(r.past)) { try { const add = (await db.prepare("SELECT * FROM appts WHERE st='set' AND day<? AND day>=? AND COALESCE(time,'')='' ORDER BY day LIMIT 300").bind(td, addDays(-30)).all()).results; const have = new Set(r.past.map(a => a.id)); r.past = r.past.concat(add.filter(a => !have.has(a.id))); } catch (e) { console.error('fix7b past', e && e.message); } }
  return r;
})(queue0);
/* B2: an uncovering of earlier implants does not close the suture visit of a later session that is not due yet */
fx5Tidy = (orig => async function (db, planId) {
  const pid = String(planId || ''), td = tehranDay();
  const keep = pid ? (await db.prepare("SELECT id, created FROM tasks WHERE plan=? AND done=0 AND kind='suture' AND due>?").bind(pid, td).all()).results : [];
  const r = await orig.apply(this, arguments);
  for (const t of keep) {
    const cur = await db.prepare('SELECT done, note FROM tasks WHERE id=?').bind(t.id).first(); if (!cur || !Number(cur.done) || cur.note !== 'انجام شد (مرحله‌ی بعد ثبت شد)') continue;
    if (await db.prepare("SELECT id FROM appts WHERE plan=? AND kind='suture' AND st='done' AND day>=?").bind(pid, tehranDay(t.created) || '0000-00-00').first()) continue;
    await db.batch([db.prepare("UPDATE tasks SET done=0, doneAt='', note='' WHERE id=?").bind(t.id), db.prepare("UPDATE appts SET st='set' WHERE task=? AND st='cancel'").bind(t.id)]);
  }
  return r;
})(fx5Tidy);
