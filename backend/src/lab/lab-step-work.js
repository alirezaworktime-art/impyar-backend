/* labStep: work on one step: checks, the operation (runLabStepOp), then events, outsourcing, reopen time and referral */
async function labStep(db, req) {
  /* m40 (owner, 2026-11-17): steps only on my orders; referring others stays with reception */
  const me = await getPlainLabEmployee(db, req);
  if (me && !req._m40in) { if (String(req.op || '') === 'assign') return M40_NO; if (!(await isLabOrderReferredTo(db, me, req.lid))) return M40_NOT; req._m40in = 1; }
  /* m36 (owner, 2026-11-16): a step is done only by the person it was referred to; «back» / «assign» */
  await removeLabQcSteps(db);
  const op = String((req && req.op) || ''), s0 = await db.prepare('SELECT * FROM lab_step WHERE id=? AND lab=?').bind(String((req && req.sid) || ''), String((req && req.lid) || '')).first();
  if (op === 'back') return returnLabStepToReception(db, req, s0);
  if (op === 'assign') return assignLabStep(db, req, s0);
  if (s0 && (op === 'accept' || op === 'done' || op === 'quick')) {
    if (isFinalDeliveryStep(s0)) return { ok: false, error: 'مرحله‌ی «' + s0.dname + '» پذیرش ندارد؛ سفارش خودکار به «آماده‌ی خروج» می‌رود.' };
    if (!s0.asg) {
      const me = await getLabActor(db, req);
      if (s0.st === 'acc' && isPersonalUserId(s0.acc_by)) await db.prepare('UPDATE lab_step SET asg=?, asg_name=? WHERE id=?').bind(s0.acc_by, s0.acc_name || '', s0.id).run();
      else if (s0.st === 'pend' && isPersonalUserId(me.id) && (me.recep || me.sup)) await db.prepare('UPDATE lab_step SET asg=?, asg_name=? WHERE id=?').bind(me.id, me.name || '', s0.id).run();
      else return { ok: false, error: 'این مرحله هنوز به کسی ارجاع نشده است؛ اول انجام‌دهنده را تعیین کنید.', needAsg: 1 };
    }
  }
  /* m30 (owner, 2026-11-14): a reopened step of a «ارسال برای تست» department needs a NEW «ارسال جهت تست» before it can be completed */
  const lid = String((req && req.lid) || ''), sid = String((req && req.sid) || ''); /* op: the same String((req && req.op) || '') as above */
  try { if ((op === 'done' || op === 'quick') && lid && sid) { const l = await db.prepare('SELECT id, data, log FROM labs WHERE id=?').bind(lid).first(); const d = l ? (parse(l.data, {}) || {}) : {}, at = d.reop && d.reop[sid];
    if (at) { const s = await db.prepare('SELECT dept, dname, st FROM lab_step WHERE id=? AND lab=?').bind(sid, lid).first();
      if (s && (s.st === 'pend' || s.st === 'acc')) { const dp = ((await loadLabDefinitions(db)).depts || []).find(x => x.id === Number(s.dept));
        if (dp && dp.flags && dp.flags.test && !(parse(l.log, []) || []).some(g => g && /^ارسال جهت تست/.test(String(g.note || '')) && String(g.at || '') >= at)) return { ok: false, error: 'مرحله‌ی «' + (s.dname || dp.name) + '» دوباره باز شده است؛ پیش از تکمیل، «ارسال جهت تست» را دوباره ثبت کنید.' }; } } } } catch (e) { console.error('m30 labStep', e && e.message); }
  /* m26 (owner, 2026-11-13): department «الزام ارسال برای تست»: the step cannot be completed before a «ارسال جهت تست» in its own turn */
  try { const op = String((req && req.op) || ''); if (op === 'done' || op === 'quick') { const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
    if (l) { const steps = await listLabSteps(db, l.id), s = steps.find(x => x.id === String(req.sid || '')); if (s && (s.st === 'pend' || s.st === 'acc')) { const dp = ((await loadLabDefinitions(db)).depts || []).find(d => d.id === Number(s.dept));
      if (dp && dp.flags && dp.flags.test) { const since = getStepWaitingSince(steps, s, l), lg = parse(l.log, []) || [];
        if (!lg.some(g => g && /^ارسال جهت تست/.test(String(g.note || '')) && String(g.at || '') >= since)) return { ok: false, error: 'دپارتمان «' + (s.dname || dp.name) + '» باید پیش از تکمیل «ارسال جهت تست» شود؛ اول از منوی سفارش «ارسال جهت تست» را ثبت کنید.' }; } } } } } catch (e) { console.error('m26 labStep', e && e.message); }
  /* lab8 (owner, 2026-11-04): the person and the step go to «نظارت» */
  const s8 = await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid || '')).first(); /* op: the same String(req.op || '') as above */
  const r = await runLabStepOp(db, req);
  if (r && r.ok && s8) { const s1 = (await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(s8.id).first()) || s8, o = { step: s8.dname, dept: String(s8.dept) };
    if (op === 'accept') { await addLabEvent(db, req, s8.lab, 'accept', o); if (s1.st === 'done') await addLabEvent(db, req, s8.lab, 'done', o); }
    else if (op === 'quick' || op === 'done') await addLabEvent(db, req, s8.lab, 'done', Object.assign({ detail: tcut(req.text, 200) }, o));
    else if (op === 'assign') await addLabEvent(db, req, s8.lab, 'assign', Object.assign({ detail: s1.asg_name ? 'ارجاع به ' + s1.asg_name : 'برداشتن ارجاع' }, o));
    else if (op === 'reopen') await addLabEvent(db, req, s8.lab, 'reopen', Object.assign({ detail: tcut(req.text, 300) }, o));
    else if (op === 'skip') await addLabEvent(db, req, s8.lab, 'skip', Object.assign({ detail: tcut(req.text, 300) }, o));
    else if (op === 'note') await addLabEvent(db, req, s8.lab, 'note', Object.assign({ detail: tcut(req.text, 300) }, o));
    if (r.all) await addLabEvent(db, req, s8.lab, 'alldone', { detail: 'همه‌ی مراحل انجام شد؛ آماده‌ی ارسال' }); }
  /* m27 (owner, 2026-11-13): an outsourced step comes back when it is completed */
  try { const op = String((req && req.op) || ''); if (r && r.ok && (op === 'done' || op === 'quick') && req.lid && req.sid) { const s = await db.prepare('SELECT st FROM lab_step WHERE id=?').bind(String(req.sid)).first(); if (s && s.st === 'done') { let by = ''; try { by = (await getLabActor(db, req)).name || ''; } catch (e) { } await recordOutsourcedStepReturn(db, req.lid, String(req.sid), by || 'لابراتوار', 1); } } } catch (e) { console.error('m27 labStep', e && e.message); }
  /* the time of the reopening is kept (labs.data.reop[<step>]) */
  try { if (r && r.ok && op === 'reopen' && lid && sid) { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(lid).first(); if (l) { const d = parse(l.data, {}) || {}; d.reop = d.reop && typeof d.reop === 'object' ? d.reop : {}; d.reop[sid] = nowIso(); const ks = Object.keys(d.reop); if (ks.length > 60) delete d.reop[ks[0]];
    await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } } } catch (e) { console.error('m30 reopen', e && e.message); }
  /* after the step the referral moves on */
  if (r && r.ok && req && req.lid) {
    try { const cur = await advanceLabReferral(db, req.lid, { next: (op === 'done' || op === 'quick' || op === 'accept') ? req.next : '' });
      if (cur && (op === 'done' || op === 'quick' || op === 'accept')) { if (cur.all && !r.all) await addLabEvent(db, req, req.lid, 'alldone', { detail: 'همه‌ی مراحل انجام شد؛ آماده‌ی خروج' }); r.all = cur.all; } } catch (e) { console.error('m36 after step', e && e.message); }
  }
  return r;
}
/* one operation on a step: accept, done, quick, note, assign, reopen, skip */
async function runLabStepOp(db, req) {
  const me = await getLabActor(db, req);
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const steps = await listLabSteps(db, l.id), s = steps.find(x => x.id === String(req.sid || '')); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
  const op = String(req.op || ''), text = tcut(req.text, 1000), now = nowIso(), d = parse(l.data, {}) || {}, ops = [];
  const defs = await loadLabDefinitions(db), dp = defs.depts.find(x => x.id === Number(s.dept)) || { flags: {} };
  if (!me.id) return { ok: false, error: 'برای کار روی مراحل با حساب شخصی خودتان وارد شوید.' };
  if (['done', 'cancel'].includes(l.st)) return { ok: false, error: 'این سفارش بسته شده است.' };
  let logE = null;
  if (op === 'accept' || op === 'done' || op === 'quick') {
    if (!canWorkOnLabStep(me, s)) return { ok: false, error: 'این مرحله در دپارتمان‌های شما نیست.' };
    let st = s.st, accBy = s.acc_by, accAt = s.acc_at;
    if (op === 'accept' || op === 'quick') {
      if (!isLabStepAvailable(steps, s, l.st)) return { ok: false, error: 'نوبت این مرحله نرسیده یا قبلاً پذیرش شده است.' };
      if (op === 'quick' && dp.flags.upload && !me.sup && !(await db.prepare('SELECT 1 x FROM lab_file WHERE lab=? AND uid=? AND done=1 AND del=0 AND at>=? LIMIT 1').bind(l.id, me.id, getStepWaitingSince(steps, s, l)).first())) return { ok: false, error: 'برای تکمیل این مرحله باید فایل آن را بارگذاری کنید.', needFile: 1 };
      const ra = await db.prepare(`UPDATE lab_step SET st='acc', acc_by=?, acc_name=?, acc_at=? WHERE id=? AND st='pend'`).bind(me.id, me.name, now, s.id).run();
      if (!ra.meta || !ra.meta.changes) return { ok: false, error: 'این مرحله را همین الان شخص دیگری پذیرش کرد.' };
      if (!dp.flags.single && op !== 'quick') { const o2 = []; await saveCurrentLabStep(db, l, d, o2); o2.push(bump(db)); await db.batch(o2); return { ok: true }; }
      st = 'acc'; accBy = me.id; accAt = now;
    }
    if (st !== 'acc') return { ok: false, error: 'اول مرحله را پذیرش کنید.' };
    if (accBy !== me.id && !me.sup) return { ok: false, error: 'این مرحله را شخص دیگری پذیرش کرده است.' };
    if (dp.flags.upload && !me.sup) { const f = await db.prepare('SELECT 1 x FROM lab_file WHERE lab=? AND uid=? AND done=1 AND del=0 AND at>=? LIMIT 1').bind(l.id, me.id, op === 'quick' ? getStepWaitingSince(steps, s, l) : (accAt || now)).first(); if (!f) { if (ops.length) await db.batch(ops); return { ok: false, error: 'برای تکمیل این مرحله باید فایل آن را بارگذاری کنید.', needFile: 1 }; } }
    ops.push(db.prepare(`UPDATE lab_step SET st='done', done_by=?, done_name=?, done_at=?, note=COALESCE(NULLIF(?,''),note) WHERE id=?`).bind(me.id, me.name, now, text, s.id));
    await db.batch(ops); const o2 = []; const cur = await saveCurrentLabStep(db, l, d, o2, null);
    if (cur.all) { const lg = parse(l.log, []) || []; lg.push({ st: '', at: now, by: me.name, note: 'همه‌ی مراحل ساخت انجام شد؛ آماده‌ی ارسال', lab: 1 }); o2.push(db.prepare('UPDATE labs SET log=? WHERE id=?').bind(JSON.stringify(lg.slice(-80)), l.id)); }
    o2.push(bump(db)); await db.batch(o2); return { ok: true, all: cur.all };
  }
  if (op === 'note') { if (!me.sup && !canWorkOnLabStep(me, s)) return { ok: false, error: 'این مرحله در دپارتمان‌های شما نیست.' }; if (!text) return { ok: false, error: 'متن یادداشت را بنویسید.' };
    ops.push(db.prepare('UPDATE lab_step SET note=? WHERE id=?').bind(text, s.id)); await db.batch(ops); const o2 = []; await saveCurrentLabStep(db, l, d, o2); await db.batch(o2); return { ok: true }; }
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
    ops.push(await recordLabReturn(db, l, 'refresh', steps, s, text, me.name));
    steps.filter(x => x.idx >= s.idx && (x.part || '') === (s.part || '')).forEach(x => ops.push(db.prepare(`UPDATE lab_step SET st='pend', acc_by=NULL, acc_name=NULL, acc_at=NULL, done_by=NULL, done_name=NULL, done_at=NULL WHERE id=?`).bind(x.id)));
    d.rets = (Number(d.rets) || 0) + 1;
    logE = { st: '', at: now, by: me.name, note: `برگشت به مرحله‌ی «${s.dname}»: ${text}`, lab: 1 };
  } else if (op === 'skip') {
    if (s.st === 'done' || s.st === 'skip') return { ok: false, error: 'این مرحله بسته است.' };
    ops.push(db.prepare(`UPDATE lab_step SET st='skip', done_by=?, done_name=?, done_at=?, note=COALESCE(NULLIF(?,''),note) WHERE id=?`).bind(me.id, me.name, now, text, s.id));
    logE = { st: '', at: now, by: me.name, note: `رد شدن از مرحله‌ی «${s.dname}»` + (text ? ': ' + text : ''), lab: 1 };
  } else return { ok: false, error: 'درخواست نامعتبر' };
  await db.batch(ops); const o2 = []; await saveCurrentLabStep(db, l, d, o2, logE); o2.push(bump(db)); await db.batch(o2);
  return { ok: true };
}