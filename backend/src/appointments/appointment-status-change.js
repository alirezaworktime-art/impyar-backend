/* apptSet: changes the status of an appointment (setAppointmentWithUndo); then uncovering, follow-up tasks, the next checkup and «فقط ایمپلنت», all on the same result */
async function apptSet(db, req) {
  /* fix7e: a cancelled / missed surgery appointment of a patient who left (lost / undecided) is not set back by hand */
  if (req && req.st === 'set' && !req.sms) { const a = await db.prepare('SELECT plan, kind, st FROM appts WHERE id=?').bind(String(req.aid || '')).first();
    if (a && a.plan && a.st !== 'set' && FX7E_BK.includes(a.kind)) { const o = await getRow(db, a.plan); if (o && ['lost', 'undecided'].includes(o.queue || '')) return { ok: false, error: o.queue === 'lost' ? 'بیمار انصراف داده است؛ اول انصراف را برگردانید یا او را دوباره به پزشک بفرستید.' : 'بیمار هنوز تصمیم نگرفته است؛ اول نتیجه‌ی مشاوره را ثبت کنید.' }; } }
  /* p5: implant removal / uncovering visit done */
  const r = await setAppointmentWithUndo(db, req); if (r && r.ok !== false && req.st === 'done' && req.aid) { try { const a = await db.prepare('SELECT plan, kind, doc FROM appts WHERE id=?').bind(String(req.aid)).first(); if (a && a.kind === 'rmv' && a.plan) { const o2 = await getRow(db, a.plan), pr2 = o2 ? parse(o2.pros, null) : null; if (pr2 && pr2.stage !== 'fail' && Array.isArray(pr2.fails) && pr2.fails.some(f => f.cont && !f.end && !f.removed)) await recordFailedImplantRemoval(db, o2, pr2, { by: a.doc || req.doc, note: 'نوبت برداشتن ایمپلنت انجام شد' }); else await fixReimplantDueDate(db, a.plan); } if (a && a.kind === 'uncover' && a.plan && Array.isArray(req.unc)) await recordUncoveredImplants(db, a.plan, req.unc, a.doc || req.doc); } catch (e) { console.error('p5 appt', e && e.message); } }
  /* fix7b: an appointment set back to «تعیین‌شده» reopens its follow-up task; another open task of the same kind is merged, not doubled */
  try { if (r && r.ok !== false && req && req.st === 'set' && req.aid) { const a = await db.prepare('SELECT plan, task FROM appts WHERE id=?').bind(String(req.aid)).first();
    const t = a && a.task ? await db.prepare('SELECT id, plan, kind, done FROM tasks WHERE id=?').bind(a.task).first() : null;
    if (t && !Number(t.done) && ['suture', 'uncover', 'impr'].includes(t.kind)) {
      const others = (await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?').bind(t.plan, t.kind, t.id).all()).results, now = nowIso(), ops = [];
      for (const x of others) { const booked = await db.prepare("SELECT id FROM appts WHERE task=? AND st='set' AND COALESCE(time,'')<>''").bind(x.id).first();
        if (booked) { ops.push(db.prepare("UPDATE tasks SET done=1, doneAt=?, note='نوبت دیگری برای همین کار تعیین شده' WHERE id=?").bind(now, t.id)); break; }
        ops.push(db.prepare("UPDATE tasks SET done=1, doneAt=?, note='ادغام با نوبت برگردانده‌شده' WHERE id=?").bind(now, x.id), db.prepare("UPDATE appts SET st='cancel' WHERE task=? AND st='set'").bind(x.id)); }
      if (ops.length) { ops.push(bump(db)); await db.batch(ops); } } } } catch (e) { console.error('fix7b apptSet', e && e.message); }
  /* fix7c A7: the next checkup is planned when this one is done */
  try {
    if (r && r.ok !== false && req.st === 'done' && req.aid) {
      const a = await db.prepare('SELECT plan, name, phone, day, task FROM appts WHERE id=?').bind(String(req.aid)).first();
      const t = a && a.task ? await db.prepare('SELECT kind FROM tasks WHERE id=?').bind(a.task).first() : null;
      if (t && t.kind === 'recall' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(a.plan).first()))
        await db.batch([db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(uuid(), a.plan, a.name || '', a.phone || '', 'recall', addMonths(12, isDay(a.day) ? a.day : undefined), nowIso(), 'چکاپ سالانه'), bump(db)]);
    }
  } catch (e) { console.error('fix7c recall', e && e.message); }
  /* fix7e: an appointment that reopens its own task (noshow / back to set) never leaves two open tasks of the same kind */
  if (r && r.ok !== false && req && req.aid && !req.sms) { try { const a = await db.prepare('SELECT task FROM appts WHERE id=?').bind(String(req.aid)).first(); const t = a && a.task ? await db.prepare('SELECT id, plan, kind, done FROM tasks WHERE id=?').bind(a.task).first() : null;
    if (t && t.plan && !Number(t.done) && await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?').bind(t.plan, t.kind, t.id).first()) await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=?").bind(nowIso(), 'همین کار باز است', t.id), bump(db)]); } catch (e) { console.error('fix7e appt task', e && e.message); } }
  /* pl11: «فقط ایمپلنت» — no prosthesis stage / tasks */
  try { if (r && r.ok !== false && req.aid) { const a = await db.prepare('SELECT plan FROM appts WHERE id=?').bind(String(req.aid)).first(); if (a && a.plan) await clearImplantOnlyProsthesis(db, a.plan); } } catch (e) { console.error('pl11 appt', e && e.message); }
  return r;
}
/* which abutments were uncovered, and by whom */
async function recordUncoveredImplants(db, id, teeth, by) {
  const o = await getRow(db, id); if (!o) return; const pr = parse(o.pros, null) || { log: [] }; const sg = parse(o.surg, null) || {}, all = new Set(); (sg.sessions || []).forEach(s => Object.keys(s.imp || {}).forEach(k => all.add(k)));
  const T = teeth.slice(0, 32).map(v => tcut(v, 4)).filter(v => all.has(v)); if (!T.length) return; const now = nowIso(); pr.unc = pr.unc || {}; T.forEach(k => { pr.unc[k] = { at: now, by: tcut(by, 60) }; });
  pr.log = (pr.log || []).concat([{ k: pr.stage || 'heal', at: now, by: tcut(by, 60), note: 'آنکاوری — دندان ' + T.join('، ') }]).slice(-80);
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
}