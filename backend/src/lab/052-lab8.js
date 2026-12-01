/* ---- lab8 (owner, 2026-11-04): lab cartable — centers with their doctors (طرف حساب = center), boxes shared by works, supervision log «نظارت»,
   upload fixes, mandatory «ایمپلنت» / «روکش ایمپلنت» on the work-order sheet, one workbench row per order, 70×40 label, searchable pickers,
   process delete, department change after acceptance. Docs: implant/lab8 (report of the lab8 build). ---- */
let L8_OK = false;
const L8_SHARED = 'رمز مشترک لاب';
async function l8Init(db) {
  if (L8_OK) return; await l5Init(db); await l2Init(db); await l6Init(db);
  for (const c of ['parent TEXT', 'hid INTEGER']) { try { await db.prepare('ALTER TABLE lab_acct ADD COLUMN ' + c).run(); } catch (e) { } }
  await db.batch([db.prepare('CREATE TABLE IF NOT EXISTS lab_ev (id TEXT PRIMARY KEY, at TEXT, day TEXT, lab TEXT, no INTEGER, pname TEXT, acct TEXT, acctName TEXT, doc TEXT, uid TEXT, uname TEXT, role TEXT, act TEXT, step TEXT, dept TEXT, detail TEXT)'),
    db.prepare('CREATE INDEX IF NOT EXISTS lab_ev_at ON lab_ev (at)'), db.prepare('CREATE INDEX IF NOT EXISTS lab_ev_lab ON lab_ev (lab)')]);
  L8_OK = true;
}
/* who did it: personal lab account name, «رمز مشترک لاب» for the shared lab password, the person / role for clinic logins */
async function l8Who(db, req) {
  const role = req._role || '';
  if (role === 'lab') { const me = await l2Me(db, req); return { id: me.shared ? 'shared' : (me.id || ''), name: me.shared ? L8_SHARED : (me.name || L8_SHARED), role }; }
  const u = req._user; return { id: (u && u.id) || '', name: (u && u.name) || tcut(req.by, 60) || ROLE_LBL_S[role] || role, role };
}
async function l8Ev(db, req, lid, act, o) {
  o = o || {};
  try {
    await l8Init(db);
    const l = lid ? await db.prepare('SELECT id, no, name, data FROM labs WHERE id=?').bind(String(lid)).first() : null, d = l ? parse(l.data, {}) || {} : {}, w = o.who || await l8Who(db, req);
    await db.prepare('INSERT INTO lab_ev (id,at,day,lab,no,pname,acct,acctName,doc,uid,uname,role,act,step,dept,detail) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uuid(), nowIso(), tehranDay(), l ? l.id : tcut(lid, 60), l ? l.no : null, l ? (l.name || '') : '', d.acct || '', d.acctName || '', d.doc || '', tcut(w.id, 60), tcut(w.name, 60), w.role || '', act, tcut(o.step, 80), tcut(o.dept, 80), tcut(o.detail, 500)).run();
  } catch (e) { console.error('lab8 ev', e && e.message); }
}
/* ---- work-order sheet: «ایمپلنت» (one option) and «روکش ایمپلنت» Type + material are required and stored as fields ---- */
const L8_IMP = ['بیس و وکس', 'رزین پترن', 'رزین پیچ شونده', 'pmma', 'essix'], L8_CT = ['Implant (zirconia)', 'Implant (PFM)', 'سمان شونده', 'پیچ شونده', 'اسکروسمنت'], L8_CM = ['مونولیتیک', 'پرسلن'];
const l8Arr = (v, L) => [...new Set((Array.isArray(v) ? v : (v ? [v] : [])).map(x => String(x).trim()).filter(x => L.includes(x)))];
function l8OrdF(o) { o = o || {}; return { implant: l8Arr(o.implant, L8_IMP), ctype: l8Arr(o.ctype, L8_CT), cmat: l8Arr(o.cmat, L8_CM) }; }
function l8OrdErr(o) {
  const f = l8OrdF(o), miss = [];
  if (f.implant.length > 1) return 'در برگه‌ی دستور کار برای «ایمپلنت» فقط یک گزینه را انتخاب کنید.';
  if (!f.implant.length) miss.push('«ایمپلنت»'); if (!f.ctype.length) miss.push('«روکش ایمپلنت — Type»'); if (!f.cmat.length) miss.push('«روکش ایمپلنت — material»');
  return miss.length ? 'در برگه‌ی دستور کار ' + miss.join('، ') + ' را انتخاب کنید (الزامی است).' : '';
}
{ const _c = cleanOrder; cleanOrder = function (x) { const d = _c.apply(this, arguments), f = l8OrdF(x); if (f.implant.length) d.implant = f.implant[0]; if (f.ctype.length) d.ctype = f.ctype; if (f.cmat.length) d.cmat = f.cmat; return d; }; }
async function l8PutFields(db, lid, order) {
  const f = l8OrdF(order); if (!lid || !f.implant.length) return; const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(lid)).first(); if (!l) return;
  const d = parse(l.data, {}) || {}; d.implant = f.implant[0]; d.ctype = f.ctype; d.cmat = f.cmat; await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), String(lid)).run();
}
/* ---- names: keep the extension when a long file name is cut; more image types ---- */
const L8_EXT = /\.(stl|ply|obj|zip|rar|7z|dcm|3oxz|constructioninfo|jpg|jpeg|jfif|png|webp|heic|heif|gif|bmp|tif|tiff|pdf|mp4|mov|html|htm|txt|webm|ogg|oga|m4a|mp3|wav|aac)$/i;
L2_EXT.test = s => L8_EXT.test(String(s));
const l8FName = n => { n = String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim(); if (n.length <= 120) return n; const m = n.match(/(\.[A-Za-z0-9]{1,16})$/), ext = m ? m[1] : ''; return n.slice(0, 119 - ext.length).trim() + '…' + ext; };
/* ---- the clinic side: labNew / prosSess with an order ---- */
{ const _n = labNew; labNew = async function (db, req) {
  if (req && req.order && typeof req.order === 'object') { const e = l8OrdErr(req.order); if (e) return { ok: false, error: e }; }
  const r = await _n.apply(this, arguments);
  if (r && r.ok && !r.dup) await l8Ev(db, req, r.id, 'reg', { detail: 'ثبت سفارش از کلینیک' + (req.order && req.order.for ? ' · ' + ({ tryin: 'رزین پیچ‌شونده', rabt: 'رزین اباتمنت', deliv: 'کار نهایی', abut: 'اباتمنت' }[req.order.for] || '') : '') });
  return r; }; }
{ const _p = prosSess; prosSess = async function (db, req) {
  if (req && req.order && typeof req.order === 'object') { const e = l8OrdErr(req.order); if (e) return { ok: false, error: e }; }
  const r = await _p.apply(this, arguments);
  if (r && r.ok && r.lid && req.order && typeof req.order === 'object') { try { await l8PutFields(db, r.lid, req.order); } catch (e) { } }
  return r; }; }
/* ---- the lab's own new order: mandatory fields, box, requester from the center ---- */
async function l8BoxOk(db, box) {
  const b = String(l5Num(box) || ''); if (!b) return '';
  const n = (await db.prepare('SELECT COUNT(*) n FROM lab_box').first()).n; if (!n) return b;
  const r = await db.prepare('SELECT no FROM lab_box WHERE no=? AND active=1').bind(b).first(); if (!r) throw new Error('جعبه‌ی ' + b + ' در فهرست جعبه‌ها نیست؛ در «تعاریف › جعبه‌ها» اضافه کنید.'); return b;
}
async function l8Kids(db, id) { return (await db.prepare('SELECT id, name FROM lab_acct WHERE parent=? AND active=1 AND COALESCE(hid,0)=0 ORDER BY name').bind(String(id)).all()).results; }
async function l8FillDoc(db, lid) {
  const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(lid)).first(); if (!l) return; const d = parse(l.data, {}) || {}; if (!d.acct) return;
  const a = await db.prepare('SELECT id, name FROM lab_acct WHERE id=?').bind(d.acct).first(); if (!a) return; const K = await l8Kids(db, a.id); let ch = false;
  if (!String(d.doc || '').trim() && !K.length) { d.doc = a.name; ch = true; }
  const k = K.find(x => x.name === String(d.doc || '').trim()); if (k && d.docId !== k.id) { d.docId = k.id; ch = true; } else if (!k && d.docId) { delete d.docId; ch = true; }
  if (ch) await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), String(lid)).run();
}
{ const _n = lab4New; lab4New = async function (db, req) {
  await l8Init(db);
  const e = l8OrdErr(req && req.order); if (e) return { ok: false, error: e };
  let box = ''; try { box = await l8BoxOk(db, req.box !== undefined ? req.box : (req.order || {}).box); } catch (x) { return { ok: false, error: x.message }; }
  if (req.acct) { const a = await db.prepare('SELECT id, parent, active FROM lab_acct WHERE id=?').bind(String(req.acct)).first(); if (!a) return { ok: false, error: 'طرف حساب پیدا نشد.' }; if (a.parent) return { ok: false, error: 'این نام پزشکِ زیر یک مرکز است؛ مرکز را به‌عنوان طرف حساب انتخاب کنید و پزشک را در «نام پزشک» بنویسید.' }; }
  const r = await _n.apply(this, arguments);
  if (r && r.ok && !r.dup) {
    if (box) { const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(r.id).first(); const d = parse(l && l.data, {}) || {}; d.box = box; await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), r.id).run(); }
    await l8FillDoc(db, r.id);
    await l8Ev(db, req, r.id, 'reg', { detail: 'ثبت در لابراتوار' + (box ? ' · جعبه ' + box : '') });
  }
  return r; }; }
/* ---- billing goes to the center when the doctor name matches a doctor under a center ---- */
{ const _a = l5AcctOf; l5AcctOf = async function (db, l, d, S, A) {
  const id = await _a.apply(this, arguments); if (d && d.acct && (A || []).some(a => a.id === d.acct)) return id;
  const a = (A || []).find(x => x.id === id); if (a && a.parent) { const p = A.find(x => x.id === a.parent && x.active); if (p) return p.id; } return id; }; }
/* ---- lab steps, start, status, files: the person and the step go to «نظارت» ---- */
{ const _s = labStep; labStep = async function (db, req) {
  const s0 = await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid || '')).first(), op = String(req.op || '');
  const r = await _s.apply(this, arguments);
  if (r && r.ok && s0) { const s1 = (await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(s0.id).first()) || s0, o = { step: s0.dname, dept: String(s0.dept) };
    if (op === 'accept') { await l8Ev(db, req, s0.lab, 'accept', o); if (s1.st === 'done') await l8Ev(db, req, s0.lab, 'done', o); }
    else if (op === 'quick' || op === 'done') await l8Ev(db, req, s0.lab, 'done', Object.assign({ detail: tcut(req.text, 200) }, o));
    else if (op === 'assign') await l8Ev(db, req, s0.lab, 'assign', Object.assign({ detail: s1.asg_name ? 'ارجاع به ' + s1.asg_name : 'برداشتن ارجاع' }, o));
    else if (op === 'reopen') await l8Ev(db, req, s0.lab, 'reopen', Object.assign({ detail: tcut(req.text, 300) }, o));
    else if (op === 'skip') await l8Ev(db, req, s0.lab, 'skip', Object.assign({ detail: tcut(req.text, 300) }, o));
    else if (op === 'note') await l8Ev(db, req, s0.lab, 'note', Object.assign({ detail: tcut(req.text, 300) }, o));
    if (r.all) await l8Ev(db, req, s0.lab, 'alldone', { detail: 'همه‌ی مراحل انجام شد؛ آماده‌ی ارسال' }); }
  return r; }; }
{ const _s = labStart; labStart = async function (db, req) {
  const l0 = await db.prepare('SELECT st, data FROM labs WHERE id=?').bind(String(req.lid || '')).first(), b0 = l0 ? String((parse(l0.data, {}) || {}).box || '') : '';
  if (req.box !== undefined && String(req.box).trim()) { try { req = Object.assign({}, req, { box: await l8BoxOk(db, req.box) }); } catch (x) { return { ok: false, error: x.message }; } }
  const r = await _s.call(this, db, req);
  if (r && r.ok) { const l1 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(), d = parse(l1 && l1.data, {}) || {}, from = req.from !== undefined && req.from !== '' && req.from !== null && Number(req.from) >= 0;
    await l8Ev(db, req, req.lid, 'start', { detail: (from ? 'شروع اصلاح از مرحله‌ی ' + (Number(req.from) + 1) : 'دریافت و شروع کار') + (d.wt ? ' · ' + d.wt : '') + (d.procName ? ' · پروسه ' + d.procName : '') });
    if (String(d.box || '') !== b0) await l8Ev(db, req, req.lid, 'box', { detail: 'جعبه: ' + (b0 || '—') + ' ← ' + (d.box || '—') }); }
  return r; }; }
{ const _s = labSet; labSet = async function (db, req, role) {
  const l0 = await db.prepare('SELECT st FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  const r = await _s.apply(this, arguments);
  if (r && r.ok && l0 && req.st && req.st !== l0.st) { const A = { ready: 'send', redo: 'clientRedo', done: 'deliv', cancel: 'cancel', new: 'reopenClin' }[req.st]; if (A) await l8Ev(db, req, req.lid, A, { detail: tcut(req.note, 300) }); }
  return r; }; }
{ const _f = labFile; labFile = async function (db, req, role) {
  const op = String(req.op || '');
  if (op === 'begin') req = Object.assign({}, req, { name: l8FName(req.name) });
  const f0 = op === 'del' || op === 'chunk' ? await db.prepare('SELECT * FROM lab_file WHERE id=?').bind(String(req.fid || '')).first() : null;
  const r = await _f.call(this, db, req, role);
  if (r && r.ok) {
    if (op === 'chunk' && r.done && f0 && !f0.done) await l8Ev(db, req, f0.lab, 'fileUp', { detail: f0.name + ' (' + Math.round((f0.size || 0) / 1024) + ' KB)' });
    if (op === 'del' && f0) await l8Ev(db, req, f0.lab, 'fileDel', { detail: f0.name });
  }
  return r; }; }
/* ---- department change of an accepted / waiting step ---- */
async function l8DeptChange(db, req, me, sup) {
  if (!sup && !me.recep) return { ok: false, error: 'تغییر دپارتمان با حساب سرپرست یا پذیرش لابراتوار است.' };
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  if (l.st !== 'making') return { ok: false, error: 'فقط برای کار در حال ساخت.' };
  const steps = await l2Steps(db, l.id), s = steps.find(x => x.id === String(req.sid || '')); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
  if (!(s.st === 'acc' || l2Avail(steps, s, l.st))) return { ok: false, error: 'فقط مرحله‌ای که پذیرش شده یا در نوبت است.' };
  const D = await l2Defs(db), dp = D.depts.find(x => x.id === Number(req.dept) && x.active); if (!dp) return { ok: false, error: 'دپارتمان تازه را انتخاب کنید.' };
  const mode = req.mode === 'insert' ? 'insert' : 'replace', part = s.part || '', now = nowIso(), ops = [], who = me.shared ? L8_SHARED : (me.name || L8_SHARED);
  const clear = id => db.prepare(`UPDATE lab_step SET st='pend', acc_by=NULL, acc_name=NULL, acc_at=NULL, asg=NULL, asg_name=NULL, dc=NULL WHERE id=?`).bind(id);
  let detail = '', skipped = [];
  if (mode === 'replace') {
    const cont = req.cont === undefined || req.cont === '' || req.cont === null ? null : Number(req.cont);
    if (cont !== null && !steps.some(x => x.idx === cont && (x.part || '') === part && x.idx > s.idx)) return { ok: false, error: 'مرحله‌ی ادامه درست نیست.' };
    if (dp.id === Number(s.dept) && cont === null) return { ok: false, error: 'همین دپارتمان است؛ دپارتمان دیگری انتخاب کنید.' };
    ops.push(db.prepare(`UPDATE lab_step SET dept=?, dname=?, st='pend', acc_by=NULL, acc_name=NULL, acc_at=NULL, asg=NULL, asg_name=NULL, dc=NULL WHERE id=?`).bind(dp.id, dp.name, s.id));
    if (cont !== null) { skipped = steps.filter(x => (x.part || '') === part && x.idx > s.idx && x.idx < cont && x.st === 'pend');
      skipped.forEach(x => ops.push(db.prepare(`UPDATE lab_step SET st='skip', done_by=?, done_name=?, done_at=?, note=? WHERE id=?`).bind(me.id || 'shared', who, now, 'رد شد با تغییر دپارتمان', x.id))); }
    detail = `«${s.dname}» ← «${dp.name}»` + (s.st === 'acc' && s.acc_name ? ' · پذیرش ' + s.acc_name + ' برداشته شد' : '') + (skipped.length ? ' · ادامه از «' + steps.find(x => x.idx === cont).dname + '» (رد شد: ' + skipped.map(x => x.dname).join('، ') + ')' : '');
  } else {
    ops.push(db.prepare('UPDATE lab_step SET idx=idx+1 WHERE lab=? AND idx>=?').bind(l.id, s.idx), clear(s.id),
      db.prepare('INSERT INTO lab_step (id,lab,idx,dept,dname,grp,st,part) VALUES (?,?,?,?,?,?,?,?)').bind(uuid(), l.id, s.idx, dp.id, dp.name, 0, 'pend', part || null));
    detail = `مرحله‌ی اضافه «${dp.name}» پیش از «${s.dname}»` + (s.st === 'acc' && s.acc_name ? ' · پذیرش ' + s.acc_name + ' برداشته شد' : '');
  }
  const note = tcut(req.note, 300); if (note) detail += ' — ' + note;
  await db.batch(ops); const d = parse(l.data, {}) || {}, o2 = [];
  await l2SaveCur(db, l, d, o2, { st: '', at: now, by: who, note: 'تغییر دپارتمان: ' + detail, lab: 1 }); o2.push(bump(db)); await db.batch(o2);
  return { ok: true, _l8: { act: 'dept', step: s.dname, dept: String(dp.id), detail } };
}
/* ---- process delete ---- */
async function l8ProcUse(db, id) {
  const wts = (await db.prepare('SELECT id, name FROM lab_wt WHERE proc=?').bind(id).all()).results;
  const orders = (await db.prepare(`SELECT COUNT(*) n FROM labs WHERE json_valid(data) AND (CAST(json_extract(data,'$.proc') AS INTEGER)=? OR EXISTS (SELECT 1 FROM json_each(labs.data,'$.parts') pp WHERE CAST(json_extract(pp.value,'$.proc') AS INTEGER)=?))`).bind(id, id).first()).n;
  return { wts, orders, builtin: id === L4_RS ? 1 : 0 };
}
async function l8ProcDel(db, req) {
  const id = Number(req.id) || 0, D = await l2Defs(db), p = D.procs.find(x => x.id === id); if (!p) return { ok: false, error: 'پروسه پیدا نشد.' };
  if (id === L4_RS) return { ok: false, error: '«' + p.name + '» پروسه‌ی پایه‌ی کارهای رزین است و حذف نمی‌شود؛ مراحلش را می‌توانید ویرایش کنید.' };
  const u = await l8ProcUse(db, id);
  if (!u.wts.length && !u.orders) { await db.batch([db.prepare('DELETE FROM lab_proc WHERE id=?').bind(id), l2bump(db)]); return { ok: true, hard: 1, name: p.name }; }
  if (!req.force) return { ok: false, error: 'این پروسه استفاده شده است.', use: u };
  await db.batch([db.prepare('UPDATE lab_wt SET proc=NULL WHERE proc=?').bind(id), db.prepare('UPDATE lab_proc SET active=0 WHERE id=?').bind(id), l2bump(db)]);
  return { ok: true, hard: 0, wts: u.wts.length, orders: u.orders, name: p.name };
}
/* ---- centers and their doctors ---- */
async function l8AcctUse(db, id) {
  const n = async (s, ...b) => Number(((await db.prepare(s).bind(...b).first()) || {}).n) || 0;
  const a = await db.prepare('SELECT * FROM lab_acct WHERE id=?').bind(id).first(); if (!a) return null;
  const orders = await n(`SELECT COUNT(*) n FROM labs WHERE json_valid(data) AND (json_extract(data,'$.acct')=? OR json_extract(data,'$.docId')=?${a.parent ? " OR (json_extract(data,'$.acct')=? AND json_extract(data,'$.doc')=?)" : ''})`, ...(a.parent ? [id, id, a.parent, a.name] : [id, id]));
  const inv = await n('SELECT COUNT(*) n FROM lab_inv WHERE acct=?', id), pay = await n('SELECT COUNT(*) n FROM lab_pay WHERE acct=?', id), fac = await n('SELECT COUNT(*) n FROM lab_fac WHERE acct=?', id), kids = await n('SELECT COUNT(*) n FROM lab_acct WHERE parent=?', id);
  const S = await l5Set(db), def = S.def_acct === id ? 1 : 0;
  return { id, name: a.name, parent: a.parent || '', orders, inv, pay, fac, kids, def, used: orders + inv + pay + fac + kids + def > 0 ? 1 : 0 };
}
const l8Norm = s => String(s || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[‌‏]/g, ' ').replace(/^\s*(کلینیک|درمانگاه|مرکز)\s+/, '').replace(/\s+/g, ' ').trim();
async function l8MigProp(db) {
  const A = (await db.prepare('SELECT * FROM lab_acct ORDER BY name').all()).results, C = A.filter(a => !a.parent && a.kind === 'clinic' && !a.hid);
  const docs = A.filter(a => a.kind === 'doctor' && !a.parent && String(a.clinic || '').trim()), pairs = [], unmatched = [];
  for (const d of docs) {
    let m = C.filter(c => c.name.trim() === String(d.clinic).trim()), how = 'exact';
    if (m.length > 1) m = m.filter(c => c.active); if (m.length !== 1) { m = C.filter(c => l8Norm(c.name) === l8Norm(d.clinic)); how = 'normalized'; if (m.length > 1) m = m.filter(c => c.active); }
    if (m.length === 1) pairs.push({ id: d.id, name: d.name, clinic: d.clinic, parent: m[0].id, parentName: m[0].name, how });
    else unmatched.push({ id: d.id, name: d.name, clinic: d.clinic, cands: m.map(c => ({ id: c.id, name: c.name })) });
  }
  return { ok: true, pairs, unmatched, standalone: A.filter(a => a.kind === 'doctor' && !a.parent && !String(a.clinic || '').trim()).length, linked: A.filter(a => a.parent).length };
}
async function l8MigRun(db, req) {
  const P = await l8MigProp(db), want = Array.isArray(req.pairs) ? req.pairs.map(p => ({ id: String((p || {}).id || ''), parent: String((p || {}).parent || '') })) : P.pairs.map(p => ({ id: p.id, parent: p.parent }));
  const A = (await db.prepare('SELECT id, parent, kind FROM lab_acct').all()).results, ops = [], done = [];
  for (const w of want) { const a = A.find(x => x.id === w.id), c = A.find(x => x.id === w.parent); if (!a || !c || a.id === c.id || c.parent || a.parent || A.some(x => x.parent === a.id)) continue;
    ops.push(db.prepare(`UPDATE lab_acct SET parent=?, kind='doctor' WHERE id=? AND COALESCE(parent,'')=''`).bind(c.id, a.id)); done.push(a.id); }
  if (ops.length) await db.batch(ops);
  return { ok: true, n: done.length, ids: done };
}
/* ---- boxes: works inside, free when none of them is still open (exit = «ارسال به کلینیک») ---- */
async function l8Boxes(db) {
  const B = (await db.prepare('SELECT * FROM lab_box ORDER BY sort, CAST(no AS INTEGER)').all()).results;
  const L = (await db.prepare(`SELECT id, no, name, st, data, due FROM labs WHERE st IN ('new','recv','making','redo') AND json_valid(data) AND json_extract(data,'$.del') IS NULL AND COALESCE(json_extract(data,'$.box'),'')<>''`).all()).results, W = {};
  for (const l of L) { const d = parse(l.data, {}) || {}, k = String(d.box); (W[k] = W[k] || []).push({ id: l.id, no: l.no, name: l.name || '', st: l.st, doc: d.doc || '', acct: d.acctName || '', cur: l.st === 'making' ? ((d.cur || {}).all ? 'آماده‌ی ارسال' : ((d.cur || {}).d || '')) : '', due: l.due || '' }); }
  return { boxes: B.map(b => Object.assign(b, { works: W[String(b.no)] || [], used: (W[String(b.no)] || [])[0] ? W[String(b.no)][0].no : null })), orphan: Object.keys(W).filter(k => !B.some(b => String(b.no) === k)).map(k => ({ no: k, works: W[k] })) };
}
/* ---- «نظارت» ---- */
async function l8EvList(db, req) {
  const W = ['1=1'], B = [];
  if (isDay(req.from)) { W.push('at>=?'); B.push(tehStart(req.from)); }
  if (isDay(req.to)) { W.push('at<?'); B.push(tehStart(addDays(1, req.to))); }
  if (req.user) { W.push('uname=?'); B.push(tcut(req.user, 60)); }
  const acts = (Array.isArray(req.acts) ? req.acts : (req.act ? [req.act] : [])).map(a => tcut(a, 20)).filter(Boolean).slice(0, 30);
  if (acts.length) { W.push(`act IN (${acts.map(() => '?').join(',')})`); B.push(...acts); }
  const q = tcut(String(req.q || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/^#/, ''), 60);
  if (q) { if (/^\d+$/.test(q)) { W.push('(no=? OR pname LIKE ?)'); B.push(Number(q), '%' + q + '%'); } else { W.push('(pname LIKE ? OR acctName LIKE ? OR doc LIKE ? OR detail LIKE ?)'); B.push(...Array(4).fill('%' + q + '%')); } }
  const lim = Math.min(3000, Math.max(50, Number(req.limit) || 1000));
  const items = (await db.prepare(`SELECT * FROM lab_ev WHERE ${W.join(' AND ')} ORDER BY at DESC LIMIT ?`).bind(...B, lim).all()).results;
  const people = (await db.prepare('SELECT DISTINCT uname FROM lab_ev WHERE uname<>\'\' ORDER BY uname').all()).results.map(r => r.uname);
  return { ok: true, items, people, lim };
}