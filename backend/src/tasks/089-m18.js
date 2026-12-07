/* ---- m18 (owner, 2026-11-12, from the flow audit of m17): (1) booking-type tasks are no longer closed by a bare «انجام شد»: the task closes with an appointment, or with «بیمار نمی‌آید» + reason (then the patient is listed in «بازگشت بیماران» at once), or is moved to a later day (suture / uncover can also be closed as «بیمار آمد؛ انجام شد»); (2) a confirmed plan the doctor changes before surgery goes to the consultant's inbox by itself; (3) «بازگشت بیماران» is not limited to one year and 600 rows; (4) the «وصول مانده» task closes by itself when the balance is paid ---- */
const M18_BOOK = ['book', 'reno', 'impr', 'uncover', 'suture', 'labready', 'pfail', 'repair'], M18_NO = 'بیمار نمی‌آید: ';
/* (2) the doctor (or anyone) changes the treatments or the total of a confirmed plan before surgery → the consultant confirms it again */
{ const _s = save; save = async function (db, rec, extra) { const r = await _s.apply(this, arguments);
  try { if (r && r.ok && !r.stale && !extra && r.status === 'modified') { const o = await getRow(db, r.id), d = o ? (parse(o.data, {}) || {}) : {};
    if (o && d.fx4chg && (!o.queue || o.queue === 'done') && !Number(o.surgN)) { await db.batch([db.prepare("UPDATE plans SET queue='consult', consultAt=? WHERE id=?").bind(nowIso(), o.id), bump(db)]); r.toConsult = 1; } } } catch (e) { }
  return r; }; }
/* (3) patients whose booking task was closed with «بیمار نمی‌آید» and who got no task or appointment since */
/* winback: folded into finance/021-pros2.js */
/* (4) «وصول مانده» closes when nothing is left to collect (cheques in hand count as paid, as everywhere) */
{ const _p = payAdd; payAdd = async function (db, req) { const r = await _p.apply(this, arguments);
  try { if (r && r.ok && req && req.id) { const tk = await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='collect' AND done=0").bind(String(req.id)).all();
    if (tk.results.length) { const o = await getRow(db, req.id), b = o ? await fx4Bal(db, o) : null;
      if (b && b.rest <= 0) { const now = nowIso(); await db.batch([...tk.results.map(t => db.prepare("UPDATE tasks SET done=1, doneAt=?, note=?, by=? WHERE id=? AND done=0").bind(now, 'مانده پرداخت شد', tcut((req.pay || {}).by, 60), t.id)), bump(db)]); r.collectClosed = tk.results.length; } } } } catch (e) { }
  return r; }; }
