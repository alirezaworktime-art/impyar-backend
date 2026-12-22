const ROLE_LBL_S = { staff: 'منشی', doctor: 'پزشک طرح درمان', consultant: 'مشاور', surgery: 'پزشک', lab: 'لابراتوار', manager: 'مدیر' };
/* labDefs: read and edit the lab definitions */
async function labDefs(db, req, role) {
  /* a plain lab employee reads the definitions (names only, needed for department names and choosing the next person) and changes nothing */
  const me = role === 'lab' ? await getPlainLabEmployee(db, req) : null;
  if (me && String(req.op || 'get') !== 'get') return M40_NO;
  /* old QC steps are removed before the lab reads */
  if (role === 'lab' || role === 'manager') await removeLabQcSteps(db);
  const r = await runLabDefinitionOp(db, req, role);
  if (me && r && r.ok) { for (const k of Object.keys(r)) if (/^(plist|plists|acct|accts|price|prices|inv|ledger|set)$/.test(k)) delete r[k];
    if (Array.isArray(r.staff)) r.staff = r.staff.map(s => ({ id: s.id, name: s.name, active: s.active, depts: s.depts, sup: s.sup, recep: s.recep, designer: s.designer })); r.m40 = 1; }
  return r;
}
/* one definition operation: get, dept, proc, wt (work type), colors */
async function runLabDefinitionOp(db, req, role) {
  const op = String(req.op || 'get');
  if (op === 'get') { const D = await loadLabDefinitions(db); const out = Object.assign({ ok: true }, D); if (role !== 'lab' && role !== 'manager') out.staff = D.staff.filter(s => s.active).map(s => ({ id: s.id, name: s.name })); return out; }
  const me = await getLabActor(db, req); if (!(role === 'manager' || (role === 'lab' && me.sup))) return { ok: false, error: 'تعریف‌ها را سرپرست لابراتوار یا مدیر تغییر می‌دهد.' };
  const x = req.x || {}, act = x.active === false || x.active === 0 ? 0 : 1, name = tcut(x.name, 120);
  const D = await loadLabDefinitions(db);
  if (op === 'dept') {
    if (name.length < 2) return { ok: false, error: 'نام را بنویسید.' };
    const fl = {}, F = x.flags || {}; if (F.upload) fl.upload = 1; if (F.single) fl.single = 1; if (F.test) fl.test = 1; { const m26d = tcut(String(F.desc || '').trim(), 300); if (m26d) fl.desc = m26d; } for (const k of ['acceptMin', 'acceptDay', 'doneMin', 'doneDay']) { const v = Math.max(0, Math.min(9999, Number(F[k]) || 0)); if (v) fl[k] = v; }
    let id = Number(x.id) || 0;
    if (id && D.depts.some(d => d.id === id)) await db.batch([db.prepare('UPDATE lab_dept SET name=?, flags=?, active=?, sort=? WHERE id=?').bind(name, JSON.stringify(fl), act, Number(x.sort) || 0, id), db.prepare('UPDATE lab_step SET dname=? WHERE dept=? AND st IN (\'pend\',\'acc\')').bind(name, id)]);
    else { id = Math.max(100, ...D.depts.map(d => d.id)) + 1; await db.prepare('INSERT INTO lab_dept (id,name,flags,active,sort) VALUES (?,?,?,?,?)').bind(id, name, JSON.stringify(fl), act, Number(x.sort) || D.depts.length + 1).run(); }
    await bumpLabDefinitionsVersion(db).run(); return { ok: true, id };
  }
  if (op === 'proc') {
    if (name.length < 2) return { ok: false, error: 'نام را بنویسید.' };
    const steps = (Array.isArray(x.steps) ? x.steps : []).slice(0, 40).map(s => ({ d: Number(s.d), g: Math.max(0, Math.min(20, Number(s.g) || 0)) })).filter(s => D.depts.some(d => d.id === s.d));
    if (!steps.length) return { ok: false, error: 'دست‌کم یک مرحله بگذارید.' };
    let id = Number(x.id) || 0;
    if (id && D.procs.some(p => p.id === id)) await db.prepare('UPDATE lab_proc SET name=?, steps=?, active=? WHERE id=?').bind(name, JSON.stringify(steps), act, id).run();
    else { id = Math.max(1000, ...D.procs.map(p => p.id)) + 1; await db.prepare('INSERT INTO lab_proc (id,name,steps,active) VALUES (?,?,?,?)').bind(id, name, JSON.stringify(steps), act).run(); }
    await bumpLabDefinitionsVersion(db).run(); return { ok: true, id };
  }
  if (op === 'wt') {
    if (name.length < 2) return { ok: false, error: 'نام را بنویسید.' };
    const proc = x.proc && D.procs.some(p => p.id === Number(x.proc)) ? Number(x.proc) : null;
    let id = Number(x.id) || 0;
    if (id && D.wts.some(w => w.id === id)) await db.prepare('UPDATE lab_wt SET name=?, proc=?, active=?, sort=? WHERE id=?').bind(name, proc, act, Number(x.sort) || 0, id).run();
    else { id = Math.max(1000, ...D.wts.map(w => w.id)) + 1; await db.prepare('INSERT INTO lab_wt (id,name,proc,active,sort) VALUES (?,?,?,?,?)').bind(id, name, proc, act, Number(x.sort) || D.wts.length + 1).run(); }
    await bumpLabDefinitionsVersion(db).run(); return { ok: true, id };
  }
  if (op === 'colors') { const c = (Array.isArray(x.colors) ? x.colors : []).map(v => tcut(v, 12)).filter(Boolean).slice(0, 80); await db.batch([kvSet(db, 'l2colors', JSON.stringify(c)), bumpLabDefinitionsVersion(db)]); return { ok: true }; }
  return { ok: false, error: 'درخواست نامعتبر' };
}
async function listLabReturns(db, req) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await getPlainLabEmployee(db, req)) return M40_NO;
  const from = isDay(req.from) ? req.from : addDays(-90), to = isDay(req.to) ? req.to : tehranDay();
  const { results } = await db.prepare('SELECT * FROM lab_ret WHERE day>=? AND day<=? ORDER BY at DESC LIMIT 1000').bind(from, to).all();
  return { ok: true, from, to, items: results };
}
/* steps of the open orders, for the lab workbench */
async function attachLabSteps(db, items) {
  const ids = items.filter(x => !['done', 'cancel'].includes(x.st)).map(x => x.id), S = {};
  for (let i = 0; i < ids.length; i += 90) { const ch = ids.slice(i, i + 90);
    (await db.prepare(`SELECT id, lab, idx, dept, dname, grp, st, asg, asg_name, acc_by, acc_name, acc_at, done_at, done_name, part, dc FROM lab_step WHERE lab IN (${ch.map(() => '?').join(',')}) ORDER BY idx`).bind(...ch).all()).results.forEach(s => (S[s.lab] = S[s.lab] || []).push(s)); }
  items.forEach(x => { x.steps = S[x.id] || []; });
}
