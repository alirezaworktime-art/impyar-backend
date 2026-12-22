/* ---------- appt1 (owner, 2026-10-30): reception «نوبت‌دهی» (surgery / prosthesis modes), booked-appointments list, per-kind referral to the doctor.
   appts.ref / refBy: the reception referred this appointment to the doctor (today). The doctor's cartable shows only referred appointments
   (surgery appointments keep their own path: toSurgery). Prosthesis kinds also set plans.pref (the existing prosthesis referral). ---------- */
let AP1_READY = false;
async function initAppointmentReferral(db) { if (AP1_READY) return; for (const c of ['ref TEXT', 'refBy TEXT']) { try { await db.prepare('ALTER TABLE appts ADD COLUMN ' + c).run(); } catch (e) { } } AP1_READY = true; }
const AP1_SG = ['surg', 'tooth', 'soft'], AP1_PR = ['impr', 'tryin', 'rabt', 'deliv', 'rscr', 'rpr', 'pother', 'chkp', 'check'];
async function apptRef(db, req, role) {
  await initAppointmentReferral(db); await initProsthesisReferrals(db);
  if (role !== 'staff') return { ok: false, error: 'ارجاع نوبت با ورود منشی است.' };
  const a = await db.prepare('SELECT * FROM appts WHERE id=?').bind(String(req.aid || '')).first();
  if (!a) return { ok: false, error: 'این نوبت پیدا نشد.' };
  const op = req.op === 'clear' ? 'clear' : 'set', td = tehranDay(), by = tcut(req.by, 60), now = nowIso();
  if (op === 'set') {
    if (a.st !== 'set') return { ok: false, error: 'این نوبت بسته شده است.' };
    if (a.day !== td) return { ok: false, error: 'ارجاع فقط در روز نوبت ممکن است.' }; /* sec8 P4 */
    if (AP1_SG.includes(a.kind)) return { ok: false, error: 'برای جراحی از «ارجاع به جراح» استفاده کنید.' };
    if (a.ref) return { ok: true, dup: true };
    const ops = [db.prepare('UPDATE appts SET ref=?, refBy=? WHERE id=?').bind(now, by, a.id)];
    if (a.plan && AP1_PR.includes(a.kind)) {
      const o = await getRow(db, a.plan);
      if (o && o.queue !== 'lost') { const old = parse(o.pref, null); if (!(old && old.day === td && old.aid && old.aid !== a.id)) ops.push(db.prepare('UPDATE plans SET pref=? WHERE id=?').bind(JSON.stringify({ day: td, at: now, by, aid: a.id, kind: a.kind }), o.id)); }
    }
    ops.push(bump(db)); await db.batch(ops);
    return { ok: true };
  }
  const ops = [db.prepare('UPDATE appts SET ref=NULL, refBy=NULL WHERE id=?').bind(a.id)];
  if (a.plan) ops.push(db.prepare(`UPDATE plans SET pref=NULL WHERE id=? AND pref IS NOT NULL AND json_valid(pref) AND json_extract(pref,'$.aid')=?`).bind(a.plan, a.id));
  ops.push(bump(db)); await db.batch(ops);
  return { ok: true };
}
/* the doctor's cartable: surgery appointments as before; everything else only when the reception referred it */
const isApptForSurgeryRole = x => AP1_SG.includes(x.kind) || !!x.ref;
