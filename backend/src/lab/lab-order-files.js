async function labOrder(db, req, role) {
  /* m40: a plain lab employee opens only an order referred to him, without the customer account and money */
  const me = role === 'lab' ? await getPlainLabEmployee(db, req) : null;
  if (me && !(await isLabOrderReferredTo(db, me, req.lid))) return M40_NOT;
  const r = await labOrderCore(db, req, role);
  /* m23: paused prosthesis → flag on the open order (computed, never stored) */
  try { if (r && r.ok && r.order) m23Mark(await m23Paused(db), r.order); } catch (e) { console.error('m23 labOrder', e && e.message); }
  if (me && r && r.ok && r.order) { r.order.data = hideLabMoneyFields(r.order.data); r.order.log = m40Log(r.order.log); r.m40 = 1; }
  return r;
}
/* one order with its steps, files and returns; used only by labOrder */
async function labOrderCore(db, req, role) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const p = await getRow(db, l.plan), h = p ? (parse(p.data, {}) || {}).h || {} : {}, pr = p ? parse(p.pros, {}) || {} : {};
  const [steps, files, rets] = await Promise.all([l2Steps(db, l.id), db.prepare('SELECT id, kind, name, size, gz, n, done, by, uid, role, at FROM lab_file WHERE lab=? AND del=0 ORDER BY at').bind(l.id).all(), db.prepare('SELECT * FROM lab_ret WHERE lab=? ORDER BY at DESC').bind(l.id).all()]);
  return { ok: true, order: { id: l.id, no: l.no, plan: l.plan, name: l.name, st: l.st, due: l.due, created: l.created, upd: l.upd, data: parse(l.data, {}) || {}, log: parse(l.log, []) || [], age: h.age || '', doc: h.doc || '', ptype: pr.type ? pr2Type(pr) : '', arcMsg: p ? a10LabMsg(p) : [] }, /* arc10 */
    steps, files: files.results, rets: rets.results, me: role === 'lab' ? await getLabActor(db, req) : null };
}
/* up2: intraoral scans kept in the patient file (lab_file rows with lab='' + plan), listed, attached to a lab order without a new upload */
const UP2_EXT = /\.(stl|ply|obj|zip|rar|7z|dcm|3oxz|constructioninfo)$/i;
async function labFile(db, req, role) {
  /* m40: a plain lab employee reaches only the files of an order referred to him */
  const me40 = role === 'lab' ? await getPlainLabEmployee(db, req) : null;
  if (me40) { let lid = String(req.lid || ''); if (!lid && req.fid) { const f = await db.prepare('SELECT lab FROM lab_file WHERE id=?').bind(String(req.fid)).first(); lid = f ? f.lab : ''; }
    if (!(await isLabOrderReferredTo(db, me40, lid))) return M40_NOT; }
  /* up2: patient-file scans (begin without an order, chunk / del of such a file, plist, attach) */
  const op = String((req && req.op) || '');
  if (op === 'begin' && !req.lid && req.pid) {
    if (role === 'manager' || role === 'lab' || role === 'inventory') return { ok: false, error: 'اسکن پرونده را پذیرش، مشاور یا پزشک می‌گذارد.' };
    const o = await getRow(db, String(req.pid)); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
    const name = (typeof l8FName === 'function' ? l8FName(req.name) : tcut(String(req.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'), 120)), size = Number(req.size) || 0, n = Number(req.n) || 0;
    if (!UP2_EXT.test(name)) return { ok: false, error: 'اینجا فقط فایل اسکن (STL، PLY، OBJ، ZIP، RAR، 7Z، DCM) گذاشته می‌شود.' };
    if (size <= 0 || size > L2_MAXF) return { ok: false, error: 'حجم فایل بیش از ۱۲۰ مگابایت است.' };
    if (n < 1 || n > 200) return { ok: false, error: 'درخواست نامعتبر' };
    const c = await db.prepare("SELECT COUNT(*) c FROM lab_file WHERE plan=? AND lab='' AND del=0").bind(o.id).first(); if (c && c.c >= 60) return { ok: false, error: 'این پرونده بیش از ۶۰ فایل اسکن دارد.' };
    const me = await getLabActor(db, req), who = me.name || ROLE_LBL_S[role] || role, id = uuid();
    await db.prepare('INSERT INTO lab_file (id,lab,plan,kind,name,size,gz,n,done,by,uid,role,at,del) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?,0)').bind(id, '', o.id, 'scan', name, size, req.gz ? 1 : 0, n, tcut(req.by, 60) || who, me.id || null, role, nowIso()).run();
    return { ok: true, id };
  }
  if ((op === 'chunk' || op === 'del') && req.fid) { /* patient-file scans: no lab order, no lab log */
    const f = await db.prepare("SELECT * FROM lab_file WHERE id=? AND del=0 AND lab=''").bind(String(req.fid)).first();
    if (f) {
      const mine = f.role === role || ['staff', 'consultant'].includes(role);
      if (op === 'del') { if (!mine) return { ok: false, error: 'فایل را فقط کسی که گذاشته یا پذیرش حذف می‌کند.' }; await db.batch([db.prepare('UPDATE lab_file SET del=1 WHERE id=?').bind(f.id), db.prepare('DELETE FROM lab_fchunk WHERE fid=?').bind(f.id), lbump(db)]); return { ok: true }; }
      if (f.done) return { ok: true, done: 1 };
      if (f.role !== role) return { ok: false, error: 'این کار مجاز نیست.' };
      const i = Number(req.i), d = String(req.d || '');
      if (!Number.isInteger(i) || i < 0 || i >= f.n || !d || d.length > L2_CH || !/^[A-Za-z0-9+/=]+$/.test(d)) return { ok: false, error: 'تکه‌ی فایل نامعتبر است.' };
      await db.prepare('INSERT OR REPLACE INTO lab_fchunk (fid,i,d) VALUES (?,?,?)').bind(f.id, i, d).run();
      const c = await db.prepare('SELECT COUNT(*) c FROM lab_fchunk WHERE fid=?').bind(f.id).first();
      if (c.c >= f.n) { await db.batch([db.prepare('UPDATE lab_file SET done=1, at=? WHERE id=?').bind(nowIso(), f.id), lbump(db)]); return { ok: true, done: 1 }; }
      return { ok: true, done: 0 };
    }
  }
  if (op === 'plist') {
    const { results } = await db.prepare("SELECT id, kind, name, size, gz, n, done, by, role, at FROM lab_file WHERE plan=? AND lab='' AND del=0 ORDER BY at").bind(String(req.pid || '')).all();
    return { ok: true, files: results };
  }
  if (op === 'attach') {
    if (role === 'manager') return { ok: false, error: 'مدیر فایل اضافه نمی‌کند.' };
    const f = await db.prepare("SELECT * FROM lab_file WHERE id=? AND del=0 AND lab=''").bind(String(req.fid || '')).first(); if (!f || !f.done) return { ok: false, error: 'این اسکن پیدا نشد یا کامل بارگذاری نشده.' };
    const l = await db.prepare('SELECT id, plan FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l || l.plan !== f.plan) return { ok: false, error: 'این سفارش پیدا نشد.' };
    const ex = await db.prepare('SELECT id FROM lab_file WHERE lab=? AND name=? AND size=? AND del=0').bind(l.id, f.name, f.size).first(); if (ex) return { ok: true, id: ex.id, same: 1 };
    const id = uuid();
    await db.batch([db.prepare('INSERT INTO lab_file (id,lab,plan,kind,name,size,gz,n,done,by,uid,role,at,del) VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,0)').bind(id, l.id, l.plan, 'scan', f.name, f.size, f.gz, f.n, f.by, f.uid, role, nowIso()),
      db.prepare('INSERT INTO lab_fchunk (fid,i,d) SELECT ?, i, d FROM lab_fchunk WHERE fid=?').bind(id, f.id), lbump(db)]);
    try { await closeClinicScanStep(db, l.id); } catch (e) { }
    return { ok: true, id };
  }
  /* lab8: keep the extension when a long name is cut; file upload / delete go to «نظارت» */
  if (op === 'begin') req = Object.assign({}, req, { name: l8FName(req.name) });
  const f0 = op === 'del' || op === 'chunk' ? await db.prepare('SELECT * FROM lab_file WHERE id=?').bind(String(req.fid || '')).first() : null;
  const r = await labFileCore(db, req, role);
  if (r && r.ok) {
    if (op === 'chunk' && r.done && f0 && !f0.done) await addLabEvent(db, req, f0.lab, 'fileUp', { detail: f0.name + ' (' + Math.round((f0.size || 0) / 1024) + ' KB)' });
    if (op === 'del' && f0) await addLabEvent(db, req, f0.lab, 'fileDel', { detail: f0.name });
  }
  return r;
}
/* the files of an order: begin, chunk, get, del; used only by labFile */
async function labFileCore(db, req, role) {
  const op = String(req.op || ''), me = await getLabActor(db, req), who = me.name || ROLE_LBL_S[role] || role;
  const mine = f => role === 'lab' ? (me.id ? f.uid === me.id : (!f.uid && f.role === 'lab')) || me.sup : f.role === role;
  if (op === 'begin') {
    const l = await db.prepare('SELECT id, plan, st FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
    if (role === 'manager') return { ok: false, error: 'مدیر فایل اضافه نمی‌کند.' };
    const name = tcut(String(req.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'), 120), size = Number(req.size) || 0, n = Number(req.n) || 0, kind = L2_FK.includes(req.kind) ? req.kind : 'other';
    if (!L2_EXT.test(name)) return { ok: false, error: 'نوع این فایل پذیرفته نیست (STL، PLY، OBJ، ZIP، عکس، PDF، ویدئو).' };
    if (size <= 0 || size > L2_MAXF) return { ok: false, error: 'حجم فایل بیش از ۱۲۰ مگابایت است.' };
    if (n < 1 || n > 200) return { ok: false, error: 'درخواست نامعتبر' };
    const c = await db.prepare('SELECT COUNT(*) c FROM lab_file WHERE lab=? AND del=0').bind(l.id).first(); if (c && c.c >= 60) return { ok: false, error: 'این سفارش بیش از ۶۰ فایل دارد.' };
    const id = uuid();
    await db.prepare('INSERT INTO lab_file (id,lab,plan,kind,name,size,gz,n,done,by,uid,role,at,del) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?,0)').bind(id, l.id, l.plan, kind, name, size, req.gz ? 1 : 0, n, who, me.id || null, role, nowIso()).run();
    return { ok: true, id };
  }
  const f = await db.prepare('SELECT * FROM lab_file WHERE id=? AND del=0').bind(String(req.fid || '')).first(); if (!f) return { ok: false, error: 'این فایل پیدا نشد.' };
  if (op === 'chunk') {
    if (f.done) return { ok: true, done: 1 };
    if (!mine(f)) return { ok: false, error: 'این کار مجاز نیست.' };
    const i = Number(req.i), d = String(req.d || '');
    if (!Number.isInteger(i) || i < 0 || i >= f.n || !d || d.length > L2_CH || !/^[A-Za-z0-9+/=]+$/.test(d)) return { ok: false, error: 'تکه‌ی فایل نامعتبر است.' };
    await db.prepare('INSERT OR REPLACE INTO lab_fchunk (fid,i,d) VALUES (?,?,?)').bind(f.id, i, d).run();
    const c = await db.prepare('SELECT COUNT(*) c FROM lab_fchunk WHERE fid=?').bind(f.id).first();
    if (c.c >= f.n) { await db.batch([db.prepare('UPDATE lab_file SET done=1, at=? WHERE id=?').bind(nowIso(), f.id), lbump(db)]); if (f.role !== 'lab') await closeClinicScanStep(db, f.lab); return { ok: true, done: 1 }; }
    return { ok: true, done: 0 };
  }
  if (op === 'get') {
    if (!f.done) return { ok: false, error: 'بارگذاری این فایل کامل نشده.' };
    const i = Number(req.i) || 0, c = await db.prepare('SELECT d FROM lab_fchunk WHERE fid=? AND i=?').bind(f.id, i).first();
    if (!c) return { ok: false, error: 'تکه‌ی فایل پیدا نشد.' };
    return { ok: true, d: c.d, n: f.n, gz: f.gz, name: f.name, size: f.size };
  }
  if (op === 'del') {
    if (!mine(f) && !(role !== 'lab' && ['staff', 'consultant'].includes(role) && f.role !== 'lab')) return { ok: false, error: 'فایل را فقط کسی که گذاشته (یا سرپرست) حذف می‌کند.' };
    await db.batch([db.prepare('UPDATE lab_file SET del=1 WHERE id=?').bind(f.id), db.prepare('DELETE FROM lab_fchunk WHERE fid=?').bind(f.id), lbump(db)]);
    return { ok: true };
  }
  return { ok: false, error: 'درخواست نامعتبر' };
}