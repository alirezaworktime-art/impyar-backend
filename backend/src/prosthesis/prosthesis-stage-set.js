/* ---- prosthesis stages + lab orders ---- */
/* prosSet: set the prosthesis stage (saveProsthesisStage), then the lab task and the lab follow-up */
async function prosSet(db, req) {
  let r;
  /* pl11 (owner, 2026-11-05): a patient «فقط ایمپلنت» → skipped (the lab follow-up below still runs) */
  try { const o = await getRow(db, String((req && req.id) || '')); if (o && isImplantOnlyPatient(o)) r = { ok: true, skipped: 'iOnly' }; } catch (e) { }
  if (!r) {
    /* no prosthesis case for a patient without surgery (prosthesis-only and paper files excepted) */
    if (!req._auto) { const o = await getRow(db, req.id); if (o && !o.pros && !canStartProsthesis(o)) return { ok: false, error: F7C_NOSURG }; }
    r = await saveProsthesisStage(db, req);
    /* delivered by any path → the «کار لابراتوار آماده» task is closed */
    if (r && r.ok && r.pros && r.pros.stage === 'done') { const id = String(req.id || ''); const c = await closeTasks(db, id, ['labready'], 'پروتز تحویل شد').run(); if (c && c.meta && c.meta.changes) await bump(db).run(); }
  }
  /* lb1 (owner, 2026-11-23): the step put the case at the lab and nothing is open there → an automatic lab item */
  try { if (r && r.ok && req && req.id) await ensureLabFollowUp(db, req.id, tcut(req.by, 60) || 'پزشک', false); } catch (e) { }
  return r;
}
/* write the stage; at «done» the lab orders close and the recall tasks are made */
async function saveProsthesisStage(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const st = PROS_ST.includes(req.stage) && !['fail', 'pause'].includes(req.stage) ? req.stage : '';
  if (!st) return { ok: false, error: 'مرحله نامعتبر است.' };
  const pr = parse(o.pros, null) || { log: [], type: detectProsthesisType(o) }; pr.log = pr.log || []; pr.type = getProsthesisType(pr);
  if (pr.stage === 'pause' || pr.stage === 'fail') return { ok: false, error: pr.stage === 'pause' ? 'درمان پروتز متوقف است؛ اول «ادامه‌ی درمان» را بزنید.' : 'شکست ایمپلنت ثبت شده؛ مراحل بعد از کاشت دوباره شروع می‌شود.' };
  if (!getProsthesisPath(pr.type).includes(st)) return { ok: false, error: 'این مرحله در مسیر «' + PR2_TL[pr.type] + '» نیست.' };
  if (pr.stage === st && !req.note && !req.rep) return { ok: true, pros: pr };
  if (pr.stage !== st) { delete pr.wait; if (st !== 'lab') delete pr.after; }
  if (st === 'done' && pr.repair) { pr.repairs = (pr.repairs || []).concat([Object.assign({}, pr.repair, { end: nowIso(), res: 'lab' })]).slice(-10); delete pr.repair; }
  pr.stage = st; pr.at = nowIso(); pr.log.push(Object.assign({ k: st, at: pr.at, by: tcut(req.by, 60), note: tcut(req.note, 300) }, req.rep ? { rep: 1 } : {})); pr.log = pr.log.slice(-60);
  const ops = [db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)];
  if (st === 'done') {
    ops.push(db.prepare(`UPDATE labs SET st='done', upd=? WHERE plan=? AND st NOT IN ('done','cancel')`).bind(nowIso(), o.id), lbump(db));
    const has = await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(o.id).first();
    if (!has) ops.push(taskIns(db, o, 'recall', addMonths(6), 'چکاپ ۶ ماهه بعد از تحویل پروتز'));
    if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='pweek' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'pweek', addDays(7), 'تماس یک هفته بعد از تحویل پروتز'));
  }
  await db.batch(ops);
  return { ok: true, pros: pr };
}