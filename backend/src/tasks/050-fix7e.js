/* ---- fix7e (2026-11-04): walker rv5 on the fix7d chain — task undo, prosthesis-only flag on re-referral, reviving a lost patient's surgery booking, stock move count.
   Wrappers only (binding reassigned): taskDone, queueReopen, apptSet, invMove, confirm. ---- */
const FX7E_BK = ['surg', 'tooth', 'soft'];
/* fix7e: undo of a done task — not when the same kind is already open for the patient (duplicate), and a surgery booking is not reopened for a patient who is in / past surgery */
{ const _td7e = taskDone; taskDone = async function (db, req) {
  if (req && req.undo) {
    const t = await db.prepare('SELECT id, plan, kind, done FROM tasks WHERE id=?').bind(String(req.id || '')).first();
    if (t && t.plan && Number(t.done)) {
      if (await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?').bind(t.plan, t.kind, t.id).first()) return { ok: false, error: 'همین کار برای این بیمار باز است؛ برگرداندن لازم نیست.' };
      if (['fol1', 'fol4', 'fol3'].includes(t.kind)) { const o = await getRow(db, t.plan); if (o && o.queue !== 'undecided') return { ok: false, error: 'بیمار دیگر در فهرست «مردد» نیست؛ پیگیری مردد دوباره باز نمی‌شود.' }; }
      if (t.kind === 'book') { const o = await getRow(db, t.plan); if (o && ['surgery', 'surgpart', 'surgdone'].includes(o.queue || '')) return { ok: false, error: 'بیمار به جراحی ارجاع شده یا جراحی شده است؛ نوبت‌دهی جراحی دوباره باز نمی‌شود.' }; }
    }
  }
  return _td7e.apply(this, arguments); }; }
/* fix7e: «ارسال به پزشک» keeps «فقط پروتز» for a patient whose prosthesis case started without surgery here (the reception form does not re-tick it) */
{ const _qr7e = queueReopen; queueReopen = async function (db, id, p) {
  try { const o = await getRow(db, tcut(id, 60));
    if (o && fx7aPOnly(o) && !(p && p.pOnly)) { const sg = parse(o.surg, null) || {}; const pr = parse(o.pros, null);
      if (pr && pr.stage && !(sg.sessions || []).some(s => Object.keys(s.imp || {}).length)) p = Object.assign({}, p || {}, { pOnly: 1 }); } } catch (e) { console.error('fix7e reopen', e && e.message); }
  return _qr7e.call(this, db, id, p); }; }
/* fix7e: a cancelled / missed surgery appointment of a patient who left (lost / undecided) is not set back by hand */
{ const _as7e = apptSet; apptSet = async function (db, req) {
  if (req && req.st === 'set' && !req.sms) { const a = await db.prepare('SELECT plan, kind, st FROM appts WHERE id=?').bind(String(req.aid || '')).first();
    if (a && a.plan && a.st !== 'set' && FX7E_BK.includes(a.kind)) { const o = await getRow(db, a.plan); if (o && ['lost', 'undecided'].includes(o.queue || '')) return { ok: false, error: o.queue === 'lost' ? 'بیمار انصراف داده است؛ اول انصراف را برگردانید یا او را دوباره به پزشک بفرستید.' : 'بیمار هنوز تصمیم نگرفته است؛ اول نتیجه‌ی مشاوره را ثبت کنید.' }; } }
  const out = await _as7e.apply(this, arguments);
  /* fix7e: an appointment that reopens its own task (noshow / back to set) never leaves two open tasks of the same kind */
  if (out && out.ok !== false && req && req.aid && !req.sms) { try { const a = await db.prepare('SELECT task FROM appts WHERE id=?').bind(String(req.aid)).first(); const t = a && a.task ? await db.prepare('SELECT id, plan, kind, done FROM tasks WHERE id=?').bind(a.task).first() : null;
    if (t && t.plan && !Number(t.done) && await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?').bind(t.plan, t.kind, t.id).first()) await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=?").bind(nowIso(), 'همین کار باز است', t.id), bump(db)]); } catch (e) { console.error('fix7e appt task', e && e.message); } }
  return out; }; }
/* fix7e: a stock move with a wrong count is refused before the item is looked up (no empty item is created) */
{ const _im7e = invMove; invMove = async function (db, req) {
  const type = ['in', 'out', 'adj', 'ret', 'waste'].includes(req && req.type) ? req.type : '';
  if (type && req && !req.item && req.spec) { const n = parseInt(toEnD(req.n), 10); if (!isFinite(n) || n < 0 || n > 100000 || (type !== 'adj' && n === 0)) return { ok: false, error: 'تعداد را درست وارد کنید.' }; }
  return _im7e.apply(this, arguments); }; }
/* fix7e: the consultant confirms (again) a plan of a patient who is already in the surgery room — no surgery booking task / «surgery today» appointment */
{ const _cf7e = confirm; confirm = async function (db, req) {
  const rec = req && req.record, o = rec && rec.id ? await getRow(db, String(rec.id)) : null;
  if (o && o.queue === 'surgery' && req.next) req = Object.assign({}, req, { next: '' });
  return _cf7e.call(this, db, req); }; }
