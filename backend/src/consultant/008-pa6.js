/* ---------- pa6: an undecided patient who accepts later goes back to the consultant (sign + pay) when the plan was never confirmed ---------- */
async function undecidedSet(db, req) {
  if (req.to === 'back') {
    const o = await getRow(db, req.id);
    if (o && o.queue === 'undecided' && (!['confirmed', 'modified'].includes(o.status) || (o.status === 'modified' && (parse(o.data, {}) || {}).fx4chg))) {
      await db.batch([db.prepare(`UPDATE plans SET queue='consult', consultAt=? WHERE id=?`).bind(nowIso(), o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'بیمار تلفنی پذیرفت'), bump(db)]);
      return { ok: true, to: 'consult' };
    }
  }
  return undecidedSet0(db, req);
}