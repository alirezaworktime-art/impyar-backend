/* ---- department change of an accepted / waiting step ---- */
async function changeLabStepDepartment(db, req, me, sup) {
  if (!sup && !me.recep) return { ok: false, error: 'تغییر دپارتمان با حساب سرپرست یا پذیرش لابراتوار است.' };
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  if (l.st !== 'making') return { ok: false, error: 'فقط برای کار در حال ساخت.' };
  const steps = await listLabSteps(db, l.id), s = steps.find(x => x.id === String(req.sid || '')); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
  if (!(s.st === 'acc' || isLabStepAvailable(steps, s, l.st))) return { ok: false, error: 'فقط مرحله‌ای که پذیرش شده یا در نوبت است.' };
  const D = await loadLabDefinitions(db), dp = D.depts.find(x => x.id === Number(req.dept) && x.active); if (!dp) return { ok: false, error: 'دپارتمان تازه را انتخاب کنید.' };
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
  await saveCurrentLabStep(db, l, d, o2, { st: '', at: now, by: who, note: 'تغییر دپارتمان: ' + detail, lab: 1 }); o2.push(bump(db)); await db.batch(o2);
  return { ok: true, _l8: { act: 'dept', step: s.dname, dept: String(dp.id), detail } };
}
/* ---- process delete ---- */
async function getLabProcessUse(db, id) {
  const wts = (await db.prepare('SELECT id, name FROM lab_wt WHERE proc=?').bind(id).all()).results;
  const orders = (await db.prepare(`SELECT COUNT(*) n FROM labs WHERE json_valid(data) AND (CAST(json_extract(data,'$.proc') AS INTEGER)=? OR EXISTS (SELECT 1 FROM json_each(labs.data,'$.parts') pp WHERE CAST(json_extract(pp.value,'$.proc') AS INTEGER)=?))`).bind(id, id).first()).n;
  return { wts, orders, builtin: id === L4_RS ? 1 : 0 };
}
async function deleteLabProcess(db, req) {
  const id = Number(req.id) || 0, D = await loadLabDefinitions(db), p = D.procs.find(x => x.id === id); if (!p) return { ok: false, error: 'پروسه پیدا نشد.' };
  if (id === L4_RS) return { ok: false, error: '«' + p.name + '» پروسه‌ی پایه‌ی کارهای رزین است و حذف نمی‌شود؛ مراحلش را می‌توانید ویرایش کنید.' };
  const u = await getLabProcessUse(db, id);
  if (!u.wts.length && !u.orders) { await db.batch([db.prepare('DELETE FROM lab_proc WHERE id=?').bind(id), bumpLabDefinitionsVersion(db)]); return { ok: true, hard: 1, name: p.name }; }
  if (!req.force) return { ok: false, error: 'این پروسه استفاده شده است.', use: u };
  await db.batch([db.prepare('UPDATE lab_wt SET proc=NULL WHERE proc=?').bind(id), db.prepare('UPDATE lab_proc SET active=0 WHERE id=?').bind(id), bumpLabDefinitionsVersion(db)]);
  return { ok: true, hard: 0, wts: u.wts.length, orders: u.orders, name: p.name };
}
/* ---- centers and their doctors ---- */
async function getLabAccountUse(db, id) {
  const n = async (s, ...b) => Number(((await db.prepare(s).bind(...b).first()) || {}).n) || 0;
  const a = await db.prepare('SELECT * FROM lab_acct WHERE id=?').bind(id).first(); if (!a) return null;
  const orders = await n(`SELECT COUNT(*) n FROM labs WHERE json_valid(data) AND (json_extract(data,'$.acct')=? OR json_extract(data,'$.docId')=?${a.parent ? " OR (json_extract(data,'$.acct')=? AND json_extract(data,'$.doc')=?)" : ''})`, ...(a.parent ? [id, id, a.parent, a.name] : [id, id]));
  const inv = await n('SELECT COUNT(*) n FROM lab_inv WHERE acct=?', id), pay = await n('SELECT COUNT(*) n FROM lab_pay WHERE acct=?', id), fac = await n('SELECT COUNT(*) n FROM lab_fac WHERE acct=?', id), kids = await n('SELECT COUNT(*) n FROM lab_acct WHERE parent=?', id);
  const S = await loadLabSettings(db), def = S.def_acct === id ? 1 : 0;
  return { id, name: a.name, parent: a.parent || '', orders, inv, pay, fac, kids, def, used: orders + inv + pay + fac + kids + def > 0 ? 1 : 0 };
}
const normalizeCenterName = s => String(s || '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[‌‏]/g, ' ').replace(/^\s*(کلینیک|درمانگاه|مرکز)\s+/, '').replace(/\s+/g, ' ').trim();
async function proposeLabCenterLinks(db) {
  const A = (await db.prepare('SELECT * FROM lab_acct ORDER BY name').all()).results, C = A.filter(a => !a.parent && a.kind === 'clinic' && !a.hid);
  const docs = A.filter(a => a.kind === 'doctor' && !a.parent && String(a.clinic || '').trim()), pairs = [], unmatched = [];
  for (const d of docs) {
    let m = C.filter(c => c.name.trim() === String(d.clinic).trim()), how = 'exact';
    if (m.length > 1) m = m.filter(c => c.active); if (m.length !== 1) { m = C.filter(c => normalizeCenterName(c.name) === normalizeCenterName(d.clinic)); how = 'normalized'; if (m.length > 1) m = m.filter(c => c.active); }
    if (m.length === 1) pairs.push({ id: d.id, name: d.name, clinic: d.clinic, parent: m[0].id, parentName: m[0].name, how });
    else unmatched.push({ id: d.id, name: d.name, clinic: d.clinic, cands: m.map(c => ({ id: c.id, name: c.name })) });
  }
  return { ok: true, pairs, unmatched, standalone: A.filter(a => a.kind === 'doctor' && !a.parent && !String(a.clinic || '').trim()).length, linked: A.filter(a => a.parent).length };
}
async function applyLabCenterLinks(db, req) {
  const P = await proposeLabCenterLinks(db), want = Array.isArray(req.pairs) ? req.pairs.map(p => ({ id: String((p || {}).id || ''), parent: String((p || {}).parent || '') })) : P.pairs.map(p => ({ id: p.id, parent: p.parent }));
  const A = (await db.prepare('SELECT id, parent, kind FROM lab_acct').all()).results, ops = [], done = [];
  for (const w of want) { const a = A.find(x => x.id === w.id), c = A.find(x => x.id === w.parent); if (!a || !c || a.id === c.id || c.parent || a.parent || A.some(x => x.parent === a.id)) continue;
    ops.push(db.prepare(`UPDATE lab_acct SET parent=?, kind='doctor' WHERE id=? AND COALESCE(parent,'')=''`).bind(c.id, a.id)); done.push(a.id); }
  if (ops.length) await db.batch(ops);
  return { ok: true, n: done.length, ids: done };
}
/* ---- boxes: works inside, free when none of them is still open (exit = «ارسال به کلینیک») ---- */
async function listLabBoxes(db) {
  const B = (await db.prepare('SELECT * FROM lab_box ORDER BY sort, CAST(no AS INTEGER)').all()).results;
  const L = (await db.prepare(`SELECT id, no, name, st, data, due FROM labs WHERE st IN ('new','recv','making','redo') AND json_valid(data) AND json_extract(data,'$.del') IS NULL AND COALESCE(json_extract(data,'$.box'),'')<>''`).all()).results, W = {};
  for (const l of L) { const d = parse(l.data, {}) || {}, k = String(d.box); (W[k] = W[k] || []).push({ id: l.id, no: l.no, name: l.name || '', st: l.st, doc: d.doc || '', acct: d.acctName || '', cur: l.st === 'making' ? ((d.cur || {}).all ? 'آماده‌ی ارسال' : ((d.cur || {}).d || '')) : '', due: l.due || '' }); }
  return { boxes: B.map(b => Object.assign(b, { works: W[String(b.no)] || [], used: (W[String(b.no)] || [])[0] ? W[String(b.no)][0].no : null })), orphan: Object.keys(W).filter(k => !B.some(b => String(b.no) === k)).map(k => ({ no: k, works: W[k] })) };
}
/* ---- «نظارت» ---- */
async function listLabEvents(db, req) {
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