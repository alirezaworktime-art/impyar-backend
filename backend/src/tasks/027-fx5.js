/* ---- fx5: full-sweep fixes (2026-11-03): sendDoc gate, approvals after success, task/appointment tidy, surgery not done, backup in parts ---- */
FX3_G.sendDoc = 1;
STAFF_ACTIONS.fx5SurgCancel = 1; SURG_ACTIONS.fx5SurgCancel = 1;
const fx5PonlyNew = pros => { const p = parse(pros, null); return !!(p && p.pOnly && p.stage === 'impr' && (p.log || []).length <= 1); };
const FX5_LV = { suture: 1, uncover: 2, impr: 3 };
/* automatic suture / uncover / impression tasks close when that step (or a later one) is done by any path */
async function fx5Tidy(db, planId) {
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
async function fx5Before(req, env) {
  const db = env.DB, a = req && req.action;
  if (a === 'fxFile' && req.op !== 'next') { const o = await getRow(db, String(req.id || '')); return { kv: xlNum(await kvGet(db, 'xl:fileno')), old: o ? String(((parse(o.data, {}) || {}).h || {}).file || '') : '' }; }
  if (a === 'apptSet' && req.aid) return { ap: await db.prepare('SELECT id, plan, kind, task FROM appts WHERE id=?').bind(String(req.aid)).first() };
  return null;
}
async function fx5After(out, req, env, b) {
  try {
    if (!out || typeof out !== 'object' || out.ok === false) return out;
    const db = env.DB, a = req.action;
    if (req._fx4ok) await db.prepare('DELETE FROM kv WHERE k=?').bind(req._fx4ok).run(); /* the reception approval is used only when the step really happened */
    if (a === 'apptSet' && b && b.ap) {
      const ap = b.ap, t = ap.task ? await db.prepare('SELECT id, kind FROM tasks WHERE id=?').bind(ap.task).first() : null;
      if (t && t.kind === 'book') { const o = ap.plan ? await getRow(db, ap.plan) : null;
        if (req.st === 'set' || (o && (Number(o.surgN) > 0 || ['surgery', 'surgdone', 'surgpart'].includes(o.queue || '')))) await db.prepare('UPDATE tasks SET done=1, doneAt=? WHERE id=?').bind(nowIso(), t.id).run(); }
      if (ap.plan) await fx5Tidy(db, ap.plan);
    }
    if (['sendDoc', 'prosSess', 'prosSet', 'prosAct', 'labNew', 'apptSave'].includes(a)) { const pid = String(req.id || req.plan || (req.appt && req.appt.plan) || ''); if (pid) await fx5Tidy(db, pid); }
    if (a === 'surgSave' && req.finish) { const id = String(req.id || ''); /* a surgery booked for another day is not needed any more */
      await db.batch([db.prepare(`UPDATE appts SET st='cancel' WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(id, tehranDay()), db.prepare(`UPDATE tasks SET done=1, doneAt=? WHERE plan=? AND kind='book' AND done=0 AND COALESCE(info,'') NOT IN ('cont','reimp')`).bind(nowIso(), id), bump(db)]); }
    if (a === 'queueDelete' && req.id && !(await getRow(db, String(req.id)))) { await fxInit(db); await db.batch([db.prepare('DELETE FROM files WHERE plan=?').bind(String(req.id)), db.prepare('DELETE FROM fx_note WHERE plan=?').bind(String(req.id))]); }
    if (a === 'fxFile' && b && out.file) { /* a mistyped big number does not keep the counter up after it is corrected */
      const f = String(out.file), old = b.old || '';
      if (/^\d{1,7}$/.test(f) && Number(f) > b.kv) await kvSet(db, 'fx5:fileno:prev:' + f, String(b.kv)).run();
      if (old && old !== f && /^\d{1,7}$/.test(old) && Number(old) === b.kv) { const prev = xlNum(await kvGet(db, 'fx5:fileno:prev:' + old));
        const { results } = await db.prepare("SELECT json_extract(data,'$.h.file') f FROM plans WHERE json_valid(data)").all(); let m = prev; results.forEach(r => { const n = xlNum(r.f); if (n > m && n < 10000000) m = n; });
        if (m && m < b.kv) await kvSet(db, 'xl:fileno', String(m)).run(); }
    }
  } catch (e) { console.error('fx5After', e && e.message); }
  return out;
}
/* «جراحی انجام نشد»: back from the surgery list to booking when no session was saved */
async function fx5SurgCancel(db, req, role) {
  if (!['staff', 'surgery', 'consultant', 'manager'].includes(role)) return { ok: false, error: 'این کار با این ورود ممکن نیست.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'surgery') return { ok: false, error: 'این بیمار در کارتابل جراحی نیست.' };
  const sg = parse(o.surg, null) || {}; if (Number(o.surgN) > 0 || (sg.sessions || []).length) return { ok: false, error: 'برای این بیمار جلسه‌ی جراحی ثبت شده است؛ از «ادامه نمی‌دهد» استفاده کنید.' };
  const why = tcut(req.reason, 300); if (why.length < 3) return { ok: false, error: 'دلیل را بنویسید.' };
  const now = nowIso();
  await db.batch([db.prepare(`UPDATE plans SET queue='done', surgAt='' WHERE id=? AND queue='surgery'`).bind(o.id), closeTasks(db, o.id, ['book'], 'جایگزین شد'), taskIns(db, o, 'book', tehranDay(), tcut('جراحی انجام نشد: ' + why, 300)),
    db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, now, tcut((req._user && req._user.name) || req.by, 60), role, 'fx5sc', 'plan', 'جراحی انجام نشد؛ بیمار به نوبت‌دهی برگشت', tcut(why, 500)), bump(db)]);
  return { ok: true };
}
/* the JSON backup sends file contents in parts, so a large photo archive never breaks it */
const FX5_FILE_BUDGET = 120e6;
async function fx5Files(db, after, budget) {
  const meta = (await db.prepare('SELECT id, LENGTH(data) n FROM files WHERE id>? ORDER BY id').bind(String(after || '')).all()).results, take = []; let sum = 0, next = '';
  for (const m of meta) { if (take.length && sum + (Number(m.n) || 0) > budget) { next = take[take.length - 1]; break; } take.push(m.id); sum += Number(m.n) || 0; }
  const rows = []; for (let i = 0; i < take.length; i += 50) { const ids = take.slice(i, i + 50); rows.push(...(await db.prepare(`SELECT * FROM files WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all()).results); }
  return { rows, next };
}
async function fx5BackupFiles(db, req) { const r = await fx5Files(db, tcut(req.after, 80), Math.min(FX5_FILE_BUDGET, Math.max(1e6, Number(req.max) || 20e6))); return { ok: true, at: nowIso(), part: 'files', tables: { files: r.rows }, next: r.next }; }
