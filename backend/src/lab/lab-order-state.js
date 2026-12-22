/* labSet: change of an order state: checks and events here, the effect on the prosthesis stage in labSetPros, the state itself in changeLabOrderState */
async function labSet(db, req, role) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await getPlainLabEmployee(db, req)) return M40_NO;
  /* m23 (owner, 2026-11-13): «اصلاح» on an order the lab has not started is an edit of the order, not a return; a delivery date in the past only with a confirmation */
  if (req && role !== 'lab') { let l0 = null; try { l0 = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); } catch (e) { }
    if (l0 && isDay(req.due) && req.due !== l0.due) { const e = checkPastDueDate(req); if (e) return e; }
    if (l0 && req.st === 'redo' && (l0.st === 'new' || l0.st === 'recv') && !(await listLabSteps(db, l0.id)).length) { /* the lab has not touched it: edit, not a return */
      const note = tcut(req.note, 500), now = nowIso(), by = tcut(req.by, 60) || '', d = parse(l0.data, {}) || {}, log = parse(l0.log, []) || [];
      if (!note) return { ok: false, error: 'بنویسید چه اصلاحی لازم است.' };
      d.note = tcut((d.note ? d.note + '\n' : '') + 'اصلاح: ' + note, 1000);
      d.edits = (Number(d.edits) || 0) + 1; d.editLog = (d.editLog || []).concat([{ at: now, by, ch: [{ k: 'note', l: 'اصلاح پیش از شروع لابراتوار', o: '', n: note }] }]).slice(-30);
      log.push({ st: '', at: now, by, note: 'اصلاح سفارش پیش از شروع لابراتوار (برگشتی نیست): ' + note, lab: 0 });
      await db.batch([db.prepare('UPDATE labs SET data=?, log=?, upd=?, due=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, isDay(req.due) ? req.due : l0.due, l0.id), lbump(db), bump(db)]);
      req.st = ''; req.note = 'اصلاح پیش از شروع لابراتوار: ' + note;
      return { ok: true, edit0: 1 }; } }
  /* the order before the change, for the prosthesis step below */
  let l22 = null; try { l22 = await db.prepare('SELECT id, plan, st, data FROM labs WHERE id=?').bind(String((req && req.lid) || '')).first(); } catch (e) { }
  /* lab8 (owner, 2026-11-04): the status change goes to «نظارت» */
  const l8 = await db.prepare('SELECT st FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  const r = await labSetPros(db, req, role);
  if (r && r.ok && l8 && req.st && req.st !== l8.st) { const A = { ready: 'send', redo: 'clientRedo', done: 'deliv', cancel: 'cancel', new: 'reopenClin' }[req.st]; if (A) await addLabEvent(db, req, req.lid, A, { detail: tcut(req.note, 300) }); }
  /* m22 (owner, 2026-11-13): cancelling the only order; sending a ready order back to «جدید» */
  try { if (r && r.ok && l22 && l22.plan && role !== 'lab' && req.st && req.st !== l22.st && (req.st === 'cancel' || req.st === 'new')) {
    const o = await getRow(db, l22.plan), pr = o ? parse(o.pros, null) : null;
    if (o && pr && pr.stage && !['done', 'fail', 'pause'].includes(pr.stage)) { const now = nowIso(), by = tcut(req.by, 60) || '', ops = [];
      if (req.st === 'new' && l22.st === 'ready') { /* the work went back to the lab: the patient is not waiting for a try-in any more */
        const lf = (parse(l22.data, {}) || {}).for, to = lf === 'abut' ? 'rabt' : PR2_FOR.includes(lf) ? lf : 'tryin';
        if (pr.stage === to) { pr.after = to; pr.stage = 'lab'; pr.at = now; delete pr.wait; pr.log = (pr.log || []).concat([{ k: 'lab', at: now, by, note: 'سفارش آماده به لابراتوار برگشت؛ نوبت تست لازم نیست' }]).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); }
        if (!(await listOpenLabOrders(db, o.id)).some(x => x.st === 'ready')) ops.push(closeTasks(db, o.id, ['labready'], 'سفارش به لابراتوار برگشت'));
      }
      if (req.st === 'cancel' && pr.stage === 'lab' && !(await listOpenLabOrders(db, o.id)).length) { /* nothing is being made: the doctor has to order again */
        pr.log = (pr.log || []).concat([{ k: 'lab', at: now, by, note: 'سفارش لابراتوار لغو شد؛ سفارش تازه لازم است' }]).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id));
      }
      if (ops.length) { ops.push(bump(db)); await db.batch(ops); } } } } catch (e) { console.error('m22 labSet', e && e.message); }
  /* m36 (owner, 2026-11-16): «ready» by the lab: the steps finished without acceptance get the sender as the person */
  if (r && r.ok && role === 'lab' && req && req.st === 'ready') { try { const me = await getLabActor(db, req); await db.prepare(`UPDATE lab_step SET done_by=?, done_name=?, done_at=? WHERE lab=? AND done_by='system' AND st='done' AND note='بدون پذیرش'`).bind(me.id || 'shared', me.name || 'لابراتوار', nowIso(), String(req.lid || '')).run(); } catch (e) { } }
  return r;
}
/* corrects the prosthesis stage and tasks after the change: a temporary, the lab's own work, return / cancel, the next piece while a test decision is pending, a stage off the path */
async function labSetPros(db, req, role) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  if (!l || !l.plan) return changeLabOrderState(db, req, role);
  const d = parse(l.data, {}) || {}, o0 = await getRow(db, l.plan), p0s = o0 ? o0.pros : null, p0 = parse(p0s, null), t0 = nowIso();
  const st = LAB_ST.includes(req.st) ? req.st : '', changed = !!st && st !== l.st;
  const r = await changeLabOrderState(db, req, role);
  if (!r || r.ok === false || !changed || !o0) return r;
  const o1 = await getRow(db, l.plan), p1 = parse(o1 && o1.pros, null), ops = [];
  if (d.byLab) { /* the lab's own work never moves the clinic's prosthesis */
    if ((o1.pros || null) !== (p0s || null)) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(p0s || null, l.plan));
    ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='labready' AND done=0 AND created>=?`).bind(l.plan, t0));
  } else if (d.for === 'tmp') { /* the temporary keeps the stage; its «ready» asks for the temporary delivery */
    if (p0 && p1) { const q = p0; q.log = (p1.log || []).filter(g => !(g.at >= t0 && g.k !== q.stage)).concat(st === 'ready' ? [{ k: q.stage, at: nowIso(), by: role === 'lab' ? 'لابراتوار' : tcut(req.by, 60), note: 'پروتز موقت از لابراتوار آماده شد' }] : []).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(q), l.plan)); }
    if (st === 'ready' && p0 && F7C_EARLY.includes(p0.stage)) ops.push(db.prepare(`UPDATE tasks SET info=? WHERE plan=? AND kind='labready' AND done=0`).bind('کار لابراتوار آماده است (پروتز موقت)|deliv|tmpx', l.plan));
    else ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='labready' AND done=0 AND created>=?`).bind(l.plan, t0));
  } else {
    if (role !== 'lab' && (st === 'redo' || st === 'cancel') && !(await db.prepare(`SELECT id FROM labs WHERE plan=? AND st='ready' LIMIT 1`).bind(l.plan).first()))
      ops.push(closeTasks(db, l.plan, ['labready'], st === 'redo' ? 'برگشت به لابراتوار برای اصلاح' : 'سفارش لابراتوار لغو شد'));
    if (p1 && st === 'ready') {
      let ch = false;
      if (p0 && p0.wait && PR2_TEST.includes(p0.stage) && p1.stage !== p0.stage) { p1.pend = { lid: l.id, to: p1.stage }; p1.stage = p0.stage; p1.at = p0.at; p1.wait = p0.wait; p1.log = (p1.log || []).concat([{ k: p0.stage, at: nowIso(), by: 'لابراتوار', note: 'کار بعدی (' + getProsthesisStageLabel(p1.pend.to) + ') آماده شد؛ بعد از ثبت نتیجه‌ی تست' }]).slice(-80); ch = true; }
      if (PR2_TEST.includes(p1.stage) && !getProsthesisPath(getProsthesisType(p1)).includes(p1.stage)) { const was = p1.stage; p1.stage = 'tryin'; p1.log = (p1.log || []).concat([{ k: 'tryin', at: nowIso(), by: 'لابراتوار', note: 'مرحله‌ی «' + getProsthesisStageLabel(was) + '» در مسیر «' + PR2_TL[getProsthesisType(p1)] + '» نیست؛ تست رزین' }]).slice(-80); ch = true; }
      if (ch) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p1), l.plan));
    }
  }
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
  return r;
}
/* change the state of the order and move the prosthesis stage with it */
async function changeLabOrderState(db, req, role) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const st = LAB_ST.includes(req.st) ? req.st : '';
  const LABOK = { recv: 1, making: 1, ready: 1 }, CLINOK = { redo: 1, done: 1, cancel: 1, new: 1 };
  if (st && (role === 'lab' ? !LABOK[st] : !CLINOK[st])) return { ok: false, error: 'این تغییر وضعیت برای شما مجاز نیست.' };
  if (role === 'lab' && (l.st === 'done' || l.st === 'cancel')) return { ok: false, error: 'این سفارش بسته شده است.' };
  const changed = !!st && st !== l.st;
  const note = tcut(req.note, 500);
  if (!st && !note) return { ok: true };
  if (role === 'lab' && (st === 'recv' || st === 'making')) return { ok: false, error: 'برای شروع کار از «دریافت و شروع کار» استفاده کنید.' };
  if (role === 'lab' && st === 'ready' && l.st !== 'making') return { ok: false, error: 'این کار در حال ساخت نیست؛ برای کار برگشتی اول «دریافت و شروع کار» را بزنید.' };
  if (role === 'lab' && st === 'ready') { const S = await listLabSteps(db, l.id), me = await getLabActor(db, req); if (!S.length) return { ok: false, error: 'اول «دریافت و شروع کار» را بزنید.' }; if (!me.recep && !me.sup) return { ok: false, error: 'ارسال با حساب پذیرش یا سرپرست لابراتوار است.' }; if (!S.every(isLabStepFinished) && !me.sup) return { ok: false, error: 'همه‌ی مراحل ساخت هنوز انجام نشده است.' }; }
  if (st === 'redo' && role !== 'lab' && changed) { await (await recordLabReturn(db, l, 'client_return', await listLabSteps(db, l.id), null, note, req.by)).run(); }
  const now = nowIso(), log = parse(l.log, []);
  log.push({ st: st || '', at: now, by: tcut(req.by, 60) || (role === 'lab' ? 'لابراتوار' : ''), note, lab: role === 'lab' ? 1 : 0 });
  const ops = [db.prepare('UPDATE labs SET st=?, upd=?, log=?, due=? WHERE id=?').bind(st || l.st, now, JSON.stringify(log.slice(-80)), (role !== 'lab' && isDay(req.due)) ? req.due : l.due, l.id), lbump(db), bump(db)];
  const o = await getRow(db, l.plan);
  if (o && changed && (o.pros || role !== 'lab')) {
    const pr = parse(o.pros, null) || { log: [] }; pr.log = pr.log || [];
    if (pr.stage === 'done' || pr.stage === 'fail') { await db.batch(ops); return { ok: true }; }
    const lf = (parse(l.data, {}) || {}).for; const to = st === 'ready' ? (lf === 'abut' ? 'rabt' : PR2_FOR.includes(lf) ? lf : 'tryin') : st === 'redo' ? 'lab' : '';
    if (pr.stage === 'pause') { if (st === 'ready') { pr.prev = to; ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); } await db.batch(ops); return { ok: true }; }
    if (st === 'redo' && role !== 'lab' && PR2_TEST.includes(pr.stage)) { pr.redo = pr.redo || {}; const rn = (Number(pr.redo[pr.stage]) || 0) + 1; pr.redo[pr.stage] = rn; pr.after = pr.stage; const ld = parse(l.data, {}) || {}; ld.redo = rn; ld.redoFor = pr.stage; ld.for = ld.for === 'abut' ? 'abut' : pr.stage; if (note) ld.redoNote = note; ops.push(db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(ld), l.id)); }
    if (st === 'ready') delete pr.after; if (to) delete pr.wait;
    if (to && pr.stage !== to) { pr.stage = to; pr.at = now; pr.log.push({ k: to, at: now, by: role === 'lab' ? 'لابراتوار' : tcut(req.by, 60), note: st === 'ready' ? 'کار از لابراتوار آماده شد' : 'برگشت به لابراتوار برای اصلاح' }); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); }
    if (st === 'ready' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'labready', tehranDay(), 'کار لابراتوار آماده است|' + (PR2_AK[to] || 'tryin') + '|' + to));
  }
  await db.batch(ops);
  return { ok: true };
}