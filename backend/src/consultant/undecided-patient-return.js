/* ---------- pa6: an undecided patient who accepts later goes back to the consultant (sign + pay) when the plan was never confirmed ---------- */
async function undecidedSet(db, req) { /* folded (step2 batch 6): fix7a R4 → pa6 → applyUndecidedChoice → fix7a W10 */
  if (req && req.to === 'back') { const o = await getRow(db, req.id); const l = o ? (parse(o.lost, {}) || {}) : {};
    if (o && o.queue === 'undecided' && l.left && !fx7aConf(o)) { /* fix7a R4: left before the plan was finished → back to the plan doctor (or the consultant if the plan was already made) */
      const to = ['waiting', 'reviewing'].includes(l.left) ? 'waiting' : 'consult', now = nowIso();
      delete l.left; l.back = now;
      await db.batch([db.prepare(`UPDATE plans SET queue=?, ${to === 'waiting' ? 'queuedAt' : 'consultAt'}=?, lost=? WHERE id=? AND queue='undecided'`).bind(to, now, JSON.stringify(l), o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'بیمار برگشت'), bump(db)]);
      return { ok: true, to }; } }
  if (req.to === 'back') {
    const o = await getRow(db, req.id);
    if (o && o.queue === 'undecided' && (!['confirmed', 'modified'].includes(o.status) || (o.status === 'modified' && (parse(o.data, {}) || {}).fx4chg))) {
      await db.batch([db.prepare(`UPDATE plans SET queue='consult', consultAt=? WHERE id=?`).bind(nowIso(), o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'بیمار تلفنی پذیرفت'), bump(db)]);
      return { ok: true, to: 'consult' };
    }
  }
  const out = await applyUndecidedChoice(db, req);
  /* fix7a W10: «انصراف قطعی» — no surgery booking stays open */
  if (out && out.ok !== false && req && req.to === 'lost') { try { await closeSurgeryBookingOfPatient(db, req.id, 1); } catch (e) { console.error('fx7a undecidedSet', e && e.message); } }
  return out;
}