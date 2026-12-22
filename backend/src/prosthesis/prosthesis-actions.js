const parseHealingMonths = v => { const n = parseInt(toEnD(v), 10); return n >= 1 && n <= 24 ? n : 3; };
/* a prosthesis action: a clinical decision by reception / consultant needs the doctor's name; a test stage off the path of its type becomes «tryin» first */
async function runProsthesisAction(db, req) {
  const op = String(req.op || '');
  if (['staff', 'consultant'].includes(req._role) && F7C_CLIN.includes(op)) {
    const doc = tcut(String(req.doc || '').trim(), 50); if (doc.length < 2) return { ok: false, error: 'نام پزشکی را که این تصمیم را گرفت انتخاب کنید.' };
    const who = tcut(req.by, 40); req.by = doc + (who && who !== doc ? ' (ثبت: ' + who + ')' : '');
  }
  let p0 = null;
  if (['ok', 'redo', 'skip'].includes(op)) {
    const o = await getRow(db, req.id); p0 = o ? parse(o.pros, null) : null;
    if (p0 && PR2_TEST.includes(p0.stage) && !getProsthesisPath(getProsthesisType(p0)).includes(p0.stage)) {
      const was = p0.stage; p0.stage = 'tryin'; p0.log = (p0.log || []).concat([{ k: 'tryin', at: nowIso(), by: tcut(req.by, 60), note: 'مرحله‌ی «' + getProsthesisStageLabel(was) + '» در مسیر «' + PR2_TL[getProsthesisType(p0)] + '» نیست؛ تست رزین' }]).slice(-80);
      await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p0), o.id), bump(db)]);
    }
  }
  /* failure of some abutments while the rest of the prosthesis goes on (cont), and the re-implant date months ahead */
  if (op === 'fail' && req.cont) return recordPartialImplantFailure(db, req);
  if (op === 'reimp') { const o = await getRow(db, req.id); const pr = o ? parse(o.pros, null) : null; if (pr && pr.stage !== 'fail' && Array.isArray(pr.fails) && pr.fails.some(f => f.cont && !f.end && !f.removed)) return recordFailedImplantRemoval(db, o, pr, req); }
  if (op === 'fail') {
    const r = await applyProsthesisAction(db, Object.assign({}, req));
    if (r && r.ok && req.months) { const o = await getRow(db, req.id), pr = o ? parse(o.pros, null) : null; if (pr && pr.fail) { pr.fail.months = parseHealingMonths(req.months); await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]); } }
    if (r && r.ok && req.removed) { const r2 = await applyProsthesisAction(db, { id: req.id, op: 'reimp', by: req.by, note: 'ایمپلنت همان روز برداشته شد' }); if (r2 && r2.ok === false) return r2; }
    return r;
  }
  const r = await applyProsthesisAction(db, req);
  /* the piece the lab made while the test decision was pending becomes the next stage */
  if (r && r.ok && op === 'ok' && p0 && p0.pend) {
    const o = await getRow(db, req.id), p = parse(o.pros, null) || {}, pd = p.pend || p0.pend, now = nowIso();
    const l = await db.prepare('SELECT id, st, log FROM labs WHERE id=?').bind(String(pd.lid || '')).first();
    if (p.stage === 'lab' && l && ['ready', 'done'].includes(l.st) && getProsthesisPath(getProsthesisType(p)).includes(pd.to)) {
      const ops = [];
      if (l.st === 'done') { const lg = (parse(l.log, []) || []).filter(g => !(g.st === 'done' && g.at >= now.slice(0, 16))); ops.push(db.prepare(`UPDATE labs SET st='ready', log=? WHERE id=?`).bind(JSON.stringify(lg.slice(-80)), l.id), lbump(db)); }
      p.stage = pd.to; p.at = now; delete p.after; delete p.pend; p.log = (p.log || []).concat([{ k: pd.to, at: now, by: tcut(req.by, 60), note: 'کار بعدی از قبل آماده بود' }]).slice(-80);
      ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p), o.id));
      if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'labready', tehranDay(), 'کار لابراتوار آماده است|' + (PR2_AK[pd.to] || 'tryin') + '|' + pd.to));
      ops.push(bump(db)); await db.batch(ops); r.pros = p;
    } else if (p.pend) { delete p.pend; await db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p), o.id).run(); }
  }
  return r;
}
function buildReimplantTaskOps(db, o, pr, months, by, teeth) {
  const due = addMonths(months), id = uuid(), ops = [];
  ops.push(db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',?,?,?,?)').bind(id, o.id, o.name || '', tcut((parse(o.data, {}).h || {}).phone, 30), 'book', due, 'کاشت دوباره' + (teeth && teeth.length ? ' — دندان ' + teeth.join('، ') : '') + ' · ' + toPersianDigits(months) + ' ماه بعد از برداشتن', tcut(by, 60), nowIso(), 'reimp'));
  return { ops, due };
}
async function recordPartialImplantFailure(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const pr = parse(o.pros, null); if (!pr || !pr.stage) return { ok: false, error: 'مرحله‌ی پروتز این بیمار هنوز شروع نشده است.' };
  if (pr.stage === 'fail') return { ok: false, error: 'شکست ایمپلنت قبلاً ثبت شده است.' };
  const sg = parse(o.surg, null) || {}, all = new Set(); (sg.sessions || []).forEach(s => Object.keys(s.imp || {}).forEach(k => all.add(k)));
  const teeth = (Array.isArray(req.teeth) ? req.teeth : []).slice(0, 32).map(v => tcut(v, 4)).filter(v => all.has(v));
  if (!teeth.length) return { ok: false, error: 'ایمپلنت(های) شکست‌خورده را انتخاب کنید.' };
  const pend = (pr.fails || []).filter(f => f.cont && !f.end).flatMap(f => f.teeth || []);
  if (teeth.some(k => pend.includes(k))) return { ok: false, error: 'برای این پایه قبلاً شکست ثبت شده است.' };
  if (teeth.length >= all.size - pend.length) return { ok: false, error: 'همه‌ی پایه‌ها انتخاب شده؛ برای شکست همه‌ی ایمپلنت‌ها گزینه‌ی «توقف تا کاشت دوباره» را بزنید.' };
  const now = nowIso(), by = tcut(req.by, 60), note = tcut(req.note, 300), months = parseHealingMonths(req.months), ops = [];
  const f = { at: now, by, teeth, note, months, cont: 1, stage: pr.stage };
  if (req.removed) { f.removed = now; const r = buildReimplantTaskOps(db, o, pr, months, by, teeth); ops.push(...r.ops); f.due = r.due; }
  else ops.push(taskIns(db, o, 'pfail', tehranDay(), teeth.join(',')));
  if (pr.map) teeth.forEach(k => { if (pr.map[k]) { f.map = f.map || {}; f.map[k] = pr.map[k]; delete pr.map[k]; } });
  pr.fails = (pr.fails || []).concat([f]).slice(-10);
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'شکست ایمپلنت — دندان ' + teeth.join('، ') + (f.removed ? '؛ برداشته شد؛ کاشت دوباره ' + toPersianDigits(months) + ' ماه بعد' : '؛ منتظر برداشتن') + (note ? ' — ' + note : '') }]).slice(-80);
  ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db));
  await db.batch(ops);
  return { ok: true, pros: pr, evt: ['شکست ایمپلنت ثبت شد (بقیه‌ی پایه‌ها ادامه می‌دهند)', ['دندان ' + teeth.join('، '), f.removed ? 'ایمپلنت برداشته شد؛ نوبت کاشت دوباره ' + toPersianDigits(months) + ' ماه بعد (' + f.due + ')' : 'منتظر برداشتن ایمپلنت', note, 'ایمپلنت شکست‌خورده به انبار برنمی‌گردد', 'تسویه‌ی مالی خودکار نیست؛ تصمیم با مدیر'].filter(Boolean).join(' · ')] };
}
async function recordFailedImplantRemoval(db, o, pr, req) {
  const now = nowIso(), by = tcut(req.by, 60), ops = [];
  const f = pr.fails.find(x => x.cont && !x.end && !x.removed); f.removed = now;
  const r = buildReimplantTaskOps(db, o, pr, f.months || 3, by, f.teeth); ops.push(...r.ops); f.due = r.due;
  ops.push(closeTasks(db, o.id, ['pfail'], tcut(req.note, 300) || 'ایمپلنت برداشته شد'));
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'ایمپلنت برداشته شد؛ نوبت کاشت دوباره ' + toPersianDigits(f.months || 3) + ' ماه بعد' }]).slice(-80);
  ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db));
  await db.batch(ops);
  return { ok: true, pros: pr, evt: ['ایمپلنت برداشته شد؛ نوبت کاشت دوباره ' + toPersianDigits(f.months || 3) + ' ماه بعد', 'دندان ' + (f.teeth || []).join('، ') + ' · ' + f.due] };
}
/* the legacy full failure: re-implant task lands months ahead instead of today */
async function fixReimplantDueDate(db, id) {
  const o = await getRow(db, id); if (!o) return; const pr = parse(o.pros, null); if (!pr || pr.stage !== 'fail' || !pr.fail || !pr.fail.removed || pr.fail.due) return;
  const m = pr.fail.months || 3, due = addMonths(m, tehranDay(pr.fail.removed)); pr.fail.due = due;
  await db.batch([db.prepare(`UPDATE tasks SET due=?, note=? WHERE plan=? AND done=0 AND kind='book' AND info='reimp'`).bind(due, 'کاشت دوباره · ' + toPersianDigits(m) + ' ماه بعد از برداشتن', o.id), db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
}
/* prosAct: prosthesis actions; the action itself is runUndoableProsthesisAction, then the lab orders and tasks follow */
async function prosAct(db, req) {
  let r;
  if (req && req.op === 'doc') {
    /* m22 (owner, 2026-11-13): hand the prosthesis over to another doctor */
    const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
    const pr = parse(o.pros, null); if (!pr || !pr.stage) return { ok: false, error: 'برای این بیمار پرونده‌ی پروتز باز نشده است.' };
    const doc = tcut(String(req.doc || '').trim(), 80), why = tcut(String(req.note || '').trim(), 200), by = tcut(req.by, 60) || '';
    if (doc.length < 2) return { ok: false, error: 'پزشک تازه را انتخاب کنید.' };
    const h = (parse(o.data, {}) || {}).h || {}, from = (pr.pdoc && pr.pdoc.name) || h.doc || '';
    if (from === doc) return { ok: false, error: 'پروتز این بیمار همین حالا با «' + doc + '» است.' };
    if (why.length < 3) return { ok: false, error: 'دلیل واگذاری را بنویسید.' };
    const now = nowIso(); pr.pdoc = { name: doc, from, at: now, by, note: why };
    pr.pdocs = (Array.isArray(pr.pdocs) ? pr.pdocs : []).concat([pr.pdoc]).slice(-20);
    pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'واگذاری ادامه‌ی پروتز' + (from ? ' از «' + from + '»' : '') + ' به «' + doc + '» — ' + why }]).slice(-80);
    await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
    r = { ok: true, pros: pr, evt: ['واگذاری پروتز به پزشک دیگر', (from ? from + ' ← ' : '') + doc + ' · ' + why] };
  } else {
    /* ex1 (owner, 16 Aban 1405): «ادامه نمی‌دهد» (op stop) with money still owed asks first (EX1|…); the owed amount is waived or a collect task is made after */
    const stop = String(req.op || '') === 'stop'; let o;
    if (stop) {
      o = await getRow(db, req.id);
      if (o) { const pr = parse(o.pros, null); if (pr && pr.stage === 'pause' && !(pr.pause && pr.pause.stop)) { const owe = await amountOwedForDoneWork(db, o); if (owe > 0) { if (!isValidDropoutChoice(req.ex1)) return { ok: false, error: 'EX1|' + owe + '|' + (o.name || '') }; req._ex1owe = owe; } } }
    }
    /* pl11 (owner, 2026-11-05): a patient «فقط ایمپلنت» has no prosthesis here */
    try { const o = await getRow(db, String((req && req.id) || '')); if (o && isImplantOnlyPatient(o)) return { ok: false, error: 'این بیمار «فقط ایمپلنت» است؛ پروتز در جای دیگر انجام می‌شود.' }; } catch (e) { }
    /* the legacy full failure — the re-implant task lands months ahead */
    r = await runUndoableProsthesisAction(db, req); if (r && r.ok && (req.op === 'reimp' || (req.op === 'fail' && req.removed))) await fixReimplantDueDate(db, String(req.id || '')).catch(e => console.error('p5 due', e && e.message));
    if (stop && r && r.ok && req._ex1owe) await applyDropoutBalance(db, o, req, 'ادامه ندادن درمان پروتز').catch(e => console.error('ex1 apply', e && e.message));
  }
  /* m22 (owner, 2026-11-13): resumed at a test / delivery with a ready lab order → the «کار لابراتوار آماده» task */
  try { if (r && r.ok && req && req.op === 'resume') { const o = await getRow(db, String(req.id || '')), pr = o ? parse(o.pros, null) : null;
    if (o && pr && (PR2_TEST.includes(pr.stage) || pr.stage === 'deliv') && (await listOpenLabOrders(db, o.id)).some(l => l.st === 'ready') && !(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0").bind(o.id).first()))
      await db.batch([taskIns(db, o, 'labready', tehranDay(), 'کار لابراتوار آماده است|' + (PR2_AK[pr.stage] || 'tryin') + '|' + pr.stage), bump(db)]); } } catch (e) { console.error('m22 resume', e && e.message); }
  /* m23 (owner, 2026-11-13): pause / resume / stop of the prosthesis is noted on the open lab orders */
  try { const op = req && req.op; if (r && r.ok && (op === 'pause' || op === 'resume' || op === 'stop')) { const plan = String(req.id || ''), now = nowIso(), by = tcut(req.by, 60) || '', ops = [];
    const o = await getRow(db, plan), ps = o ? ((parse(o.pros, null) || {}).pause || {}) : {};
    const txt = op === 'pause' ? 'پروتز بیمار متوقف شد' + (ps.until ? '؛ تماس دوباره ' + formatJalaliDay(ps.until) : '') + (ps.note ? ' — ' + ps.note : '') + ' (ساخت به تشخیص لابراتوار)' : op === 'stop' ? 'بیمار درمان پروتز را ادامه نمی‌دهد' : 'درمان پروتز بیمار ادامه پیدا کرد';
    for (const l of (await db.prepare("SELECT id, st, log FROM labs WHERE plan=?").bind(plan).all()).results) { if (!M23_OPEN.includes(l.st)) continue; const log = parse(l.log, []) || []; log.push({ st: '', at: now, by, note: txt, lab: 0 }); ops.push(db.prepare('UPDATE labs SET log=? WHERE id=?').bind(JSON.stringify(log.slice(-80)), l.id)); }
    ops.push(lbump(db)); await db.batch(ops); } } catch (e) { console.error('m23 pause', e && e.message); }
  /* lb1 (owner, 2026-11-23): the step put the case at the lab and nothing is open there → an automatic lab item */
  try { if (r && r.ok && req && req.id) await ensureLabFollowUp(db, req.id, tcut(req.by, 60) || 'پزشک', req.op === 'redo'); } catch (e) { }
  return r;
}