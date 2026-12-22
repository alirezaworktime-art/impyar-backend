/* ---------- lab7 (owner, 2026-11-03): fixes from the lab sweep (docs: implant/audits/2026-11-03-lab6.md) ---------- */

/* taskDone: closes a follow-up task or takes that back: all checks first, then the write */
async function taskDone(db, req) {
  /* m18 (owner, 2026-11-12) (1): booking-type tasks are no longer closed by a bare «انجام شد»: the task closes with an appointment, or with «بیمار نمی‌آید» + reason, or is moved to a later day (suture / uncover can also be closed as «بیمار آمد؛ انجام شد») */
  const t18 = await db.prepare('SELECT id, plan, kind, done, due FROM tasks WHERE id=?').bind(String((req && req.id) || '')).first();
  if (t18 && !t18.done && M18_BOOK.includes(t18.kind)) {
    if (req.how === 'later') { const n = Math.round(Number(req.days)); if (!(n >= 1 && n <= 90)) return { ok: false, error: 'روز پیگیری را انتخاب کنید (۱ تا ۹۰ روز بعد).' };
      const due = addDays(n); await db.batch([db.prepare('UPDATE tasks SET due=? WHERE id=? AND done=0').bind(due, t18.id), bump(db)]); return { ok: true, later: due }; }
    if (req.how === 'no') { const why = tcut(req.why, 150).trim(); if (why.length < 3) return { ok: false, error: 'دلیل نیامدن بیمار را بنویسید.' }; req = Object.assign({}, req, { note: M18_NO + why }); } /* the rest runs on this copy with the reason as note */
    else if (!(req.how === 'did' && (t18.kind === 'suture' || t18.kind === 'uncover'))) /* 'did' of suture / uncover: the visit really happened → goes on */
      return { ok: false, error: 'این کار با «انجام شد» بسته نمی‌شود تا بیمار گم نشود: نوبت بدهید، یا «بیمار نمی‌آید» را با دلیل ثبت کنید، یا روز پیگیری را عوض کنید. (اگر این پیام را می‌بینید صفحه را تازه کنید.)' };
  }
  /* fix7e: undo of a done task — not when the same kind is already open for the patient (duplicate), and a surgery booking is not reopened for a patient who is in / past surgery */
  if (req && req.undo) {
    const t = await db.prepare('SELECT id, plan, kind, done FROM tasks WHERE id=?').bind(String(req.id || '')).first();
    if (t && t.plan && Number(t.done)) {
      if (await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?').bind(t.plan, t.kind, t.id).first()) return { ok: false, error: 'همین کار برای این بیمار باز است؛ برگرداندن لازم نیست.' };
      if (['fol1', 'fol4', 'fol3'].includes(t.kind)) { const o = await getRow(db, t.plan); if (o && o.queue !== 'undecided') return { ok: false, error: 'بیمار دیگر در فهرست «مردد» نیست؛ پیگیری مردد دوباره باز نمی‌شود.' }; }
      if (t.kind === 'book') { const o = await getRow(db, t.plan); if (o && ['surgery', 'surgpart', 'surgdone'].includes(o.queue || '')) return { ok: false, error: 'بیمار به جراحی ارجاع شده یا جراحی شده است؛ نوبت‌دهی جراحی دوباره باز نمی‌شود.' }; }
    }
  }
  /* fix7b W4 (follow-up): «undo» of a closed follow-up does not create a second open one of the same kind */
  if (req && req.undo) { const t = await db.prepare('SELECT plan, kind, due FROM tasks WHERE id=?').bind(String(req.id || '')).first();
    if (t && t.plan && ['numb', 'week', 'suture', 'uncover', 'impr'].includes(t.kind)) { const sameDay = t.kind === 'numb' || t.kind === 'week';
      const ex = await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?' + (sameDay ? ' AND due=?' : '')).bind(...[t.plan, t.kind, String(req.id || '')].concat(sameDay ? [t.due] : [])).first();
      if (ex) return { ok: false, error: 'برای این بیمار همین کار یک مورد باز دیگر دارد؛ برگرداندن لازم نیست.' }; } }
  /* lab7: the write itself, with the appointment of the task and the next follow-up */
  if (req.undo) { const t0 = await db.prepare('SELECT plan FROM tasks WHERE id=?').bind(String(req.id || '')).first(); if (t0 && t0.plan) { const pq = await db.prepare('SELECT queue FROM plans WHERE id=?').bind(t0.plan).first(); if (pq && pq.queue === 'lost') return { ok: false, error: 'بیمار انصراف داده؛ از «برگرداندن انصراف» استفاده کنید' }; } }
  const r = await db.prepare(`UPDATE tasks SET done=?, doneAt=?, note=?, by=? WHERE id=?`).bind(req.undo ? 0 : 1, req.undo ? '' : nowIso(), tcut(req.note, 300), tcut(req.by, 60), String(req.id || '')).run();
  if (!r.meta.changes) return { ok: false, error: 'این مورد پیدا نشد.' };
  const tk = await db.prepare('SELECT * FROM tasks WHERE id=?').bind(String(req.id || '')).first();
  await db.prepare(`UPDATE appts SET st=? WHERE task=? AND st IN ('set','done')`).bind(req.undo ? 'set' : 'done', String(req.id || '')).run();
  if (tk && tk.kind === 'fol4' && !req.undo) { const po = await getRow(db, tk.plan); if (po && po.queue === 'undecided' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='fol3' AND done=0`).bind(tk.plan).first())) await taskIns(db, po, 'fol3', addDays(60), (parse(po.lost, {}) || {}).r || '').run(); }
  if (tk && tk.kind === 'recall' && !req.undo && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(tk.plan).first()))
    await db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(uuid(), tk.plan, tk.name, tk.phone, 'recall', addMonths(12, isDay(tk.due) && tk.due > addMonths(-1) ? tk.due : undefined), nowIso(), 'چکاپ سالانه').run();
  await bump(db).run();
  return { ok: true };
}