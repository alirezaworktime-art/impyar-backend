/* ---- lab5 ops ---- */
{ const _l5 = lab5; lab5 = async function (db, req, role) {
  await l8Init(db);
  const op = String(req.op || ''), me = await l2Me(db, req), sup = role === 'manager' || (role === 'lab' && me.sup);
  const need = () => sup ? null : { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' };
  if (op === 'boxes') { const x = await l8Boxes(db); return Object.assign({ ok: true }, x); }
  if (op === 'ev') { const e = need(); if (e) return e; return l8EvList(db, req); }
  if (op === 'deptChange') { const r = await l8DeptChange(db, req, me, sup); if (r.ok && r._l8) { await l8Ev(db, req, req.lid, 'dept', r._l8); delete r._l8; } return r; }
  if (op === 'procUse') { const e = need(); if (e) return e; return Object.assign({ ok: true }, await l8ProcUse(db, Number(req.id) || 0)); }
  if (op === 'procDel') { const e = need(); if (e) return e; return l8ProcDel(db, req); }
  if (op === 'acctUse') { const e = need(); if (e) return e; const u = await l8AcctUse(db, String(req.id || '')); return u ? Object.assign({ ok: true }, u) : { ok: false, error: 'طرف حساب پیدا نشد.' }; }
  if (op === 'acctDel') { const e = need(); if (e) return e; const u = await l8AcctUse(db, String(req.id || '')); if (!u) return { ok: false, error: 'طرف حساب پیدا نشد.' };
    if (!u.used) { await db.prepare('DELETE FROM lab_acct WHERE id=?').bind(u.id).run(); return { ok: true, hard: 1 }; }
    await db.prepare('UPDATE lab_acct SET active=0, hid=1 WHERE id=?').bind(u.id).run(); return { ok: true, hard: 0, use: u }; }
  if (op === 'acctShow') { const e = need(); if (e) return e; await db.prepare('UPDATE lab_acct SET hid=0, active=1 WHERE id=?').bind(String(req.id || '')).run(); return { ok: true }; }
  if (op === 'migProp') { const e = need(); if (e) return e; return l8MigProp(db); }
  if (op === 'migRun') { const e = need(); if (e) return e; return l8MigRun(db, req); }
  if (op === 'acctSave') { const e = need(); if (e) return e; const x = req.x || {};
    if (x.parent !== undefined && x.parent !== '' && x.parent !== null) { const p = await db.prepare('SELECT id, parent FROM lab_acct WHERE id=?').bind(String(x.parent)).first(); if (!p || p.parent) return { ok: false, error: 'مرکز انتخاب‌شده درست نیست.' };
      if (x.id && String(x.id) === p.id) return { ok: false, error: 'یک طرف حساب زیر خودش نمی‌رود.' }; if (x.id && (await db.prepare('SELECT 1 x FROM lab_acct WHERE parent=?').bind(String(x.id)).first())) return { ok: false, error: 'این طرف حساب خودش پزشک‌هایی دارد و زیر مرکز دیگری نمی‌رود.' };
      req = Object.assign({}, req, { x: Object.assign({}, x, { kind: 'doctor' }) }); }
    const r = await _l5.call(this, db, req, role);
    if (r && r.ok && x.parent !== undefined) await db.prepare('UPDATE lab_acct SET parent=? WHERE id=?').bind(x.parent ? String(x.parent) : null, r.id).run();
    return r; }
  const L0 = req.lid ? await db.prepare('SELECT st, data FROM labs WHERE id=?').bind(String(req.lid)).first() : null, d0 = L0 ? parse(L0.data, {}) || {} : {};
  const s0 = req.sid ? await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid)).first() : null;
  const r = await _l5.apply(this, arguments);
  if (r && r.ok && !r.same) {
    if (op === 'boot') { const x = await l8Boxes(db); r.boxes = x.boxes; }
    else if (op === 'edit') { if (req.x && req.x.acct !== undefined) await l8FillDoc(db, req.lid);
      const ch = r.ch || [], bx = ch.find(c => c.k === 'box'), rest = ch.filter(c => c.k !== 'box');
      if (bx) await l8Ev(db, req, req.lid, 'box', { detail: 'جعبه: ' + (bx.o || '—') + ' ← ' + (bx.n || '—') });
      if (rest.length) await l8Ev(db, req, req.lid, 'edit', { detail: rest.map(c => c.l + ': ' + (c.o || '—') + ' ← ' + (c.n || '—')).join('، ') }); }
    else if (op === 'del') await l8Ev(db, req, req.lid, 'del', { detail: tcut(req.reason, 300) });
    else if (op === 'undel') await l8Ev(db, req, req.lid, 'undel', {});
    else if (op === 'renew') await l8Ev(db, req, req.lid, 'renew', { detail: tcut(req.reason, 300) });
    else if (op === 'reproc') await l8Ev(db, req, req.lid, 'reproc', { detail: 'پروسه‌ی تازه: ' + ((d0.parts || []).length ? '' : '') + tcut(String(((await l2Defs(db)).procs.find(p => p.id === Number(req.proc)) || {}).name || ''), 80) + (req.note ? ' — ' + tcut(req.note, 200) : '') });
    else if (op === 'acceptFor' && s0) { const s1 = await db.prepare('SELECT acc_name FROM lab_step WHERE id=?').bind(s0.id).first(); await l8Ev(db, req, s0.lab, 'accept', { step: s0.dname, dept: String(s0.dept), detail: 'پذیرش برای ' + ((s1 && s1.acc_name) || '') }); }
    else if (op === 'perf' && s0 && r.dc < r.tot) await l8Ev(db, req, s0.lab, 'perf', { step: s0.dname, dept: String(s0.dept), detail: 'ثبت عملکرد: ' + r.dc + ' از ' + r.tot });
    else if (op === 'finishAll') await l8Ev(db, req, req.lid, 'finishAll', { detail: 'تکمیل همه‌ی مراحل' });
    else if (op === 'onote') await l8Ev(db, req, req.lid, 'note', { detail: tcut(req.text, 300) });
    else if (op === 'test') await l8Ev(db, req, req.lid, 'test', { detail: (Array.isArray(req.items) ? req.items.join('، ') : '') });
    else if (op === 'testClear') await l8Ev(db, req, req.lid, 'test', { detail: 'پایان تست' });
    else if (op === 'fileDel') { for (const id of (Array.isArray(req.ids) ? req.ids : []).slice(0, 200)) { const f = await db.prepare('SELECT lab, name FROM lab_file WHERE id=?').bind(String(id)).first(); if (f) await l8Ev(db, req, f.lab, 'fileDel', { detail: f.name }); } }
  }
  return r; }; }
/* ---- the audit table: lab rows carry the person and the step (shared password = «رمز مشترک لاب»); reads are not logged ---- */
const L8_RO = { boot: 1, list: 1, opts: 1, bstats: 1, macs: 1, moein: 1, agg: 1, facs: 1, facGet: 1, invGet: 1, ledger: 1, balances: 1, report: 1, files: 1, boxes: 1, ev: 1, acctUse: 1, procUse: 1, migProp: 1, seen: 1 };
{ const _al = auditLog; auditLog = async function (db, req, out) {
  if (!req || !req._role) return _al.apply(this, arguments);
  const a = req.action, lab = req._role === 'lab' || req._role === 'manager';
  if (a === 'lab5' && L8_RO[String(req.op || '')]) return;
  if (!(lab && (a === 'lab5' || a === 'labStep' || a === 'labStart' || a === 'lab4New' || a === 'labSet' || (a === 'labFile' && ['begin', 'del'].includes(req.op)) || (a === 'labDefs' && (req.op || 'get') !== 'get')))) return _al.apply(this, arguments);
  if (!out || out.ok === false || out.same || out.stale) return;
  const w = await l8Who(db, req), s = {}, put = (k, v) => { if (v !== undefined && v !== null && v !== '') s[k] = v; };
  put('op', tcut(req.op, 20)); put('st', tcut(req.st, 20));
  if (req.sid) { const st = await db.prepare('SELECT dname, idx FROM lab_step WHERE id=?').bind(String(req.sid)).first(); put('step', st ? st.dname : ''); put('stepNo', st ? st.idx + 1 : ''); }
  put('note', tcut(req.text || req.note || req.reason, 80)); put('uid', tcut(req.uid, 40)); put('dept', tcut(req.dept, 10)); put('box', tcut(req.box, 10)); put('file', a === 'labFile' ? tcut(req.name, 60) : '');
  if (req.x && req.x.name) put('name', tcut(req.x.name, 60)); if (req.order && typeof req.order === 'object') put('teeth', (req.order.teeth || []).length); if (req.wt) put('wt', tcut(req.wt, 10)); if (req.from !== undefined && req.from !== '') put('from', tcut(req.from, 4));
  const target = tcut(req.lid || req.id || req.fid || (out && out.id) || '', 60);
  await db.prepare('INSERT INTO audit (at,user,role,action,target,info,ip) VALUES (?,?,?,?,?,?,?)').bind(nowIso(), tcut(w.name, 60), req._role, tcut(a, 30), target, JSON.stringify(s).slice(0, 700), tcut(req._ip, 60)).run();
}; }
