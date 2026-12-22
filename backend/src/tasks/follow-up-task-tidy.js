/* ---- fx5: full-sweep fixes (2026-11-03): sendDoc gate, approvals after success, task/appointment tidy, surgery not done, backup in parts ---- */
const isUntouchedProsthesisOnly = pros => { const p = parse(pros, null); return !!(p && p.pOnly && p.stage === 'impr' && (p.log || []).length <= 1); };
const FX5_LV = { suture: 1, uncover: 2, impr: 3 };
/* closes the suture / uncover / impression tasks whose step is done (closeFinishedFollowUpTasks), then opens again the ones that were closed too early */
async function tidyFollowUpTasks(db, planId) {
  /* fix7c A1 / A6: suture, uncover and impression reminders are not closed by the prosthesis stage before an impression really happened
     (tmpx / tmpd are «after surgery», not «after impression»); the suture reminder closes only by a done visit — open tasks and their appointments read before */
  const o = await getRow(db, String(planId || ''));
  const T = o ? (await db.prepare(`SELECT id, kind, created FROM tasks WHERE plan=? AND done=0 AND kind IN ('suture','uncover','impr')`).bind(o.id).all()).results : null;
  const AP = o && T.length ? (await db.prepare(`SELECT id, task FROM appts WHERE plan=? AND st='set' AND task IS NOT NULL`).bind(o.id).all()).results : null;
  /* fix7b B2: an uncovering of earlier implants does not close the suture visit of a later session that is not due yet — open later suture tasks read before */
  const pid = String(planId || ''), today = tehranDay();
  const sutKeep = pid ? (await db.prepare("SELECT id, created FROM tasks WHERE plan=? AND done=0 AND kind='suture' AND due>?").bind(pid, today).all()).results : [];
  await closeFinishedFollowUpTasks(db, planId);
  /* fix7b B2: open again a later suture task that has no done suture visit since it was made */
  for (const t of sutKeep) {
    const cur = await db.prepare('SELECT done, note FROM tasks WHERE id=?').bind(t.id).first(); if (!cur || !Number(cur.done) || cur.note !== 'انجام شد (مرحله‌ی بعد ثبت شد)') continue;
    if (await db.prepare("SELECT id FROM appts WHERE plan=? AND kind='suture' AND st='done' AND day>=?").bind(pid, tehranDay(t.created) || '0000-00-00').first()) continue;
    await db.batch([db.prepare("UPDATE tasks SET done=0, doneAt='', note='' WHERE id=?").bind(t.id), db.prepare("UPDATE appts SET st='set' WHERE task=? AND st='cancel'").bind(t.id)]);
  }
  /* fix7c: open again a task (and its appointment) that neither a done visit nor the prosthesis stage really finished */
  if (!o || !T.length) return;
  const after = new Map((await db.prepare(`SELECT id, done, note FROM tasks WHERE plan=? AND kind IN ('suture','uncover','impr')`).bind(o.id).all()).results.map(x => [x.id, x]));
  const A = (await db.prepare(`SELECT kind, day FROM appts WHERE plan=? AND st='done' AND kind IN ('suture','uncover','impr')`).bind(o.id).all()).results;
  const pr = parse(o.pros, null) || {}, st = pr.stage || '', lv = st === 'impr' ? 2 : (st && !['heal', 'impr', 'fail', 'pause', 'tmpx', 'tmpd'].includes(st)) ? 3 : 0, ops = [];
  for (const t of T) {
    const x = after.get(t.id); if (!x || !Number(x.done) || x.note !== 'انجام شد (مرحله‌ی بعد ثبت شد)') continue;
    const tl = FX5_LV[t.kind], td = tehranDay(t.created) || '0000-00-00';
    const keep = A.some(a => FX5_LV[a.kind] >= tl && a.day >= td) || (t.kind !== 'suture' && lv >= tl && String(pr.at || '') >= String(t.created || ''));
    if (keep) continue;
    ops.push(db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE id=?`).bind(t.id));
    AP.filter(a => a.task === t.id).forEach(a => ops.push(db.prepare(`UPDATE appts SET st='set' WHERE id=? AND st='cancel'`).bind(a.id)));
  }
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
}
/* automatic suture / uncover / impression tasks close when that step (or a later one) is done by any path */
async function closeFinishedFollowUpTasks(db, planId) {
  const o = await getRow(db, String(planId || '')); if (!o) return;
  const T = (await db.prepare(`SELECT id, kind, created FROM tasks WHERE plan=? AND done=0 AND kind IN ('suture','uncover','impr')`).bind(o.id).all()).results; if (!T.length) return;
  const A = (await db.prepare(`SELECT id, kind, day FROM appts WHERE plan=? AND st='done' AND kind IN ('suture','uncover','impr')`).bind(o.id).all()).results;
  const pr = parse(o.pros, null) || {}, st = pr.stage || '', prLv = st === 'impr' ? 2 : (st && !['heal', 'impr', 'fail', 'pause'].includes(st)) ? 3 : 0, now = nowIso(), ops = [];
  for (const t of T) {
    const td = tehranDay(t.created) || '0000-00-00', lv = FX5_LV[t.kind];
    const hit = A.some(a => FX5_LV[a.kind] >= lv && a.day >= td) || (prLv >= lv && String(pr.at || '') >= String(t.created || ''));
    if (!hit) continue;
    ops.push(db.prepare('UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=? AND done=0').bind(now, 'انجام شد (مرحله‌ی بعد ثبت شد)', t.id), db.prepare(`UPDATE appts SET st='cancel' WHERE task=? AND st='set'`).bind(t.id));
  }
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
}
async function readStateBeforeAction(req, env) {
  const db = env.DB, a = req && req.action;
  if (a === 'fxFile' && req.op !== 'next') { const o = await getRow(db, String(req.id || '')); return { kv: parseDigitsOrZero(await kvGet(db, 'xl:fileno')), old: o ? String(((parse(o.data, {}) || {}).h || {}).file || '') : '' }; }
  if (a === 'apptSet' && req.aid) return { ap: await db.prepare('SELECT id, plan, kind, task FROM appts WHERE id=?').bind(String(req.aid)).first() };
  return null;
}
async function tidyAfterAction(out, req, env, b) {
  try {
    if (!out || typeof out !== 'object' || out.ok === false) return out;
    const db = env.DB, a = req.action;
    if (req._fx4ok) await db.prepare('DELETE FROM kv WHERE k=?').bind(req._fx4ok).run(); /* the reception approval is used only when the step really happened */
    if (a === 'apptSet' && b && b.ap) {
      const ap = b.ap, t = ap.task ? await db.prepare('SELECT id, kind FROM tasks WHERE id=?').bind(ap.task).first() : null;
      if (t && t.kind === 'book') { const o = ap.plan ? await getRow(db, ap.plan) : null;
        if (req.st === 'set' || (o && (Number(o.surgN) > 0 || ['surgery', 'surgdone', 'surgpart'].includes(o.queue || '')))) await db.prepare('UPDATE tasks SET done=1, doneAt=? WHERE id=?').bind(nowIso(), t.id).run(); }
      if (ap.plan) await tidyFollowUpTasks(db, ap.plan);
    }
    if (['sendDoc', 'prosSess', 'prosSet', 'prosAct', 'labNew', 'apptSave'].includes(a)) { const pid = String(req.id || req.plan || (req.appt && req.appt.plan) || ''); if (pid) await tidyFollowUpTasks(db, pid); }
    if (a === 'surgSave' && req.finish) { const id = String(req.id || ''); /* a surgery booked for another day is not needed any more */
      await db.batch([db.prepare(`UPDATE appts SET st='cancel' WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(id, tehranDay()), db.prepare(`UPDATE tasks SET done=1, doneAt=? WHERE plan=? AND kind='book' AND done=0 AND COALESCE(info,'') NOT IN ('cont','reimp')`).bind(nowIso(), id), bump(db)]); }
    if (a === 'queueDelete' && req.id && !(await getRow(db, String(req.id)))) { await initPatientNotesTable(db); await db.batch([db.prepare('DELETE FROM files WHERE plan=?').bind(String(req.id)), db.prepare('DELETE FROM fx_note WHERE plan=?').bind(String(req.id))]); }
    if (a === 'fxFile' && b && out.file) { /* a mistyped big number does not keep the counter up after it is corrected */
      const f = String(out.file), old = b.old || '';
      if (/^\d{1,7}$/.test(f) && Number(f) > b.kv) await kvSet(db, 'fx5:fileno:prev:' + f, String(b.kv)).run();
      if (old && old !== f && /^\d{1,7}$/.test(old) && Number(old) === b.kv) { const prev = parseDigitsOrZero(await kvGet(db, 'fx5:fileno:prev:' + old));
        const { results } = await db.prepare("SELECT json_extract(data,'$.h.file') f FROM plans WHERE json_valid(data)").all(); let m = prev; results.forEach(r => { const n = parseDigitsOrZero(r.f); if (n > m && n < 10000000) m = n; });
        if (m && m < b.kv) await kvSet(db, 'xl:fileno', String(m)).run(); }
    }
  } catch (e) { console.error('fx5After', e && e.message); }
  return out;
}