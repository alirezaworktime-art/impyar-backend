/* ---------- m36 (owner, 2026-11-16): lab flow by referral — a step is done only by the person it was referred to; reception refers, the person finishes and
   hands it to the next person, or sends it back to reception with a reason. «QC» and «مجوز خروج» leave every process; «ارسال کار نهایی» has no acceptance:
   the order goes straight to «آماده‌ی خروج». New-work form for another clinic: nothing required. Photo kinds for the work order. ---------- */
const M36_FIN = /ارسال\s*کار\s*نهایی/, M36_DROP = /^\s*qc\s*$|مجوز\s*خروج/i;
const m36Fin = s => M36_FIN.test(String((s && (s.dname || s.name)) || ''));
const m36Real = id => !!id && id !== 'shared' && id !== 'system';
{ const i = L4_RS_STEPS.indexOf(42); if (i >= 0) L4_RS_STEPS.splice(i, 1); }
for (const k of ['ophoto', 'pphoto']) if (!L2_FK.includes(k)) L2_FK.push(k);
let M36_MIG = false;
/* after any change of the steps of one order: «ارسال کار نهایی» closes itself, a waiting step with exactly one person in its department goes to that person */
async function m36After(db, lid, o) {
  o = o || {};
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(lid || '')).first(); if (!l || l.st !== 'making') return null;
  const d = parse(l.data, {}) || {}, defs = await l2Defs(db), now = nowIso(), noauto = Array.isArray(d.noauto) ? d.noauto : [];
  let nextUsed = false, finDone = false;
  for (let k = 0; k < 12; k++) {
    const steps = await l2Steps(db, l.id), av = steps.filter(s => s.st === 'pend' && l2Avail(steps, s, 'making'));
    const fin = av.filter(m36Fin);
    if (fin.length) { await db.batch(fin.map(s => db.prepare(`UPDATE lab_step SET st='done', done_by='system', done_name='سامانه', done_at=?, note=COALESCE(note,'بدون پذیرش') WHERE id=? AND st='pend'`).bind(now, s.id))); finDone = true; continue; }
    const ops = [], act = defs.staff.filter(x => x.active), inDept = (u, s) => (u.depts || []).map(Number).includes(Number(s.dept)), put = (s, u) => { ops.push(db.prepare(`UPDATE lab_step SET asg=?, asg_name=? WHERE id=? AND (asg IS NULL OR asg='')`).bind(u.id, u.name, s.id)); s.asg = u.id; };
    /* a waiting step whose person is no longer an active employee goes back to «منتظر ارجاع» */
    for (const s of av) if (s.asg && !act.some(x => x.id === s.asg)) { await db.prepare('UPDATE lab_step SET asg=NULL, asg_name=NULL WHERE id=?').bind(s.id).run(); s.asg = null; }
    const free = () => av.filter(s => !s.asg && !noauto.includes(s.id));
    const nu = o.next && !nextUsed ? act.find(x => x.id === String(o.next)) : null;
    /* the chosen next person: first a step of his own department, otherwise (after the single-person departments) the first step left */
    if (nu) { const s = free().find(x => inDept(nu, x)); if (s) { put(s, nu); nextUsed = true; } }
    for (const s of free()) { const C = act.filter(x => inDept(x, s)); if (C.length === 1) put(s, C[0]); }
    if (nu && !nextUsed) { const s = free()[0]; if (s) { put(s, nu); nextUsed = true; } }
    if (ops.length) await db.batch(ops);
    break;
  }
  const o2 = [], cur = await l2SaveCur(db, l, d, o2, finDone ? { st: '', at: now, by: 'سامانه', note: 'ساخت تمام شد؛ سفارش در «آماده‌ی خروج» است', lab: 1 } : null); o2.push(bump(db)); await db.batch(o2);
  return cur;
}
/* one-time: «QC» and «مجوز خروج» out of every process; their open steps in running orders are passed */
async function m36Mig(db) {
  if (M36_MIG) return; M36_MIG = true;
  try {
    try { await lab4Init(db); } catch (e) { }
    if (await kvGet(db, 'm36:mig')) return;
    const D = (await db.prepare('SELECT id, name FROM lab_dept').all()).results.filter(x => M36_DROP.test(String(x.name || ''))).map(x => Number(x.id)).filter(Number.isFinite), now = nowIso(), ops = [];
    let open = [];
    if (D.length) {
      const IN = D.join(',');
      for (const p of (await db.prepare('SELECT id, steps FROM lab_proc').all()).results) { const st = parse(p.steps, []) || [], nx = st.filter(s => !D.includes(Number(s.d))); if (nx.length !== st.length) ops.push(db.prepare('UPDATE lab_proc SET steps=? WHERE id=?').bind(JSON.stringify(nx), p.id)); }
      ops.push(db.prepare(`UPDATE lab_dept SET active=0 WHERE id IN (${IN})`));
      open = (await db.prepare(`SELECT DISTINCT s.lab FROM lab_step s JOIN labs l ON l.id=s.lab WHERE s.dept IN (${IN}) AND s.st IN ('pend','acc') AND l.st IN ('new','recv','making','redo')`).all()).results.map(r => r.lab);
      ops.push(db.prepare(`UPDATE lab_step SET st='skip', done_by='system', done_name='سامانه', done_at=?, note='این مرحله از پروسه‌ها حذف شد' WHERE dept IN (${IN}) AND st IN ('pend','acc') AND lab IN (SELECT id FROM labs WHERE st IN ('new','recv','making','redo'))`).bind(now));
    }
    ops.push(kvSet(db, 'm36:mig', now), kvSet(db, 'l2ver', String(Date.now())));
    for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
    for (const lid of open) { try { await m36After(db, lid, {}); } catch (e) { console.error('m36 mig after', e && e.message); } }
  } catch (e) { M36_MIG = false; console.error('m36 mig', e && e.message); }
}
/* the person sends the step back to reception with a reason */
async function m36Back(db, req, s) {
  const me = await l2Me(db, req); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(s.lab)).first(); if (!l || l.st !== 'making') return { ok: false, error: 'فقط برای کار در حال ساخت.' };
  if (!me.id) return { ok: false, error: 'برای کار روی مراحل با حساب شخصی خودتان وارد شوید.' };
  const text = tcut(req.text, 500); if (String(text).trim().length < 2) return { ok: false, error: 'دلیل برگشت را بنویسید.' };
  if (!(me.sup || s.asg === me.id || s.acc_by === me.id)) return { ok: false, error: 'این مرحله به شما ارجاع نشده است.' };
  const steps = await l2Steps(db, l.id); if (!(s.st === 'acc' || (s.st === 'pend' && l2Avail(steps, s, l.st)))) return { ok: false, error: 'فقط مرحله‌ای که در نوبت یا در حال انجام است برمی‌گردد.' };
  const d = parse(l.data, {}) || {}, now = nowIso(), from = s.asg_name || s.acc_name || me.name;
  await db.prepare(`UPDATE lab_step SET st='pend', acc_by=NULL, acc_name=NULL, acc_at=NULL, asg=NULL, asg_name=NULL WHERE id=?`).bind(s.id).run();
  d.noauto = [...new Set((Array.isArray(d.noauto) ? d.noauto : []).concat([s.id]))].slice(-20);
  d.back = { sid: s.id, dname: s.dname, from, by: me.name, at: now, text };
  d.backs = (Array.isArray(d.backs) ? d.backs : []).concat([d.back]).slice(-10);
  const o2 = []; await l2SaveCur(db, l, d, o2, { st: '', at: now, by: me.name, note: `برگشت «${s.dname}» به پذیرش از ${from}: ${text}`, lab: 1 }); o2.push(bump(db)); await db.batch(o2);
  await l8Ev(db, req, l.id, 'reopen', { step: s.dname, dept: String(s.dept), detail: 'برگشت به پذیرش از ' + from + ': ' + text });
  return { ok: true };
}
/* referral of a step to a person: reception or the supervisor */
async function m36Assign(db, req, s) {
  const me = await l2Me(db, req); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
  if (!me.sup && !me.recep) return { ok: false, error: 'ارجاع با حساب پذیرش یا سرپرست لابراتوار است.' };
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(s.lab)).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  if (['done', 'cancel'].includes(l.st)) return { ok: false, error: 'این سفارش بسته شده است.' };
  if (s.st === 'done' || s.st === 'skip') return { ok: false, error: 'این مرحله بسته است.' };
  if (m36Fin(s)) return { ok: false, error: 'مرحله‌ی «' + s.dname + '» ارجاع ندارد؛ سفارش خودکار به «آماده‌ی خروج» می‌رود.' };
  const defs = await l2Defs(db), id = String(req.uid || ''); let name = '';
  if (id) { const u = defs.staff.find(x => x.id === id && x.active); if (!u) return { ok: false, error: 'کارمند پیدا نشد.' }; name = u.name; }
  const d = parse(l.data, {}) || {}, now = nowIso();
  if (s.st === 'acc' && id !== (s.acc_by || '')) await db.prepare(`UPDATE lab_step SET st='pend', acc_by=NULL, acc_name=NULL, acc_at=NULL, asg=?, asg_name=? WHERE id=?`).bind(id || null, name || null, s.id).run();
  else await db.prepare('UPDATE lab_step SET asg=?, asg_name=? WHERE id=?').bind(id || null, name || null, s.id).run();
  if (/طراح|design|cad/i.test(String(s.dname || ''))) { if (id) d.designer = { id, name }; else delete d.designer; }
  if (Array.isArray(d.noauto)) d.noauto = id ? d.noauto.filter(x => x !== s.id) : [...new Set(d.noauto.concat([s.id]))].slice(-20); else if (!id) d.noauto = [s.id];
  if (id && d.back && d.back.sid === s.id) delete d.back;
  const o2 = []; await l2SaveCur(db, l, d, o2, { st: '', at: now, by: me.name, note: id ? `ارجاع مرحله‌ی «${s.dname}» به ${name}` : `برداشتن ارجاع مرحله‌ی «${s.dname}»`, lab: 1 }); o2.push(bump(db)); await db.batch(o2);
  await l8Ev(db, req, l.id, 'assign', { step: s.dname, dept: String(s.dept), detail: id ? 'ارجاع به ' + name : 'برداشتن ارجاع' });
  return { ok: true };
}
{ const _s = labStep; labStep = async function (db, req) {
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
  const r = await _s.apply(this, arguments);
  if (r && r.ok && req && req.lid) {
    try { const cur = await m36After(db, req.lid, { next: (op === 'done' || op === 'quick' || op === 'accept') ? req.next : '' });
      if (cur && (op === 'done' || op === 'quick' || op === 'accept')) { if (cur.all && !r.all) await l8Ev(db, req, req.lid, 'alldone', { detail: 'همه‌ی مراحل انجام شد؛ آماده‌ی خروج' }); r.all = cur.all; } } catch (e) { console.error('m36 after step', e && e.message); }
  }
  return r; }; }
{ const _l = lab5; lab5 = async function (db, req, role) {
  const op = String((req && req.op) || '');
  if (role === 'lab' && req && req.lid && !L8_RO[op]) {
    await m36Mig(db);
    if (op === 'acceptFor') {
      if (!req.uid) return { ok: false, error: 'انجام‌دهنده را انتخاب کنید.' };
      const s = await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid || '')).first(); if (s && m36Fin(s)) return { ok: false, error: 'مرحله‌ی «' + s.dname + '» پذیرش ندارد؛ سفارش خودکار به «آماده‌ی خروج» می‌رود.' };
    }
    if (op === 'finishAll') {
      const F = (await l2Defs(db)).staff.filter(x => x.active), l9 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid)).first(), na = (parse(l9 && l9.data, {}) || {}).noauto || [], one = s => !na.includes(s.id) && F.filter(x => (x.depts || []).map(Number).includes(Number(s.dept))).length === 1;
      const bad = (await l2Steps(db, String(req.lid))).filter(s => !l2Done(s) && !m36Fin(s) && !s.asg && !m36Real(s.acc_by) && !one(s));
      if (bad.length) return { ok: false, error: 'این مرحله‌ها هنوز به کسی ارجاع نشده‌اند: ' + bad.map(s => '«' + s.dname + '»').join('، '), needAsg: 1 };
    }
  }
  const r = await _l.apply(this, arguments);
  if (role === 'lab' && r && r.ok && req && req.lid && !L8_RO[op]) {
    try { const cur = await m36After(db, req.lid, { next: op === 'perf' ? req.next : '' }); if (cur && (op === 'perf' || op === 'finishAll') && r.all !== undefined || (cur && op === 'perf')) r.all = cur.all; } catch (e) { console.error('m36 after lab5', e && e.message); }
  }
  return r; }; }
{ const _s = lab4Start; lab4Start = async function (db, req) {
  try { const fromSet = req.from !== undefined && req.from !== '' && req.from !== null;
    if (!req.wt && !req.proc && !fromSet && !(Array.isArray(req.parts) && req.parts.length)) { const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(), f = l ? (parse(l.data, {}) || {}).for : '', m = parse(await kvGet(db, 'm36:stwt'), {}) || {};
      if (f && m[f]) { await l2Init(db); const w = (await l2Defs(db)).wts.find(x => x.id === Number(m[f]) && x.active); if (w) req = Object.assign({}, req, { wt: w.id }); } } } catch (e) { }
  return _s.call(this, db, req); }; }
{ const _s = labStart; labStart = async function (db, req) {
  await m36Mig(db);
  const l0 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String((req && req.lid) || '')).first();
  const r = await _s.apply(this, arguments);
  if (r && r.ok) {
    try { const from = req.from !== undefined && req.from !== '' && req.from !== null && Number(req.from) >= 0, f = l0 ? (parse(l0.data, {}) || {}).for : '';
      if (!from && req.wt && f && !(Array.isArray(req.parts) && req.parts.length)) { const m = parse(await kvGet(db, 'm36:stwt'), {}) || {}; if (String(m[f]) !== String(Number(req.wt))) { m[f] = Number(req.wt); await db.batch([kvSet(db, 'm36:stwt', JSON.stringify(m))]); } }
      await m36After(db, req.lid, { next: req.asg }); } catch (e) { console.error('m36 after start', e && e.message); }
  }
  return r; }; }
{ const _l = labList; labList = async function (db, ver, role) {
  if (role === 'lab') await m36Mig(db);
  const r = await _l.apply(this, arguments);
  if (r && r.ok && role === 'lab') { try { r.m36 = { stwt: parse(await kvGet(db, 'm36:stwt'), {}) || {} }; } catch (e) { } }
  return r; }; }
{ const _d = labDefs; labDefs = async function (db, req, role) { if (role === 'lab' || role === 'manager') await m36Mig(db); return _d.apply(this, arguments); }; }
{ const _s = labSet; labSet = async function (db, req, role) {
  const r = await _s.apply(this, arguments);
  if (r && r.ok && role === 'lab' && req && req.st === 'ready') { try { const me = await l2Me(db, req); await db.prepare(`UPDATE lab_step SET done_by=?, done_name=?, done_at=? WHERE lab=? AND done_by='system' AND st='done' AND note='بدون پذیرش'`).bind(me.id || 'shared', me.name || 'لابراتوار', nowIso(), String(req.lid || '')).run(); } catch (e) { } }
  return r; }; }
/* new work for another clinic: nothing is required */
{ const _e = l8OrdErr; l8OrdErr = function (o) { if (o && o._m36free) { const f = l8OrdF(o); return f.implant.length > 1 ? _e.apply(this, arguments) : ''; } return _e.apply(this, arguments); }; }
{ const _n = lab4New; lab4New = async function (db, req) {
  if (req && !req.id) {
    const o = Object.assign({}, req.order || {}, { _m36free: 1 });
    if (!L4_FOR.includes(String(o.for || ''))) o.for = 'tryin';
    if (!(Array.isArray(o.teeth) && o.teeth.length) && !String(o.note || '').trim()) o.note = 'بدون توضیح';
    req = Object.assign({}, req, { order: o, name: tcut(req.name, 80) || 'بدون نام', clinic: tcut(req.clinic, 80) || 'نامشخص' });
  }
  return _n.call(this, db, req); }; }
/* an employee who is switched off no longer holds waiting steps */
{ const _u = userSave; userSave = async function (db, req) {
  const r = await _u.apply(this, arguments);
  try { const u = (req && req.u) || {}; if (r && r.ok && u.id && u.role === 'lab' && (u.active === false || u.active === 0)) {
    const x = await db.prepare(`UPDATE lab_step SET asg=NULL, asg_name=NULL WHERE asg=? AND st='pend' AND lab IN (SELECT id FROM labs WHERE st IN ('new','recv','making','redo'))`).bind(String(u.id)).run();
    if (x.meta && x.meta.changes) await db.batch([lbump(db), bump(db)]); } } catch (e) { console.error('m36 userSave', e && e.message); }
  return r; }; }
