/* ---- fix7b: surgery day → discharge → follow-ups → uncovering (journey review 2026-11-04) ---- */
const FX7B_SK = ['surg', 'tooth', 'soft'];
const fx7bFri = d => (isDay(d) && new Date(d + 'T12:00:00Z').getUTCDay() === 5) ? addDays(1, d) : d;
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
/* A8: the prescription must be printed after the last surgery session (not earlier the same day) */
async function fx7bRxErr(db, o) {
  const sg = parse(o.surg, null) || {}; if (sg.dis || !['surgdone', 'surgpart'].includes(o.queue || '') || !sg.lastDay) return ''; /* m45b */
  if (!((parse(o.data, {}) || {}).h || {}).file || o.settle === 'pending') return '';
  const last = (sg.sessions || []).reduce((m, s) => String(s && s.savedAt || '') > m ? String(s.savedAt) : m, '');
  const rx = await db.prepare('SELECT at FROM rxlog WHERE plan=? ORDER BY at DESC LIMIT 1').bind(o.id).first();
  if (rx && last && String(rx.at) < last) return 'نسخه‌ی چاپ‌شده مال قبل از آخرین جلسه‌ی جراحی است؛ نسخه و دستورات بعد از جراحی را دوباره چاپ کنید.';
  return '';
}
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
/* R10: automatic appointments without an hour whose day passed are listed with the unresolved past visits */
queue0 = (orig => async function (db, v, sv, role, td) {
  const r = await orig.apply(this, arguments);
  if (role === 'staff' && r && Array.isArray(r.past)) { try { const add = (await db.prepare("SELECT * FROM appts WHERE st='set' AND day<? AND day>=? AND COALESCE(time,'')='' ORDER BY day LIMIT 300").bind(td, addDays(-30)).all()).results; const have = new Set(r.past.map(a => a.id)); r.past = r.past.concat(add.filter(a => !have.has(a.id))); } catch (e) { console.error('fix7b past', e && e.message); } }
  return r;
})(queue0);
