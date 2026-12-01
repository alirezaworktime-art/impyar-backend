/* ---- fix7a (owner, 2026-11-04): patient journey, admission → consultant outcome → surgery booking (review rv1 A1–A13, walker W3/W10; decisions R3 R4 R5 R8).
   Wrappers only (no edits of older lines): queue, apptSave, apptSet0, bookLost, bookUndo, undecided, undecidedSet, fx4UndCheck, queueReopen, toSurgery, fx3Step,
   confirm, evTitle, arc6Route (new actions fx7aLeft / fx7aBack / fx7aName + online-form claim). ---- */
const FX7A_BK = ['surg', 'tooth', 'soft'];
const FX7A_CART = ['waiting', 'reviewing', 'consult', 'consulting'];
const fx7aConf = o => !!o && (o.status === 'confirmed' || o.status === 'modified');
const fx7aPOnly = o => { try { return !!((parse(o.data, {}) || {}).h || {}).pOnly; } catch (e) { return false; } };
/* R5: a surgery booking only makes sense for a confirmed, active patient */
function fx7aNoBook(o) {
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
async function fx7aCancelSurg(db, planId, from) { /* every still-open surgery appointment (past ones too: A4/A11) */
  const r = await db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND kind IN ('surg','tooth','soft')${from ? ' AND day<?' : ''}`).bind(...(from ? [planId, from] : [planId])).all();
  const ids = r.results.map(x => x.id);
  if (ids.length) await db.batch(ids.map(id => db.prepare(`UPDATE appts SET st='cancel' WHERE id=? AND st='set'`).bind(id)));
  return ids;
}
async function fx7aEvent(db, plan, role, title, detail) {
  await db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), plan, nowIso(), 'خودکار', role || '', 'fx7a', 'plan', tcut(title, 200), tcut(detail || '', 500)).run();
}
/* R3 / A1: «جراحی امروز» (consultant, no time) that did not happen → the next day an automatic booking task «جراحی امروز انجام نشد» */
async function fx7aTick(db) {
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
    if (ok) await fx7aEvent(db, o.id, '', 'جراحی امروز انجام نشد', 'روز ' + a.day + ' «جراحی امروز» داشت ولی به جراح ارجاع نشد؛ کار نوبت‌دهی جراحی برای پذیرش ساخته شد.');
  }
}
{ const _q7 = queue; queue = async function (db, ver, role) {
  try { await fx7aTick(db); } catch (e) { console.error('fx7a tick', e && e.message); }
  const r = await _q7.apply(this, arguments);
  try { /* R8: the consultant's note when the plan came back to the plan doctor */
    if (r && Array.isArray(r.items) && ['doctor', 'staff', 'manager'].includes(role)) { const ids = r.items.filter(x => x.queue === 'waiting' || x.queue === 'reviewing').map(x => x.id);
      if (ids.length) { const b = await db.prepare(`SELECT id, json_extract(data,'$.fx7back.note') n, json_extract(data,'$.fx7back.by') w FROM plans WHERE id IN (${ids.map(() => '?').join(',')}) AND json_valid(data) AND json_extract(data,'$.fx7back.at')=queuedAt`).bind(...ids).all();
        const m = {}; b.results.forEach(x => m[x.id] = (x.n || '') + (x.w ? ' (' + x.w + ')' : '')); r.items.forEach(x => { if (m[x.id]) x.back = m[x.id]; else delete x.back; }); } }
  } catch (e) { console.error('fx7a back', e && e.message); }
  return r; }; }
/* apptSave: nameless (name required, way to add it), A3 (two receptionists on one booking task), R5 (warning before a surgery booking that makes no sense) */
{ const _as7 = apptSave; apptSave = async function (db, req) {
  const a = (req && req.appt && typeof req.appt === 'object') ? req.appt : {};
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
    let why = fx7aNoBook(o); if (why === 'surgery' && o.queue === 'surgdone') why = '';
    if (why && why !== 'gone') return { ok: false, needForce: 1, error: 'FORCE|' + FX7A_WHY[why] + ' با وجود این نوبت جراحی ثبت شود؟' };
  }
  return _as7.apply(this, arguments); }; }
/* apptSet0: R5 / A4 / A5 / W3b / W3c — noshow, cancel or «set again» of an appointment never creates or reopens a booking task for a patient who does not need one */
{ const _st7 = apptSet0; apptSet0 = async function (db, req) {
  const id = String((req && req.aid) || '');
  const a = !req || req.sms || !id ? null : await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(id).first();
  const before = a && a.plan ? new Set((await db.prepare(`SELECT id FROM tasks WHERE plan=? AND done=0 AND kind IN ('book','reno')`).bind(a.plan).all()).results.map(x => x.id)) : null;
  const out = await _st7.apply(this, arguments);
  if (out && out.ok !== false && a && a.plan) {
    try { const o = await getRow(db, a.plan); let why = fx7aNoBook(o); if (why === 'ponly') why = ''; /* prosthesis-only: reno for its prosthesis visits stays */
      if (why) { const kinds = why === 'lost' ? ['book', 'reno'] : ['book'];
        const nw = (await db.prepare(`SELECT id, kind FROM tasks WHERE plan=? AND done=0 AND kind IN (${kinds.map(() => '?').join(',')})`).bind(a.plan, ...kinds).all()).results.filter(x => !before.has(x.id) || ['lost', 'undecided'].includes(why) && x.kind === 'book');
        if (nw.length) await db.batch([...nw.map(x => db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=? AND done=0`).bind(nowIso(), 'نوبت‌دهی لازم نیست: ' + (FX7A_WHY[why] || ''), x.id)), bump(db)]); }
    } catch (e) { console.error('fx7a apptSet', e && e.message); }
  }
  return out; }; }
/* bookLost: A4/A11 past surgery appointments too; A7b prosthesis-only patient: impression task and prosthesis row closed (bookUndo brings them back) */
{ const _bl7 = bookLost; bookLost = async function (db, req) {
  const out = await _bl7.apply(this, arguments);
  if (!out || out.ok === false) return out;
  try { const o = await getRow(db, req.id); if (!o || o.queue !== 'lost') return out;
    const lost = parse(o.lost, {}) || {}; const past = await fx7aCancelSurg(db, o.id, tehranDay());
    if (past.length) lost.ca = (Array.isArray(lost.ca) ? lost.ca : []).concat(past).slice(0, 20);
    const tk = (await db.prepare(`SELECT id FROM tasks WHERE plan=? AND done=0 AND kind IN ('impr','reno','labready','uncover')`).bind(o.id).all()).results.map(x => x.id);
    const ops = tk.map(x => db.prepare(`UPDATE tasks SET done=1, doneAt=?, note='انصراف؛ نوبت نگرفت' WHERE id=?`).bind(nowIso(), x));
    if (tk.length) lost.f7t = tk.slice(0, 40);
    const pr = parse(o.pros, null);
    if (pr && fx7aPOnly(o) && !['done', 'pause'].includes(pr.stage)) { lost.f7p = o.pros; const now = nowIso(); pr.prev = pr.stage; pr.pause = { at: now, by: tcut(req.by, 60), stop: now, stopBy: tcut(req.by, 60), note: 'انصراف بیمار «فقط پروتز»' }; pr.stage = 'pause'; pr.at = now; (pr.log = pr.log || []).push({ k: 'pause', at: now, by: tcut(req.by, 60) || 'منشی', note: 'بیمار «فقط پروتز» انصراف داد؛ درمان پروتز ادامه نمی‌یابد' }); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); }
    ops.push(db.prepare('UPDATE plans SET lost=? WHERE id=?').bind(JSON.stringify(lost), o.id), bump(db));
    await db.batch(ops);
  } catch (e) { console.error('fx7a bookLost', e && e.message); }
  return out; }; }
{ const _bu7 = bookUndo; bookUndo = async function (db, req) {
  const o0 = await getRow(db, req.id), l0 = o0 ? (parse(o0.lost, {}) || {}) : {};
  const out = await _bu7.apply(this, arguments);
  if (out && out.ok !== false && o0) { try { const ops = [];
      (Array.isArray(l0.f7t) ? l0.f7t : []).slice(0, 40).forEach(x => ops.push(db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE id=? AND plan=? AND note='انصراف؛ نوبت نگرفت'`).bind(String(x), o0.id)));
      if (l0.f7p) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(String(l0.f7p), o0.id));
      const o1 = await getRow(db, o0.id), l1 = o1 ? (parse(o1.lost, {}) || {}) : {}; delete l1.f7t; delete l1.f7p;
      ops.push(db.prepare('UPDATE plans SET lost=? WHERE id=?').bind(Object.keys(l1).length ? JSON.stringify(l1) : null, o0.id), bump(db)); await db.batch(ops);
    } catch (e) { console.error('fx7a bookUndo', e && e.message); } }
  return out; }; }
/* A9: «فکر می‌کند» only for a plan the patient has not signed (or a changed plan waiting for a new signature) */
{ const _uc7 = fx4UndCheck; fx4UndCheck = async function (db, req) {
  const r = await _uc7.apply(this, arguments); if (r) return r;
  const id = req && req.record && req.record.id; if (!id) return null; const o = await getRow(db, String(id)); if (!o) return null;
  if (o.status === 'confirmed' || (o.status === 'modified' && !(parse(o.data, {}) || {}).fx4chg)) return { ok: false, error: 'طرح این بیمار تأیید و امضا شده است؛ «بیمار مردد است» برای او ممکن نیست. اگر منصرف شده، از صف نوبت‌دهی «انصراف داد» را بزنید.' };
  return null; }; }
/* undecided (consultant) and «بیمار رفت»: no surgery booking stays open (W10) */
async function fx7aUndTidy(db, id, lost) {
  const ca = await fx7aCancelSurg(db, id, '');
  await db.batch([closeTasks(db, id, lost ? ['book', 'reno', 'impr', 'labready', 'uncover'] : ['book'], lost ? 'انصراف قطعی' : 'بیمار مردد شد'), bump(db)]);
  return ca;
}
{ const _ud7 = undecided; undecided = async function (db, req) {
  const out = await _ud7.apply(this, arguments);
  if (out && out.ok !== false && out.id) { try { await fx7aUndTidy(db, out.id); } catch (e) { console.error('fx7a undecided', e && e.message); } }
  return out; }; }
{ const _us7 = undecidedSet; undecidedSet = async function (db, req) {
  if (req && req.to === 'back') { const o = await getRow(db, req.id); const l = o ? (parse(o.lost, {}) || {}) : {};
    if (o && o.queue === 'undecided' && l.left && !fx7aConf(o)) { /* R4: left before the plan was finished → back to the plan doctor (or the consultant if the plan was already made) */
      const to = ['waiting', 'reviewing'].includes(l.left) ? 'waiting' : 'consult', now = nowIso();
      delete l.left; l.back = now;
      await db.batch([db.prepare(`UPDATE plans SET queue=?, ${to === 'waiting' ? 'queuedAt' : 'consultAt'}=?, lost=? WHERE id=? AND queue='undecided'`).bind(to, now, JSON.stringify(l), o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'بیمار برگشت'), bump(db)]);
      return { ok: true, to }; } }
  const out = await _us7.apply(this, arguments);
  if (out && out.ok !== false && req && req.to === 'lost') { try { await fx7aUndTidy(db, req.id, 1); } catch (e) { console.error('fx7a undecidedSet', e && e.message); } }
  return out; }; }
/* A11: reopening for the plan doctor also closes past still-open surgery appointments */
{ const _qr7 = queueReopen; queueReopen = async function (db, id) {
  const out = await _qr7.apply(this, arguments);
  if (out && out.ok !== false && out.id) { try { const ca = await fx7aCancelSurg(db, out.id, tehranDay()); if (ca.length) await bump(db).run(); } catch (e) { console.error('fx7a reopen', e && e.message); } }
  return out; }; }
/* A7a: a prosthesis-only patient is never referred to surgery */
{ const _ts7 = toSurgery; toSurgery = async function (db, id) {
  const o = await getRow(db, id);
  if (o && fx7aPOnly(o) && o.queue !== 'surgery') return { ok: false, error: 'این بیمار «فقط پروتز» است (ایمپلنت جای دیگر کاشته شده)؛ ارجاع به جراحی ندارد. برای کار پروتز از «ارجاع به پزشک…» قالب‌گیری یا مرحله‌ی پروتز را بزنید.' };
  return _ts7.apply(this, arguments); }; }
/* A12: the payment question is not asked when the referral itself is impossible (lost, prosthesis-only, not confirmed, still in a cartable) */
{ const _fs7 = fx3Step; fx3Step = async function (db, req) {
  const n = await _fs7.apply(this, arguments);
  if (n && n.step === 'surg') { const o = n.o || await getRow(db, n.id);
    if (!o || o.queue === 'lost' || fx7aPOnly(o) || !fx7aConf(o) || FX7A_CART.includes(o.queue || '') || o.queue === 'undecided') return null; }
  return n; }; }
/* A13: confirming the same plan twice (two tabs, double tap) is not an «edit» */
{ const _cf7 = confirm; confirm = async function (db, req) {
  const rec = req && req.record, o0 = rec && rec.id ? await getRow(db, String(rec.id)) : null;
  const d0 = o0 ? (parse(o0.data, {}) || {}) : null, was = fx7aConf(o0);
  const out = await _cf7.apply(this, arguments);
  if (out && out.ok && was && rec && rec.data) { try {
      const J = v => JSON.stringify(v === undefined ? null : v), same = ['s', 'sx', 's2', 'brand', 'pay'].every(k => J(d0[k]) === J(rec.data[k])) && (Number(o0.total) || 0) === (Number(rec.total) || 0);
      if (same) await db.prepare(`UPDATE plans SET edits=?, data=json_set(data,'$.edits',?) WHERE id=? AND json_valid(data)`).bind(Number(o0.edits) || 0, Number(o0.edits) || 0, o0.id).run();
    } catch (e) { console.error('fx7a confirm', e && e.message); } }
  return out; }; }
/* history titles */
Object.assign(EV_CAT, { fx7aLeft: 'plan', fx7aBack: 'plan', fx7aName: 'plan' });
{ const _et7 = evTitle; evTitle = async function (db, req, out) {
  const a = req && req.action;
  if (a === 'queueOpen' && (req._role === 'consultant')) return ['مشاور پرونده را باز کرد', ''];
  if (a === 'fx7aLeft') return ['بیمار رفت؛ به پیگیری مردد رفت', [out && out.from ? 'از ' + (out.from === 'waiting' || out.from === 'reviewing' ? 'کارتابل پزشک طرح درمان' : 'کارتابل مشاور') : '', tcut(req.note, 300)].filter(Boolean).join(' · ')];
  if (a === 'fx7aBack') return ['مشاور طرح را به پزشک طرح درمان برگرداند', tcut(req.note, 400)];
  if (a === 'fx7aName') return ['نام بیمار ثبت شد', tcut(req.name, 200)];
  return _et7.apply(this, arguments); }; }
/* R4: reception «بیمار رفت» — a patient in the plan doctor's or the consultant's cartable becomes undecided with a phone follow-up tomorrow */
async function fx7aLeft(db, req, role) {
  if (role !== 'staff' && role !== 'consultant') return { ok: false, error: 'این کار با ورود منشی است.' };
  const o = await getRow(db, tcut(req.id, 60)); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const q = o.queue || '';
  if (!FX7A_CART.includes(q)) return { ok: false, error: 'این بیمار دیگر در کارتابل پزشک یا مشاور نیست؛ صفحه را تازه کنید.' };
  const now = nowIso(), note = tcut(req.note, 500), by = tcut(req.by, 60);
  const lost = Object.assign(parse(o.lost, {}) || {}, { r: 'بیمار رفت', note, at: now, by, left: q });
  const r = await db.prepare(`UPDATE plans SET queue='undecided', lost=? WHERE id=? AND queue=?`).bind(JSON.stringify(lost), o.id, q).run();
  if (!r.meta.changes) return { ok: false, error: 'وضعیت این بیمار همین حالا عوض شد؛ صفحه را تازه کنید.' };
  await db.batch([closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'جایگزین شد'), taskIns(db, o, 'fol1', addDays(1), 'بیمار رفت'), taskIns(db, o, 'fol4', addDays(28), 'بیمار رفت'), bump(db)]);
  await fx7aUndTidy(db, o.id);
  return { ok: true, id: o.id, from: q };
}
/* R8: consultant «برگشت به پزشک طرح درمان» with a required note */
async function fx7aBack(db, req, role) {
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
async function fx7aName(db, req, role) {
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
async function fx7aIntakeClaim(db, req) {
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
Object.assign(STAFF_ACTIONS, { fx7aLeft: 1, fx7aName: 1 });
{ const _ar7 = arc6Route; arc6Route = async function (db, req, role) {
  const a = req && req.action;
  if (a === 'fx7aLeft') return fx7aLeft(db, req, role);
  if (a === 'fx7aBack') return fx7aBack(db, req, role);
  if (a === 'fx7aName') return fx7aName(db, req, role);
  if (a === 'sendDoc' && req.kind !== 'surg' && req.id && !tcut(req.name, 200) && role === 'staff') { const o = await getRow(db, tcut(req.id, 60)); if (o && !o.name) return { ok: false, error: 'NONAME|' + o.id + '|این بیمار نام ندارد. برای ارسال به پزشک، نام بیمار لازم است؛ نام را بنویسید تا در پرونده ثبت شود.' }; }
  if (a === 'queueAdd' && req.intake && (role === 'staff' || role === 'consultant')) { const g = await fx7aIntakeClaim(db, req); if (g) return g; }
  return _ar7.apply(this, arguments); }; }
