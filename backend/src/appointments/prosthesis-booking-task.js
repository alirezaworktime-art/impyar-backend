/* ---- dm3 (owner, 2026-11-24): demo — no «سایر کلینیک‌ها», no «تعامل لابراتوار و پزشک»; booking task after the impression ---- */
/* routeEarlyActions: the dm3 layer was folded into archive/036-arc6.js */
async function addProsthesisBookingTask(db, o, pr, due) { try {
  if (await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0").bind(o.id).first()) return;
  if (await db.prepare("SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('tryin','rabt','deliv','rscr')").bind(o.id, tehranDay()).first()) return;
  const lf = nextLabOrderPurpose(pr), to = lf === 'abut' ? 'rabt' : PR2_FOR.includes(lf) ? lf : 'tryin';
  await db.batch([taskIns(db, o, 'labready', tehranDay(), 'نوبت بعدی پروتز را بدهید (کار تا ' + due + ' از لابراتوار می‌رسد)|' + (PR2_AK[to] || 'tryin') + '|' + to), bump(db)]); } catch (e) { console.error('dm3 book', e && e.message); } }

