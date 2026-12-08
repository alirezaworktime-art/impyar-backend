/* ---------- lab2: lab workflow inside the lab cartable (departments → processes → steps, workbench, returns, files) ---------- */
const L2_SEED = {"d":[[101,"اسکن",{"upload":1},1,1],[102,"طراحی",{"upload":1},1,2],[103,"ساخت",{},1,3],[104,"پرداخت",{},1,4],[105,"ارسال کار نهایی",{},1,5]],"p":[[101,"پروسه‌ی نمونه",[[101,0],[102,0],[103,0],[104,0],[105,0]],1]],"w":[[101,"نوع کار نمونه",101,1,1]],"c":["A1","A2","A3","A3.5","B1","B2","C1","D2"],"s":[]};
const L2_FK = ['scan', 'design', 'photo', 'other', 'ophoto', 'pphoto']; /* ophoto, pphoto: m36 */
const L2_EXT = /\.(stl|ply|obj|zip|rar|7z|dcm|3oxz|constructioninfo|jpg|jpeg|png|webp|heic|pdf|mp4|mov|html|htm|txt|webm|ogg|oga|m4a|mp3|wav|aac)$/i;
const L2_CH = 1450000, L2_MAXF = 120 * 1024 * 1024;
let L2_READY = false, L2_DC = null;
async function l2Init(db) {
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
const l2bump = db => kvSet(db, 'l2ver', String(Date.now()));
async function l2Defs(db) {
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
async function l2Me(db, req) {
  const u = req._user;
  if (req._role !== 'lab') return { id: '', name: tcut(req.by, 60), role: req._role, clinic: 1 };
  if (!u || !u.id) return { id: 'shared', name: 'لابراتوار', shared: 1, depts: [], sup: 1, recep: 1, designer: 0, free: await l3Free(db) };
  const r = await db.prepare('SELECT name, lab FROM users WHERE id=?').bind(u.id).first(); const L = parse(r && r.lab, {}) || {};
  return { id: u.id, name: (r && r.name) || u.name, depts: (Array.isArray(L.depts) ? L.depts : []).map(Number), sup: L.sup ? 1 : 0, recep: (L.recep || L.sup) ? 1 : 0, designer: L.designer ? 1 : 0, free: await l3Free(db) };
}
const l2Done = s => s.st === 'done' || s.st === 'skip';
function l2Avail(steps, s, lst) {
  /* lab6: availability is per part */
  if (s && s.part) steps = steps.filter(t => (t.part || '') === s.part);
  if (s.st !== 'pend' || lst !== 'making') return false;
  for (const t of steps) { if (t.idx >= s.idx) continue; if (t.grp > 0 && t.grp === s.grp) continue; if (!l2Done(t)) return false; }
  return true;
}
const l2CanWork = (me, s) => !!me.id && (me.sup || (s.asg ? s.asg === me.id : (me.depts.includes(Number(s.dept)) || (me.free || []).includes(Number(s.dept)))));
function l2Cur(steps) {
  /* lab6: with parts, the current step is per part */
  if (steps.some(s => s.part)) {
    const t = steps.length, n = steps.filter(l2Done).length, cur = [], by = [];
    for (const p of [...new Set(steps.map(s => s.part || ''))]) { const ss = steps.filter(s => (s.part || '') === p), acc = ss.filter(s => s.st === 'acc'); cur.push(...(acc.length ? acc : ss.filter(s => s.st === 'pend' && l2Avail(steps, s, 'making')))); by.push(...acc.map(s => s.acc_name)); }
    return { t, n, d: [...new Set(cur.map(s => s.dname))].join('، '), all: t > 0 && n === t ? 1 : 0, by: [...new Set(by.filter(Boolean))].join('، ') };
  }
  const t = steps.length, n = steps.filter(l2Done).length, acc = steps.filter(s => s.st === 'acc'), pend = steps.filter(s => s.st === 'pend');
  const cur = acc.length ? acc : pend.filter(s => l2Avail(steps, s, 'making'));
  return { t, n, d: cur.map(s => s.dname).join('، '), all: t > 0 && n === t ? 1 : 0, by: acc.map(s => s.acc_name).filter(Boolean).join('، ') };
}
const l2Steps = async (db, lid) => (await db.prepare('SELECT * FROM lab_step WHERE lab=? ORDER BY idx').bind(lid).all()).results;
async function l2SaveCur(db, l, data, ops, extraLog) {
  const steps = await l2Steps(db, l.id); data.cur = l2Cur(steps);
  const log = parse(l.log, []) || []; if (extraLog) log.push(extraLog);
  ops.push(db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(data), JSON.stringify(log.slice(-80)), nowIso(), l.id), lbump(db));
  return data.cur;
}
/* a return (redo, reopen, renew) with the designer and the person of the step */
async function l2Ret(db, l, kind, steps, step, reason, by) {
  const isD = s => /طراح|design|cad/i.test(String(s && s.dname || ''));
  const who = s => s && (s.done_name || s.acc_name || s.asg_name) || '';
  const dw = s => s && s.st !== 'skip' ? who(s) : '';
  let des = step && isD(step) && dw(step) ? dw(step) : ''; if (!des) for (const s of steps || []) if (isD(s) && dw(s)) des = dw(s);
  const d = parse(l.data, {}) || {}; if (!des && d.designer) des = d.designer.name || '';
  return db.prepare('INSERT INTO lab_ret (id,lab,plan,at,day,kind,dept,dname,suser,designer,reason,by,wt,no,name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uuid(), l.id, l.plan, nowIso(), tehranDay(), kind, step ? step.dept : null, step ? step.dname : '', step ? who(step) : '', des, tcut(reason, 1000), tcut(by, 60), tcut(d.wt, 120), l.no || null, l.name || '');
}
async function l2Build(db, l, proc, defs, fromIdx, designer) {
  const ops = []; let steps = await l2Steps(db, l.id);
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
/* labStart: receive and start the work. Layers folded in run order (outer first): m40, m36; then labStartLab8 (lab8 + lab6) → labStartCore (the base). */
async function labStart(db, req) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await m40Me(db, req)) return M40_NO;
  /* m36 (owner, 2026-11-16): lab data migration first; after the start the referral moves on and the work type of the stage is remembered */
  await m36Mig(db);
  const l36 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String((req && req.lid) || '')).first();
  const r = await labStartLab8(db, req);
  if (r && r.ok) {
    try { const from = req.from !== undefined && req.from !== '' && req.from !== null && Number(req.from) >= 0, f = l36 ? (parse(l36.data, {}) || {}).for : '';
      if (!from && req.wt && f && !(Array.isArray(req.parts) && req.parts.length)) { const m = parse(await kvGet(db, 'm36:stwt'), {}) || {}; if (String(m[f]) !== String(Number(req.wt))) { m[f] = Number(req.wt); await db.batch([kvSet(db, 'm36:stwt', JSON.stringify(m))]); } }
      await m36After(db, req.lid, { next: req.asg }); } catch (e) { console.error('m36 after start', e && e.message); }
  }
  return r;
}
/* the lab8 and lab6 layers of labStart (used only by labStart) */
async function labStartLab8(db, req) {
  /* lab8 (owner, 2026-11-04): the box is checked against the box list; start and box change go to «نظارت» */
  const l0 = await db.prepare('SELECT st, data FROM labs WHERE id=?').bind(String(req.lid || '')).first(), b0 = l0 ? String((parse(l0.data, {}) || {}).box || '') : '';
  if (req.box !== undefined && String(req.box).trim()) { try { req = Object.assign({}, req, { box: await l8BoxOk(db, req.box) }); } catch (x) { return { ok: false, error: x.message }; } }
  /* lab6, owner 2026-11-03: multi-part start; a full restart drops the old parts */
  await l6Init(db);
  let r;
  if (Array.isArray(req.parts) && req.parts.length) r = await l6StartParts(db, req);
  else {
    const all = !(req.from !== '' && req.from !== null && req.from !== undefined && Number(req.from) >= 0); r = await labStartCore(db, req);
    if (r && r.ok && all) { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); const d = l ? parse(l.data, {}) || {} : {}; if (d.parts) { d.partsOld = (d.partsOld || []).concat(d.parts).slice(-16); delete d.parts; await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } }
  }
  if (r && r.ok) { const l1 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(), d = parse(l1 && l1.data, {}) || {}, from = req.from !== undefined && req.from !== '' && req.from !== null && Number(req.from) >= 0;
    await l8Ev(db, req, req.lid, 'start', { detail: (from ? 'شروع اصلاح از مرحله‌ی ' + (Number(req.from) + 1) : 'دریافت و شروع کار') + (d.wt ? ' · ' + d.wt : '') + (d.procName ? ' · پروسه ' + d.procName : '') });
    if (String(d.box || '') !== b0) await l8Ev(db, req, req.lid, 'box', { detail: 'جعبه: ' + (b0 || '—') + ' ← ' + (d.box || '—') }); }
  return r;
}
/* the base start (used only by labStart) */
async function labStartCore(db, req) {
  const me = await l2Me(db, req); if (!me.recep && !me.sup) return { ok: false, error: 'شروع کار با حساب پذیرش یا سرپرست لابراتوار است.' };
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const steps0 = await l2Steps(db, l.id);
  if (!['new', 'recv', 'redo'].includes(l.st) && !(l.st === 'making' && !steps0.length)) return { ok: false, error: 'این سفارش در حال ساخت است یا بسته شده.' };
  const defs = await l2Defs(db), d = parse(l.data, {}) || {};
  const wt = defs.wts.find(w => w.id === Number(req.wt)), from = steps0.length && Number.isInteger(Number(req.from)) && Number(req.from) >= 0 && req.from !== '' && req.from !== null ? Number(req.from) : -1;
  if (from < 0 && !wt) return { ok: false, error: 'نوع کار را انتخاب کنید.' };
  const proc = defs.procs.find(p => p.id === Number(req.proc || (wt && wt.proc)));
  if (from < 0 && (!proc || !proc.steps.length)) return { ok: false, error: 'برای این نوع کار پروسه تعریف نشده؛ پروسه را انتخاب کنید.' };
  if (from >= 0 && !steps0.some(s => s.idx === from)) return { ok: false, error: 'مرحله‌ی انتخاب‌شده پیدا نشد.' };
  let designer = null; if (req.designer) { const s = defs.staff.find(x => x.id === String(req.designer)); if (!s) return { ok: false, error: 'طراح پیدا نشد.' }; designer = { id: s.id, name: s.name }; }
  const ops = await l2Build(db, l, proc, defs, from, designer);
  if (from < 0) { d.wt = wt.name; d.wtid = wt.id; d.proc = proc.id; d.procName = proc.name; if (designer) d.designer = designer; else delete d.designer; d.renew = (Number(d.renew) || 0) + (steps0.length ? 1 : 0); }
  else if (designer) { d.designer = designer; ops.push(db.prepare(`UPDATE lab_step SET asg=?, asg_name=? WHERE lab=? AND idx>=? AND (dname LIKE '%طراح%')`).bind(designer.id, designer.name, l.id, from)); }
  if (req.box !== undefined) d.box = tcut(req.box, 20);
  if (req.colors !== undefined) d.colors = (Array.isArray(req.colors) ? req.colors : []).map(c => tcut(c, 12)).filter(Boolean).slice(0, 6);
  if (req.prio !== undefined) d.prio = req.prio === 'urgent' ? 'urgent' : '';
  const now = nowIso(), note = tcut(req.note, 500);
  const fromS = from >= 0 ? steps0.find(s => s.idx === from) : null;
  const msg = from >= 0 ? 'شروع اصلاح از مرحله‌ی «' + fromS.dname + '»' : (steps0.length ? 'شروع دوباره (همه‌ی مراحل): ' : 'دریافت و شروع کار: ') + wt.name + (designer ? ' · طراح: ' + designer.name : '');
  ops.push(db.prepare(`UPDATE labs SET st='making' WHERE id=?`).bind(l.id), bump(db));
  await db.batch(ops);
  const ops2 = []; await l2SaveCur(db, Object.assign({}, l, { st: 'making' }), d, ops2, { st: 'making', at: now, by: me.name, note: msg + (note ? ' — ' + note : ''), lab: 1 });
  await db.batch(ops2);
  await l2AutoScan(db, l.id);
  return { ok: true };
}
/* labStep: work on one step. Layers folded in run order (outer first): m40, m36, m30, m27, m26, lab8; then labStepCore (the base). */
async function labStep(db, req) {
  /* m40 (owner, 2026-11-17): steps only on my orders; referring others stays with reception */
  const me = await m40Me(db, req);
  if (me && !req._m40in) { if (String(req.op || '') === 'assign') return M40_NO; if (!(await m40Mine(db, me, req.lid))) return M40_NOT; req._m40in = 1; }
  /* m36 (owner, 2026-11-16): a step is done only by the person it was referred to; «back» / «assign»; after the step the referral moves on */
  await m36Mig(db);
  const op = String((req && req.op) || ''), s0 = await db.prepare('SELECT * FROM lab_step WHERE id=? AND lab=?').bind(String((req && req.sid) || ''), String((req && req.lid) || '')).first();
  if (op === 'back') return m36Back(db, req, s0);
  if (op === 'assign') return m36Assign(db, req, s0);
  if (s0 && (op === 'accept' || op === 'done' || op === 'quick')) {
    if (m36Fin(s0)) return { ok: false, error: 'مرحله‌ی «' + s0.dname + '» پذیرش ندارد؛ سفارش خودکار به «آماده‌ی خروج» می‌رود.' };
    if (!s0.asg) {
      const me = await l2Me(db, req);
      if (s0.st === 'acc' && m36Real(s0.acc_by)) await db.prepare('UPDATE lab_step SET asg=?, asg_name=? WHERE id=?').bind(s0.acc_by, s0.acc_name || '', s0.id).run();
      else if (s0.st === 'pend' && m36Real(me.id) && (me.recep || me.sup)) await db.prepare('UPDATE lab_step SET asg=?, asg_name=? WHERE id=?').bind(me.id, me.name || '', s0.id).run();
      else return { ok: false, error: 'این مرحله هنوز به کسی ارجاع نشده است؛ اول انجام‌دهنده را تعیین کنید.', needAsg: 1 };
    }
  }
  /* m30 (owner, 2026-11-14): (2) a reopened step of a «ارسال برای تست» department needs a NEW «ارسال جهت تست» before it can be completed */
  const lid = String((req && req.lid) || ''), sid = String((req && req.sid) || ''); /* op: the same String((req && req.op) || '') as above */
  try { if ((op === 'done' || op === 'quick') && lid && sid) { const l = await db.prepare('SELECT id, data, log FROM labs WHERE id=?').bind(lid).first(); const d = l ? (parse(l.data, {}) || {}) : {}, at = d.reop && d.reop[sid];
    if (at) { const s = await db.prepare('SELECT dept, dname, st FROM lab_step WHERE id=? AND lab=?').bind(sid, lid).first();
      if (s && (s.st === 'pend' || s.st === 'acc')) { const dp = ((await l2Defs(db)).depts || []).find(x => x.id === Number(s.dept));
        if (dp && dp.flags && dp.flags.test && !(parse(l.log, []) || []).some(g => g && /^ارسال جهت تست/.test(String(g.note || '')) && String(g.at || '') >= at)) return { ok: false, error: 'مرحله‌ی «' + (s.dname || dp.name) + '» دوباره باز شده است؛ پیش از تکمیل، «ارسال جهت تست» را دوباره ثبت کنید.' }; } } } } catch (e) { console.error('m30 labStep', e && e.message); }
  /* m26 (owner, 2026-11-13): (1) department «الزام ارسال برای تست»: the step cannot be completed before a «ارسال جهت تست» in its own turn */
  try { const op = String((req && req.op) || ''); if (op === 'done' || op === 'quick') { const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
    if (l) { const steps = await l2Steps(db, l.id), s = steps.find(x => x.id === String(req.sid || '')); if (s && (s.st === 'pend' || s.st === 'acc')) { const dp = ((await l2Defs(db)).depts || []).find(d => d.id === Number(s.dept));
      if (dp && dp.flags && dp.flags.test) { const since = l3Since(steps, s, l), lg = parse(l.log, []) || [];
        if (!lg.some(g => g && /^ارسال جهت تست/.test(String(g.note || '')) && String(g.at || '') >= since)) return { ok: false, error: 'دپارتمان «' + (s.dname || dp.name) + '» باید پیش از تکمیل «ارسال جهت تست» شود؛ اول از منوی سفارش «ارسال جهت تست» را ثبت کنید.' }; } } } } } catch (e) { console.error('m26 labStep', e && e.message); }
  /* lab8 (owner, 2026-11-04): the person and the step go to «نظارت» */
  const s8 = await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid || '')).first(); /* op: the same String(req.op || '') as above */
  const r = await labStepCore(db, req);
  if (r && r.ok && s8) { const s1 = (await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(s8.id).first()) || s8, o = { step: s8.dname, dept: String(s8.dept) };
    if (op === 'accept') { await l8Ev(db, req, s8.lab, 'accept', o); if (s1.st === 'done') await l8Ev(db, req, s8.lab, 'done', o); }
    else if (op === 'quick' || op === 'done') await l8Ev(db, req, s8.lab, 'done', Object.assign({ detail: tcut(req.text, 200) }, o));
    else if (op === 'assign') await l8Ev(db, req, s8.lab, 'assign', Object.assign({ detail: s1.asg_name ? 'ارجاع به ' + s1.asg_name : 'برداشتن ارجاع' }, o));
    else if (op === 'reopen') await l8Ev(db, req, s8.lab, 'reopen', Object.assign({ detail: tcut(req.text, 300) }, o));
    else if (op === 'skip') await l8Ev(db, req, s8.lab, 'skip', Object.assign({ detail: tcut(req.text, 300) }, o));
    else if (op === 'note') await l8Ev(db, req, s8.lab, 'note', Object.assign({ detail: tcut(req.text, 300) }, o));
    if (r.all) await l8Ev(db, req, s8.lab, 'alldone', { detail: 'همه‌ی مراحل انجام شد؛ آماده‌ی ارسال' }); }
  /* m27 (owner, 2026-11-13): an outsourced step comes back when it is completed */
  try { const op = String((req && req.op) || ''); if (r && r.ok && (op === 'done' || op === 'quick') && req.lid && req.sid) { const s = await db.prepare('SELECT st FROM lab_step WHERE id=?').bind(String(req.sid)).first(); if (s && s.st === 'done') { let by = ''; try { by = (await l2Me(db, req)).name || ''; } catch (e) { } await m27Back(db, req.lid, String(req.sid), by || 'لابراتوار', 1); } } } catch (e) { console.error('m27 labStep', e && e.message); }
  /* m30 (2): the time of the reopening is kept (labs.data.reop[<step>]) */
  try { if (r && r.ok && op === 'reopen' && lid && sid) { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(lid).first(); if (l) { const d = parse(l.data, {}) || {}; d.reop = d.reop && typeof d.reop === 'object' ? d.reop : {}; d.reop[sid] = nowIso(); const ks = Object.keys(d.reop); if (ks.length > 60) delete d.reop[ks[0]];
    await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } } } catch (e) { console.error('m30 reopen', e && e.message); }
  /* m36: after the step */
  if (r && r.ok && req && req.lid) {
    try { const cur = await m36After(db, req.lid, { next: (op === 'done' || op === 'quick' || op === 'accept') ? req.next : '' });
      if (cur && (op === 'done' || op === 'quick' || op === 'accept')) { if (cur.all && !r.all) await l8Ev(db, req, req.lid, 'alldone', { detail: 'همه‌ی مراحل انجام شد؛ آماده‌ی خروج' }); r.all = cur.all; } } catch (e) { console.error('m36 after step', e && e.message); }
  }
  return r;
}
/* the base step operation (used only by labStep) */
async function labStepCore(db, req) {
  const me = await l2Me(db, req);
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const steps = await l2Steps(db, l.id), s = steps.find(x => x.id === String(req.sid || '')); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
  const op = String(req.op || ''), text = tcut(req.text, 1000), now = nowIso(), d = parse(l.data, {}) || {}, ops = [];
  const defs = await l2Defs(db), dp = defs.depts.find(x => x.id === Number(s.dept)) || { flags: {} };
  if (!me.id) return { ok: false, error: 'برای کار روی مراحل با حساب شخصی خودتان وارد شوید.' };
  if (['done', 'cancel'].includes(l.st)) return { ok: false, error: 'این سفارش بسته شده است.' };
  let logE = null;
  if (op === 'accept' || op === 'done' || op === 'quick') {
    if (!l2CanWork(me, s)) return { ok: false, error: 'این مرحله در دپارتمان‌های شما نیست.' };
    let st = s.st, accBy = s.acc_by, accAt = s.acc_at;
    if (op === 'accept' || op === 'quick') {
      if (!l2Avail(steps, s, l.st)) return { ok: false, error: 'نوبت این مرحله نرسیده یا قبلاً پذیرش شده است.' };
      if (op === 'quick' && dp.flags.upload && !me.sup && !(await db.prepare('SELECT 1 x FROM lab_file WHERE lab=? AND uid=? AND done=1 AND del=0 AND at>=? LIMIT 1').bind(l.id, me.id, l3Since(steps, s, l)).first())) return { ok: false, error: 'برای تکمیل این مرحله باید فایل آن را بارگذاری کنید.', needFile: 1 };
      const ra = await db.prepare(`UPDATE lab_step SET st='acc', acc_by=?, acc_name=?, acc_at=? WHERE id=? AND st='pend'`).bind(me.id, me.name, now, s.id).run();
      if (!ra.meta || !ra.meta.changes) return { ok: false, error: 'این مرحله را همین الان شخص دیگری پذیرش کرد.' };
      if (!dp.flags.single && op !== 'quick') { const o2 = []; await l2SaveCur(db, l, d, o2); o2.push(bump(db)); await db.batch(o2); return { ok: true }; }
      st = 'acc'; accBy = me.id; accAt = now;
    }
    if (st !== 'acc') return { ok: false, error: 'اول مرحله را پذیرش کنید.' };
    if (accBy !== me.id && !me.sup) return { ok: false, error: 'این مرحله را شخص دیگری پذیرش کرده است.' };
    if (dp.flags.upload && !me.sup) { const f = await db.prepare('SELECT 1 x FROM lab_file WHERE lab=? AND uid=? AND done=1 AND del=0 AND at>=? LIMIT 1').bind(l.id, me.id, op === 'quick' ? l3Since(steps, s, l) : (accAt || now)).first(); if (!f) { if (ops.length) await db.batch(ops); return { ok: false, error: 'برای تکمیل این مرحله باید فایل آن را بارگذاری کنید.', needFile: 1 }; } }
    ops.push(db.prepare(`UPDATE lab_step SET st='done', done_by=?, done_name=?, done_at=?, note=COALESCE(NULLIF(?,''),note) WHERE id=?`).bind(me.id, me.name, now, text, s.id));
    await db.batch(ops); const o2 = []; const cur = await l2SaveCur(db, l, d, o2, null);
    if (cur.all) { const lg = parse(l.log, []) || []; lg.push({ st: '', at: now, by: me.name, note: 'همه‌ی مراحل ساخت انجام شد؛ آماده‌ی ارسال', lab: 1 }); o2.push(db.prepare('UPDATE labs SET log=? WHERE id=?').bind(JSON.stringify(lg.slice(-80)), l.id)); }
    o2.push(bump(db)); await db.batch(o2); return { ok: true, all: cur.all };
  }
  if (op === 'note') { if (!me.sup && !l2CanWork(me, s)) return { ok: false, error: 'این مرحله در دپارتمان‌های شما نیست.' }; if (!text) return { ok: false, error: 'متن یادداشت را بنویسید.' };
    ops.push(db.prepare('UPDATE lab_step SET note=? WHERE id=?').bind(text, s.id)); await db.batch(ops); const o2 = []; await l2SaveCur(db, l, d, o2); await db.batch(o2); return { ok: true }; }
  if (!me.sup) return { ok: false, error: 'این کار فقط با حساب سرپرست لابراتوار ممکن است.' };
  if (op === 'assign') {
    let id = String(req.uid || ''), name = '';
    if (id) { const u = defs.staff.find(x => x.id === id); if (!u) return { ok: false, error: 'کارمند پیدا نشد.' }; name = u.name; }
    ops.push(db.prepare('UPDATE lab_step SET asg=?, asg_name=? WHERE id=?').bind(id || null, name || null, s.id));
    if (/طراح|design|cad/i.test(s.dname)) { if (id) d.designer = { id, name }; else delete d.designer; }
    logE = { st: '', at: now, by: me.name, note: id ? `ارجاع مرحله‌ی «${s.dname}» به ${name}` : `برداشتن ارجاع مرحله‌ی «${s.dname}»`, lab: 1 };
  } else if (op === 'reopen') {
    if (l.st !== 'making') return { ok: false, error: 'فقط در حال ساخت ممکن است.' };
    if (s.st === 'pend') return { ok: false, error: 'این مرحله هنوز انجام نشده.' };
    if (!text) return { ok: false, error: 'دلیل برگشت را بنویسید.' };
    ops.push(await l2Ret(db, l, 'refresh', steps, s, text, me.name));
    steps.filter(x => x.idx >= s.idx && (x.part || '') === (s.part || '')).forEach(x => ops.push(db.prepare(`UPDATE lab_step SET st='pend', acc_by=NULL, acc_name=NULL, acc_at=NULL, done_by=NULL, done_name=NULL, done_at=NULL WHERE id=?`).bind(x.id)));
    d.rets = (Number(d.rets) || 0) + 1;
    logE = { st: '', at: now, by: me.name, note: `برگشت به مرحله‌ی «${s.dname}»: ${text}`, lab: 1 };
  } else if (op === 'skip') {
    if (s.st === 'done' || s.st === 'skip') return { ok: false, error: 'این مرحله بسته است.' };
    ops.push(db.prepare(`UPDATE lab_step SET st='skip', done_by=?, done_name=?, done_at=?, note=COALESCE(NULLIF(?,''),note) WHERE id=?`).bind(me.id, me.name, now, text, s.id));
    logE = { st: '', at: now, by: me.name, note: `رد شدن از مرحله‌ی «${s.dname}»` + (text ? ': ' + text : ''), lab: 1 };
  } else return { ok: false, error: 'درخواست نامعتبر' };
  await db.batch(ops); const o2 = []; await l2SaveCur(db, l, d, o2, logE); o2.push(bump(db)); await db.batch(o2);
  return { ok: true };
}
async function labOrder(db, req, role) {
  /* m40: a plain lab employee opens only an order referred to him, without the customer account and money */
  const me = role === 'lab' ? await m40Me(db, req) : null;
  if (me && !(await m40Mine(db, me, req.lid))) return M40_NOT;
  const r = await labOrderCore(db, req, role);
  /* m23: paused prosthesis → flag on the open order (computed, never stored) */
  try { if (r && r.ok && r.order) m23Mark(await m23Paused(db), r.order); } catch (e) { console.error('m23 labOrder', e && e.message); }
  if (me && r && r.ok && r.order) { r.order.data = m40Data(r.order.data); r.order.log = m40Log(r.order.log); r.m40 = 1; }
  return r;
}
/* one order with its steps, files and returns; used only by labOrder */
async function labOrderCore(db, req, role) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const p = await getRow(db, l.plan), h = p ? (parse(p.data, {}) || {}).h || {} : {}, pr = p ? parse(p.pros, {}) || {} : {};
  const [steps, files, rets] = await Promise.all([l2Steps(db, l.id), db.prepare('SELECT id, kind, name, size, gz, n, done, by, uid, role, at FROM lab_file WHERE lab=? AND del=0 ORDER BY at').bind(l.id).all(), db.prepare('SELECT * FROM lab_ret WHERE lab=? ORDER BY at DESC').bind(l.id).all()]);
  return { ok: true, order: { id: l.id, no: l.no, plan: l.plan, name: l.name, st: l.st, due: l.due, created: l.created, upd: l.upd, data: parse(l.data, {}) || {}, log: parse(l.log, []) || [], age: h.age || '', doc: h.doc || '', ptype: pr.type ? pr2Type(pr) : '', arcMsg: p ? a10LabMsg(p) : [] }, /* arc10 */
    steps, files: files.results, rets: rets.results, me: role === 'lab' ? await l2Me(db, req) : null };
}
/* up2: intraoral scans kept in the patient file (lab_file rows with lab='' + plan), listed, attached to a lab order without a new upload */
const UP2_EXT = /\.(stl|ply|obj|zip|rar|7z|dcm|3oxz|constructioninfo)$/i;
async function labFile(db, req, role) {
  /* m40: a plain lab employee reaches only the files of an order referred to him */
  const me40 = role === 'lab' ? await m40Me(db, req) : null;
  if (me40) { let lid = String(req.lid || ''); if (!lid && req.fid) { const f = await db.prepare('SELECT lab FROM lab_file WHERE id=?').bind(String(req.fid)).first(); lid = f ? f.lab : ''; }
    if (!(await m40Mine(db, me40, lid))) return M40_NOT; }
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
    const me = await l2Me(db, req), who = me.name || ROLE_LBL_S[role] || role, id = uuid();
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
    try { await l2AutoScan(db, l.id); } catch (e) { }
    return { ok: true, id };
  }
  /* lab8: keep the extension when a long name is cut; file upload / delete go to «نظارت» */
  if (op === 'begin') req = Object.assign({}, req, { name: l8FName(req.name) });
  const f0 = op === 'del' || op === 'chunk' ? await db.prepare('SELECT * FROM lab_file WHERE id=?').bind(String(req.fid || '')).first() : null;
  const r = await labFileCore(db, req, role);
  if (r && r.ok) {
    if (op === 'chunk' && r.done && f0 && !f0.done) await l8Ev(db, req, f0.lab, 'fileUp', { detail: f0.name + ' (' + Math.round((f0.size || 0) / 1024) + ' KB)' });
    if (op === 'del' && f0) await l8Ev(db, req, f0.lab, 'fileDel', { detail: f0.name });
  }
  return r;
}
/* the files of an order: begin, chunk, get, del; used only by labFile */
async function labFileCore(db, req, role) {
  const op = String(req.op || ''), me = await l2Me(db, req), who = me.name || ROLE_LBL_S[role] || role;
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
    if (c.c >= f.n) { await db.batch([db.prepare('UPDATE lab_file SET done=1, at=? WHERE id=?').bind(nowIso(), f.id), lbump(db)]); if (f.role !== 'lab') await l2AutoScan(db, f.lab); return { ok: true, done: 1 }; }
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
const ROLE_LBL_S = { staff: 'منشی', doctor: 'پزشک طرح درمان', consultant: 'مشاور', surgery: 'پزشک', lab: 'لابراتوار', manager: 'مدیر' };
async function labDefs(db, req, role) {
  /* m40: a plain lab employee reads the definitions (names only, needed for department names and choosing the next person) and changes nothing */
  const me = role === 'lab' ? await m40Me(db, req) : null;
  if (me && String(req.op || 'get') !== 'get') return M40_NO;
  /* m36: lab data migration first */
  if (role === 'lab' || role === 'manager') await m36Mig(db);
  const r = await labDefsCore(db, req, role);
  if (me && r && r.ok) { for (const k of Object.keys(r)) if (/^(plist|plists|acct|accts|price|prices|inv|ledger|set)$/.test(k)) delete r[k];
    if (Array.isArray(r.staff)) r.staff = r.staff.map(s => ({ id: s.id, name: s.name, active: s.active, depts: s.depts, sup: s.sup, recep: s.recep, designer: s.designer })); r.m40 = 1; }
  return r;
}
/* departments, processes, work types and staff: get and edit; used only by labDefs */
async function labDefsCore(db, req, role) {
  const op = String(req.op || 'get');
  if (op === 'get') { const D = await l2Defs(db); const out = Object.assign({ ok: true }, D); if (role !== 'lab' && role !== 'manager') out.staff = D.staff.filter(s => s.active).map(s => ({ id: s.id, name: s.name })); return out; }
  const me = await l2Me(db, req); if (!(role === 'manager' || (role === 'lab' && me.sup))) return { ok: false, error: 'تعریف‌ها را سرپرست لابراتوار یا مدیر تغییر می‌دهد.' };
  const x = req.x || {}, act = x.active === false || x.active === 0 ? 0 : 1, name = tcut(x.name, 120);
  const D = await l2Defs(db);
  if (op === 'dept') {
    if (name.length < 2) return { ok: false, error: 'نام را بنویسید.' };
    const fl = {}, F = x.flags || {}; if (F.upload) fl.upload = 1; if (F.single) fl.single = 1; if (F.test) fl.test = 1; { const m26d = tcut(String(F.desc || '').trim(), 300); if (m26d) fl.desc = m26d; } for (const k of ['acceptMin', 'acceptDay', 'doneMin', 'doneDay']) { const v = Math.max(0, Math.min(9999, Number(F[k]) || 0)); if (v) fl[k] = v; }
    let id = Number(x.id) || 0;
    if (id && D.depts.some(d => d.id === id)) await db.batch([db.prepare('UPDATE lab_dept SET name=?, flags=?, active=?, sort=? WHERE id=?').bind(name, JSON.stringify(fl), act, Number(x.sort) || 0, id), db.prepare('UPDATE lab_step SET dname=? WHERE dept=? AND st IN (\'pend\',\'acc\')').bind(name, id)]);
    else { id = Math.max(100, ...D.depts.map(d => d.id)) + 1; await db.prepare('INSERT INTO lab_dept (id,name,flags,active,sort) VALUES (?,?,?,?,?)').bind(id, name, JSON.stringify(fl), act, Number(x.sort) || D.depts.length + 1).run(); }
    await l2bump(db).run(); return { ok: true, id };
  }
  if (op === 'proc') {
    if (name.length < 2) return { ok: false, error: 'نام را بنویسید.' };
    const steps = (Array.isArray(x.steps) ? x.steps : []).slice(0, 40).map(s => ({ d: Number(s.d), g: Math.max(0, Math.min(20, Number(s.g) || 0)) })).filter(s => D.depts.some(d => d.id === s.d));
    if (!steps.length) return { ok: false, error: 'دست‌کم یک مرحله بگذارید.' };
    let id = Number(x.id) || 0;
    if (id && D.procs.some(p => p.id === id)) await db.prepare('UPDATE lab_proc SET name=?, steps=?, active=? WHERE id=?').bind(name, JSON.stringify(steps), act, id).run();
    else { id = Math.max(1000, ...D.procs.map(p => p.id)) + 1; await db.prepare('INSERT INTO lab_proc (id,name,steps,active) VALUES (?,?,?,?)').bind(id, name, JSON.stringify(steps), act).run(); }
    await l2bump(db).run(); return { ok: true, id };
  }
  if (op === 'wt') {
    if (name.length < 2) return { ok: false, error: 'نام را بنویسید.' };
    const proc = x.proc && D.procs.some(p => p.id === Number(x.proc)) ? Number(x.proc) : null;
    let id = Number(x.id) || 0;
    if (id && D.wts.some(w => w.id === id)) await db.prepare('UPDATE lab_wt SET name=?, proc=?, active=?, sort=? WHERE id=?').bind(name, proc, act, Number(x.sort) || 0, id).run();
    else { id = Math.max(1000, ...D.wts.map(w => w.id)) + 1; await db.prepare('INSERT INTO lab_wt (id,name,proc,active,sort) VALUES (?,?,?,?,?)').bind(id, name, proc, act, Number(x.sort) || D.wts.length + 1).run(); }
    await l2bump(db).run(); return { ok: true, id };
  }
  if (op === 'colors') { const c = (Array.isArray(x.colors) ? x.colors : []).map(v => tcut(v, 12)).filter(Boolean).slice(0, 80); await db.batch([kvSet(db, 'l2colors', JSON.stringify(c)), l2bump(db)]); return { ok: true }; }
  return { ok: false, error: 'درخواست نامعتبر' };
}
async function labRet(db, req) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await m40Me(db, req)) return M40_NO;
  const from = isDay(req.from) ? req.from : addDays(-90), to = isDay(req.to) ? req.to : tehranDay();
  const { results } = await db.prepare('SELECT * FROM lab_ret WHERE day>=? AND day<=? ORDER BY at DESC LIMIT 1000').bind(from, to).all();
  return { ok: true, from, to, items: results };
}
/* steps of the open orders, for the lab workbench */
async function l2ListSteps(db, items) {
  const ids = items.filter(x => !['done', 'cancel'].includes(x.st)).map(x => x.id), S = {};
  for (let i = 0; i < ids.length; i += 90) { const ch = ids.slice(i, i + 90);
    (await db.prepare(`SELECT id, lab, idx, dept, dname, grp, st, asg, asg_name, acc_by, acc_name, acc_at, done_at, done_name, part, dc FROM lab_step WHERE lab IN (${ch.map(() => '?').join(',')}) ORDER BY idx`).bind(...ch).all()).results.forEach(s => (S[s.lab] = S[s.lab] || []).push(s)); }
  items.forEach(x => { x.steps = S[x.id] || []; });
}

/* ---------- pref: reception refers a patient to the prosthesis doctor (today) ---------- */
let L3_READY = false;
async function l3Init(db) { if (L3_READY) return; try { await db.prepare('ALTER TABLE plans ADD COLUMN pref TEXT').run(); } catch (e) { } L3_READY = true; }
async function l3Prefs(db, td) {
  await l3Init(db);
  const { results } = await db.prepare(`SELECT id, name, pref, pros FROM plans WHERE pref IS NOT NULL AND pref<>'' AND json_valid(pref) AND json_extract(pref,'$.day')=?`).bind(td || tehranDay()).all();
  return results.map(r => { const p = parse(r.pref, {}) || {}, pr = parse(r.pros, null); return { id: r.id, name: r.name || '', at: p.at || '', by: p.by || '', aid: p.aid || '', kind: p.kind || '', stage: pr ? pr.stage || '' : '' }; }).sort((a, b) => String(a.at).localeCompare(String(b.at)));
}