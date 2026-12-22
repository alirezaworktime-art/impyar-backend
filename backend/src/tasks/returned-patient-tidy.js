/* ---- dm5 (owner, 2026-11-24): a patient who came back from «انصراف» — no stale «paylost» task, and an open refund is not forgotten ---- */
async function tidyReturnedPatient(db, id) { const o = await getRow(db, String(id || '')); if (!o || o.queue === 'lost') return;
  await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='بیمار برگشت' WHERE plan=? AND kind='paylost' AND done=0").bind(nowIso(), o.id), bump(db)]);
  const rf = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st='open'").bind(o.id).first();
  if (rf && Number(rf.s) > 0) await addCollectionTask(db, o.id, 'بیمار برگشته ولی استرداد باز ' + Number(rf.s) + ' تومان دارد؛ حسابداری استرداد را لغو کند یا بپردازد'); }
/* handle: the dm5 layer was folded into core/022-xl3.js */
