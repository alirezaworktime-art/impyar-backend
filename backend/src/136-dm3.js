/* ---- dm3 (owner, 2026-11-24): demo — no «سایر کلینیک‌ها», no «تعامل لابراتوار و پزشک»; booking task after the impression ---- */
{ const _r3 = arc6Route; arc6Route = async function (db, req, role) {
  if (role === 'oclin' || role === 'lfdoc' || role === 'lflab') return { ok: false, error: 'این کارتابل در این نسخه نیست.' };
  const a = String(req && req.action || ''); if (a === 'oc' || a === 'lf' || a === 'lfPw') return { ok: false, error: 'این بخش در این نسخه نیست.' };
  const r = await _r3.apply(this, arguments);
  try { if (a === 'lb' && req.op === 'arrived' && r && r.ok) { const l = await db.prepare('SELECT plan FROM labs WHERE id=?').bind(String(req.lid || '')).first();
    if (l && l.plan && await db.prepare("SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('tryin','rabt','deliv','rscr')").bind(l.plan, tehranDay()).first())
      await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='نوبت از قبل داده شده' WHERE plan=? AND kind='labready' AND done=0").bind(nowIso(), l.plan), bump(db)]); } } catch (e) { console.error('dm3 arrived', e && e.message); }
  return r; }; }
async function dm3Book(db, o, pr, due) { try {
  if (await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0").bind(o.id).first()) return;
  if (await db.prepare("SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('tryin','rabt','deliv','rscr')").bind(o.id, tehranDay()).first()) return;
  const lf = lbFor(pr), to = lf === 'abut' ? 'rabt' : PR2_FOR.includes(lf) ? lf : 'tryin';
  await db.batch([taskIns(db, o, 'labready', tehranDay(), 'نوبت بعدی پروتز را بدهید (کار تا ' + due + ' از لابراتوار می‌رسد)|' + (PR2_AK[to] || 'tryin') + '|' + to), bump(db)]); } catch (e) { console.error('dm3 book', e && e.message); } }

