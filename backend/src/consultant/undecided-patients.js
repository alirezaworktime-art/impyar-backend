/* ---- consultant: patient did not decide yet ---- */
async function undecided(db, req) { /* folded (step2 batch 6): base → fix7a post */
  const r0 = await save(db, req.record);
  let out;
  if (!r0.ok) out = r0;
  else {
    const o = await getRow(db, r0.id);
    const reason = tcut(req.reason, 40), note = tcut(req.note, 500), now = nowIso();
    const lost = Object.assign(parse(o.lost, {}) || {}, { r: reason, note, at: now, by: tcut(req.by, 60) });
    const ops = [db.prepare(`UPDATE plans SET queue='undecided', lost=? WHERE id=?`).bind(JSON.stringify(lost), o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'جایگزین شد'),
      taskIns(db, o, 'fol1', addDays(7), reason), taskIns(db, o, 'fol4', addDays(28), reason), bump(db)];
    await db.batch(ops);
    out = { ok: true, id: o.id };
  }
  /* fix7a W10: undecided (consultant) — no surgery booking stays open */
  if (out && out.ok !== false && out.id) { try { await closeSurgeryBookingOfPatient(db, out.id); } catch (e) { console.error('fx7a undecided', e && e.message); } }
  return out;
}
async function bookLost(db, req) { /* folded (step2 batch 6): base → fix7a post */
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (!['', 'done'].includes(o.queue || '')) return { ok: false, error: 'این بیمار در کارتابل است؛ از آنجا تعیین تکلیف کنید.' };
  const lost = parse(o.lost, {}) || {}; lost.closed = nowIso(); lost.cr = 'نوبت جراحی نگرفت'; lost.by = tcut(req.by, 60);
  lost.ca = (await db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay()).all()).results.map(x => x.id);
  await db.batch([db.prepare(`UPDATE plans SET queue='lost', lost=? WHERE id=? AND (queue IS NULL OR queue IN ('','done'))`).bind(JSON.stringify(lost), o.id), closeTasks(db, o.id, ['book'], 'انصراف؛ نوبت نگرفت'), db.prepare(`UPDATE appts SET st='cancel' WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay()), bump(db)]);
  const out = { ok: true };
  /* fix7a: A4/A11 past surgery appointments too; A7b prosthesis-only patient: impression task and prosthesis row closed (bookUndo brings them back) — row read again */
  try { const o = await getRow(db, req.id); if (!o || o.queue !== 'lost') return out;
    const lost = parse(o.lost, {}) || {}; const past = await cancelOpenSurgeryAppointments(db, o.id, tehranDay());
    if (past.length) lost.ca = (Array.isArray(lost.ca) ? lost.ca : []).concat(past).slice(0, 20);
    const tk = (await db.prepare(`SELECT id FROM tasks WHERE plan=? AND done=0 AND kind IN ('impr','reno','labready','uncover')`).bind(o.id).all()).results.map(x => x.id);
    const ops = tk.map(x => db.prepare(`UPDATE tasks SET done=1, doneAt=?, note='انصراف؛ نوبت نگرفت' WHERE id=?`).bind(nowIso(), x));
    if (tk.length) lost.f7t = tk.slice(0, 40);
    const pr = parse(o.pros, null);
    if (pr && fx7aPOnly(o) && !['done', 'pause'].includes(pr.stage)) { lost.f7p = o.pros; const now = nowIso(); pr.prev = pr.stage; pr.pause = { at: now, by: tcut(req.by, 60), stop: now, stopBy: tcut(req.by, 60), note: 'انصراف بیمار «فقط پروتز»' }; pr.stage = 'pause'; pr.at = now; (pr.log = pr.log || []).push({ k: 'pause', at: now, by: tcut(req.by, 60) || 'منشی', note: 'بیمار «فقط پروتز» انصراف داد؛ درمان پروتز ادامه نمی‌یابد' }); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); }
    ops.push(db.prepare('UPDATE plans SET lost=? WHERE id=?').bind(JSON.stringify(lost), o.id), bump(db));
    await db.batch(ops);
  } catch (e) { console.error('fx7a bookLost', e && e.message); }
  return out;
}
async function bookUndo(db, req) { /* folded (step2 batch 6): fix7a pre-read → base → fix7a post */
  const o0 = await getRow(db, req.id), l0 = o0 ? (parse(o0.lost, {}) || {}) : {}; /* fix7a: the row before the undo (its f7t / f7p) */
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const lost = parse(o.lost, {}) || {};
  if (o.queue !== 'lost' || lost.cr !== 'نوبت جراحی نگرفت' || !lost.closed || Date.now() - Date.parse(lost.closed) > 864e5) return { ok: false, error: 'این انصراف دیگر قابل برگرداندن نیست.' };
  const ca = Array.isArray(lost.ca) ? lost.ca.slice(0, 20) : []; delete lost.closed; delete lost.cr; delete lost.ca;
  await db.batch([...ca.map(x => db.prepare(`UPDATE appts SET st='set' WHERE id=? AND st='cancel'`).bind(String(x))), db.prepare(`UPDATE plans SET queue='done', lost=? WHERE id=? AND queue='lost'`).bind(Object.keys(lost).length ? JSON.stringify(lost) : null, o.id), db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE plan=? AND kind='book' AND note='انصراف؛ نوبت نگرفت'`).bind(o.id), bump(db)]);
  const out = { ok: true };
  /* fix7a: the tasks and the prosthesis row bookLost closed come back */
  if (o0) { try { const ops = [];
      (Array.isArray(l0.f7t) ? l0.f7t : []).slice(0, 40).forEach(x => ops.push(db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE id=? AND plan=? AND note='انصراف؛ نوبت نگرفت'`).bind(String(x), o0.id)));
      if (l0.f7p) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(String(l0.f7p), o0.id));
      const o1 = await getRow(db, o0.id), l1 = o1 ? (parse(o1.lost, {}) || {}) : {}; delete l1.f7t; delete l1.f7p;
      ops.push(db.prepare('UPDATE plans SET lost=? WHERE id=?').bind(Object.keys(l1).length ? JSON.stringify(l1) : null, o0.id), bump(db)); await db.batch(ops);
    } catch (e) { console.error('fx7a bookUndo', e && e.message); } }
  return out;
}
async function applyUndecidedChoice(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'undecided') return { ok: false, error: 'این بیمار دیگر در فهرست «تصمیم نگرفت» نیست؛ صفحه را تازه کنید.' };
  const lost = parse(o.lost, {}) || {};
  if (req.to === 'back') {
    const tdx = tehranDay(), hasB = await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(o.id).first();
    await db.batch([db.prepare(`UPDATE plans SET queue='done', doneAt=?, doneDay=? WHERE id=?`).bind(nowIso(), tdx, o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'بیمار تلفنی پذیرفت'), ...(hasB ? [] : [taskIns(db, o, 'book', tdx, 'نوبت جراحی (بیمار تلفنی پذیرفت)')]), bump(db)]);
    return { ok: true };
  }
  if (req.to === 'lost') {
    lost.closed = nowIso(); lost.cr = tcut(req.reason, 40) || lost.r || ''; lost.cnote = tcut(req.note, 500);
    await db.batch([db.prepare(`UPDATE plans SET queue='lost', lost=? WHERE id=?`).bind(JSON.stringify(lost), o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'انصراف قطعی'), bump(db)]);
    return { ok: true };
  }
  return { ok: false, error: 'عملیات نامعتبر' };
}
