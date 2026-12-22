/* ---------- lab2: lab workflow inside the lab cartable (departments → processes → steps, workbench, returns, files) ---------- */
const L2_SEED = {"d":[[101,"اسکن",{"upload":1},1,1],[102,"طراحی",{"upload":1},1,2],[103,"ساخت",{},1,3],[104,"پرداخت",{},1,4],[105,"ارسال کار نهایی",{},1,5]],"p":[[101,"پروسه‌ی نمونه",[[101,0],[102,0],[103,0],[104,0],[105,0]],1]],"w":[[101,"نوع کار نمونه",101,1,1]],"c":["A1","A2","A3","A3.5","B1","B2","C1","D2"],"s":[]};
const L2_FK = ['scan', 'design', 'photo', 'other', 'ophoto', 'pphoto']; /* ophoto, pphoto: m36 */
const L2_EXT = /\.(stl|ply|obj|zip|rar|7z|dcm|3oxz|constructioninfo|jpg|jpeg|png|webp|heic|pdf|mp4|mov|html|htm|txt|webm|ogg|oga|m4a|mp3|wav|aac)$/i;
const L2_CH = 1450000, L2_MAXF = 120 * 1024 * 1024;
let L2_READY = false, L2_DC = null;
async function initLabWorkflowTables(db) {
  if (L2_READY) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS lab_dept (id INTEGER PRIMARY KEY, name TEXT, flags TEXT, active INTEGER, sort INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS lab_proc (id INTEGER PRIMARY KEY, name TEXT, steps TEXT, active INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS lab_wt (id INTEGER PRIMARY KEY, name TEXT, proc INTEGER, active INTEGER, sort INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS lab_step (id TEXT PRIMARY KEY, lab TEXT, idx INTEGER, dept INTEGER, dname TEXT, grp INTEGER, st TEXT, asg TEXT, asg_name TEXT, acc_by TEXT, acc_name TEXT, acc_at TEXT, done_by TEXT, done_name TEXT, done_at TEXT, note TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS lab_step_lab ON lab_step(lab)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS lab_ret (id TEXT PRIMARY KEY, lab TEXT, plan TEXT, at TEXT, day TEXT, kind TEXT, dept INTEGER, dname TEXT, suser TEXT, designer TEXT, reason TEXT, by TEXT, wt TEXT, no INTEGER, name TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS lab_ret_day ON lab_ret(day)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS lab_file (id TEXT PRIMARY KEY, lab TEXT, plan TEXT, kind TEXT, name TEXT, size INTEGER, gz INTEGER, n INTEGER, done INTEGER, by TEXT, uid TEXT, role TEXT, at TEXT, del INTEGER)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS lab_file_lab ON lab_file(lab)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS lab_fchunk (fid TEXT, i INTEGER, d TEXT, PRIMARY KEY (fid, i))`)
  ]);
  for (const [t, c] of [['labs', 'no INTEGER'], ['users', 'lab TEXT']]) { try { await db.prepare(`ALTER TABLE ${t} ADD COLUMN ${c}`).run(); } catch (e) { } }
  if (!(await kvGet(db, 'l2seed'))) {
    const S = L2_SEED, now = nowIso(), ops = [];
    S.d.forEach(([id, name, fl, act, sort]) => ops.push(db.prepare('INSERT OR IGNORE INTO lab_dept (id,name,flags,active,sort) VALUES (?,?,?,?,?)').bind(id, name, JSON.stringify(fl || {}), act ? 1 : 0, sort || 0)));
    S.p.forEach(([id, name, steps, act]) => ops.push(db.prepare('INSERT OR IGNORE INTO lab_proc (id,name,steps,active) VALUES (?,?,?,?)').bind(id, name, JSON.stringify(steps.map(([d, g]) => ({ d, g: g || 0 }))), act ? 1 : 0)));
    S.w.forEach(([id, name, proc, act, sort]) => ops.push(db.prepare('INSERT OR IGNORE INTO lab_wt (id,name,proc,active,sort) VALUES (?,?,?,?,?)').bind(id, name, proc || null, act ? 1 : 0, sort || 0)));
    const ex = new Set((await db.prepare(`SELECT name FROM users WHERE role='lab'`).all()).results.map(u => u.name));
    S.s.filter(([n]) => !ex.has(n)).forEach(([n, depts, sup, rec, des]) => ops.push(db.prepare('INSERT INTO users (id,name,role,ph,pk,active,created,upd,by,lab) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(uuid(), n, 'lab', null, null, 0, now, now, 'سامانه‌ی لابراتوار', JSON.stringify({ depts, sup: sup ? 1 : 0, recep: rec ? 1 : 0, designer: des ? 1 : 0 }))));
    ops.push(kvSet(db, 'l2colors', JSON.stringify(S.c)), kvSet(db, 'l2seed', now), kvSet(db, 'l2ver', String(Date.now())));
    for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
  }
  { const r = await db.prepare('SELECT id FROM labs WHERE no IS NULL ORDER BY created').all();
    if (r.results.length) { let n = Number((await db.prepare('SELECT MAX(no) m FROM labs').first() || {}).m) || 1000; await db.batch(r.results.map(x => db.prepare('UPDATE labs SET no=? WHERE id=?').bind(++n, x.id))); } }
  L2_READY = true;
}
const bumpLabDefinitionsVersion = db => kvSet(db, 'l2ver', String(Date.now()));
async function loadLabDefinitions(db) {
  const v = (await kvGet(db, 'l2ver')) || '0';
  if (L2_DC && L2_DC.v === v) return L2_DC.d;
  const [d, p, w, c, u] = await Promise.all([db.prepare('SELECT * FROM lab_dept ORDER BY sort, id').all(), db.prepare('SELECT * FROM lab_proc ORDER BY name').all(), db.prepare('SELECT * FROM lab_wt ORDER BY sort, id').all(), kvGet(db, 'l2colors'),
    db.prepare(`SELECT id, name, active, lab, CASE WHEN ph IS NOT NULL AND ph<>'' THEN 1 ELSE 0 END hp FROM users WHERE role='lab' ORDER BY name`).all()]);
  const out = { v, depts: d.results.map(x => ({ id: x.id, name: x.name, flags: parse(x.flags, {}) || {}, active: x.active ? 1 : 0, sort: x.sort || 0 })),
    procs: p.results.map(x => ({ id: x.id, name: x.name, steps: parse(x.steps, []) || [], active: x.active ? 1 : 0 })),
    wts: w.results.map(x => ({ id: x.id, name: x.name, proc: x.proc || null, active: x.active ? 1 : 0, sort: x.sort || 0 })),
    colors: parse(c, []) || [],
    staff: u.results.map(x => { const L = parse(x.lab, {}) || {}; return { id: x.id, name: x.name, active: x.active ? 1 : 0, hp: x.hp ? 1 : 0, depts: Array.isArray(L.depts) ? L.depts : [], sup: L.sup ? 1 : 0, recep: L.recep ? 1 : 0, designer: L.designer ? 1 : 0 }; }) };
  L2_DC = { v, d: out }; return out;
}
/* who is acting in the lab view */
async function getLabActor(db, req) {
  const u = req._user;
  if (req._role !== 'lab') return { id: '', name: tcut(req.by, 60), role: req._role, clinic: 1 };
  if (!u || !u.id) return { id: 'shared', name: 'لابراتوار', shared: 1, depts: [], sup: 1, recep: 1, designer: 0, free: await listUnstaffedLabDepartments(db) };
  const r = await db.prepare('SELECT name, lab FROM users WHERE id=?').bind(u.id).first(); const L = parse(r && r.lab, {}) || {};
  return { id: u.id, name: (r && r.name) || u.name, depts: (Array.isArray(L.depts) ? L.depts : []).map(Number), sup: L.sup ? 1 : 0, recep: (L.recep || L.sup) ? 1 : 0, designer: L.designer ? 1 : 0, free: await listUnstaffedLabDepartments(db) };
}
const isLabStepFinished = s => s.st === 'done' || s.st === 'skip';
function isLabStepAvailable(steps, s, lst) {
  /* lab6: availability is per part */
  if (s && s.part) steps = steps.filter(t => (t.part || '') === s.part);
  if (s.st !== 'pend' || lst !== 'making') return false;
  for (const t of steps) { if (t.idx >= s.idx) continue; if (t.grp > 0 && t.grp === s.grp) continue; if (!isLabStepFinished(t)) return false; }
  return true;
}
const canWorkOnLabStep = (me, s) => !!me.id && (me.sup || (s.asg ? s.asg === me.id : (me.depts.includes(Number(s.dept)) || (me.free || []).includes(Number(s.dept)))));
function currentLabStep(steps) {
  /* lab6: with parts, the current step is per part */
  if (steps.some(s => s.part)) {
    const t = steps.length, n = steps.filter(isLabStepFinished).length, cur = [], by = [];
    for (const p of [...new Set(steps.map(s => s.part || ''))]) { const ss = steps.filter(s => (s.part || '') === p), acc = ss.filter(s => s.st === 'acc'); cur.push(...(acc.length ? acc : ss.filter(s => s.st === 'pend' && isLabStepAvailable(steps, s, 'making')))); by.push(...acc.map(s => s.acc_name)); }
    return { t, n, d: [...new Set(cur.map(s => s.dname))].join('، '), all: t > 0 && n === t ? 1 : 0, by: [...new Set(by.filter(Boolean))].join('، ') };
  }
  const t = steps.length, n = steps.filter(isLabStepFinished).length, acc = steps.filter(s => s.st === 'acc'), pend = steps.filter(s => s.st === 'pend');
  const cur = acc.length ? acc : pend.filter(s => isLabStepAvailable(steps, s, 'making'));
  return { t, n, d: cur.map(s => s.dname).join('، '), all: t > 0 && n === t ? 1 : 0, by: acc.map(s => s.acc_name).filter(Boolean).join('، ') };
}
const listLabSteps = async (db, lid) => (await db.prepare('SELECT * FROM lab_step WHERE lab=? ORDER BY idx').bind(lid).all()).results;
async function saveCurrentLabStep(db, l, data, ops, extraLog) {
  const steps = await listLabSteps(db, l.id); data.cur = currentLabStep(steps);
  const log = parse(l.log, []) || []; if (extraLog) log.push(extraLog);
  ops.push(db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(data), JSON.stringify(log.slice(-80)), nowIso(), l.id), lbump(db));
  return data.cur;
}
/* a return (redo, reopen, renew) with the designer and the person of the step */
async function recordLabReturn(db, l, kind, steps, step, reason, by) {
  const isD = s => /طراح|design|cad/i.test(String(s && s.dname || ''));
  const who = s => s && (s.done_name || s.acc_name || s.asg_name) || '';
  const dw = s => s && s.st !== 'skip' ? who(s) : '';
  let des = step && isD(step) && dw(step) ? dw(step) : ''; if (!des) for (const s of steps || []) if (isD(s) && dw(s)) des = dw(s);
  const d = parse(l.data, {}) || {}; if (!des && d.designer) des = d.designer.name || '';
  return db.prepare('INSERT INTO lab_ret (id,lab,plan,at,day,kind,dept,dname,suser,designer,reason,by,wt,no,name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uuid(), l.id, l.plan, nowIso(), tehranDay(), kind, step ? step.dept : null, step ? step.dname : '', step ? who(step) : '', des, tcut(reason, 1000), tcut(by, 60), tcut(d.wt, 120), l.no || null, l.name || '');
}
async function buildLabSteps(db, l, proc, defs, fromIdx, designer) {
  const ops = []; let steps = await listLabSteps(db, l.id);
  if (fromIdx >= 0 && steps.length) {
    steps.filter(s => s.idx >= fromIdx && (s.part || '') === ((steps.find(z => z.idx === fromIdx) || {}).part || '')).forEach(s => ops.push(db.prepare(`UPDATE lab_step SET st='pend', acc_by=NULL, acc_name=NULL, acc_at=NULL, done_by=NULL, done_name=NULL, done_at=NULL WHERE id=?`).bind(s.id)));
  } else {
    ops.push(db.prepare('DELETE FROM lab_step WHERE lab=?').bind(l.id));
    proc.steps.forEach((s, i) => { const dp = defs.depts.find(x => x.id === Number(s.d));
      const des = designer && dp && /طراح|design|cad/i.test(dp.name);
      ops.push(db.prepare('INSERT INTO lab_step (id,lab,idx,dept,dname,grp,st,asg,asg_name) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(), l.id, i, Number(s.d), dp ? dp.name : '؟', Number(s.g) || 0, 'pend', des ? designer.id : null, des ? designer.name : null)); });
  }
  return ops;
}