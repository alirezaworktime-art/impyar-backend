/* ---- pl11 (owner, 2026-11-05): reception «فقط ایمپلنت» (surgery only; no prosthesis stage, impression or lab tasks) and «فقط اوردنچر» ---- */
const pl11IO = o => { try { return !!(((parse(o && o.data, {}) || {}).h || {}).iOnly); } catch (e) { return false; } };
async function pl11Clean(db, id) {
  if (!id) return; const o = await getRow(db, String(id)); if (!o || !pl11IO(o)) return;
  await db.batch([db.prepare('UPDATE plans SET pros=NULL WHERE id=? AND pros IS NOT NULL').bind(o.id), closeTasks(db, o.id, ['impr', 'labready', 'pcall', 'pweek', 'pfail'], 'فقط ایمپلنت — پروتز جای دیگر'), bump(db)]);
}
surgSave = (orig => async function (db, req) { const r = await orig.apply(this, arguments); try { if (r && r.ok !== false) await pl11Clean(db, req.id); } catch (e) { console.error('pl11 surg', e && e.message); } return r; })(surgSave);
apptSet = (orig => async function (db, req) { const r = await orig.apply(this, arguments); try { if (r && r.ok !== false && req.aid) { const a = await db.prepare('SELECT plan FROM appts WHERE id=?').bind(String(req.aid)).first(); if (a && a.plan) await pl11Clean(db, a.plan); } } catch (e) { console.error('pl11 appt', e && e.message); } return r; })(apptSet);
prosSet = (orig => async function (db, req) { try { const o = await getRow(db, String((req && req.id) || '')); if (o && pl11IO(o)) return { ok: true, skipped: 'iOnly' }; } catch (e) { } return orig.apply(this, arguments); })(prosSet);
prosAct = (orig => async function (db, req) { try { const o = await getRow(db, String((req && req.id) || '')); if (o && pl11IO(o)) return { ok: false, error: 'این بیمار «فقط ایمپلنت» است؛ پروتز در جای دیگر انجام می‌شود.' }; } catch (e) { } return orig.apply(this, arguments); })(prosAct);
