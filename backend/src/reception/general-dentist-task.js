/* ---------- m50a (owner, 2026-11-18):
   (A) a plan saved with h.gen («بیمار نیاز به مشاوره‌ی دندانپزشک عمومی دارد») makes one reception task of kind «gen» (once per file); unticking closes an open one;
   (B) reception queue: a patient waiting for discharge (surgery done, not discharged) carries «owe» = what the discharge gate still asks for (paymentShortageForStep step dis). ---------- */
async function syncGeneralDentistTask(db, id, h, name) { /* folded (step2 batch 6): m50b → m50a */
  /* m50b: «ارجاع به پزشک دیگر» (h.rdoc, h.rdocN): reception gets the same task as for the general-dentist visit; the text says what it is (works on a copy of h) */
  h = Object.assign({}, h || {});
  if (h.rdoc) { const rd = 'ارجاع به پزشک دیگر' + (h.rdocN ? ': ' + tcut(h.rdocN, 80) : ''); h.genN = [h.gen ? 'ویزیت دندانپزشک عمومی' + (h.genN ? ' (' + tcut(h.genN, 80) + ')' : '') : '', rd].filter(Boolean).join(' · '); h.gen = 1; }
  const OFF = 'گزینه‌ی مشاوره‌ی عمومی برداشته شد', on = !!(h && h.gen), ex = await db.prepare("SELECT id, done, note FROM tasks WHERE plan=? AND kind='gen' ORDER BY created DESC").bind(id).first();
  if (on && (!ex || (Number(ex.done) && ex.note === OFF))) await db.batch([taskIns(db, { id, name: tcut(name || (h && h.name) || '', 120) }, 'gen', tehranDay(), tcut((h && h.genN) || '', 200), tcut((h && h.phone) || '', 30)), bump(db)]);
  else if (!on && ex && !Number(ex.done)) await db.batch([db.prepare('UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=? AND done=0').bind(nowIso(), OFF, ex.id), bump(db)]);
}
/* save: the m50a (A) gen-task layer was folded into finance/021-pros2.js (step2 batch 13) */
/* buildRoleQueue: the m50a (B) owe layer was folded into core/001-core2.js */
