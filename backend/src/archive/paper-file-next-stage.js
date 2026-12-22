/* ---- arc8 (owner, 2026-11-05): paper files — per-treatment discount stored on each line (ds), extraction 1/2/3, and the
   «بیمار در انتظار چه مرحله‌ای است» box editable on edit: a changed stage updates plans.pros and the follow-up task. ---- */
function cleanPaperLineDiscount(x) {
  if (!x || typeof x !== 'object') return undefined; const one = p => { p = p && typeof p === 'object' ? p : {}; const v = Math.max(0, Number(normalizeDigitsAndTrim(String(p.v == null ? '' : p.v))) || 0); return { m: p.m === 'p' ? 'p' : 'a', v: p.m === 'p' ? Math.min(100, v) : Math.round(v) }; };
  const o = { c: one(x.c), d: one(x.d), t: one(x.t) }; return o.c.v || o.d.v || o.t.v ? o : undefined;
}
/* edit: a changed open / stage → pros + follow-up task, the same rules as a new paper file */
async function changePaperFileNextStage(db, o, a0, a, lines, h, who, now, td) {
  const keep = { open: a0.open, type: a0.type, stage: a0.stage };
  if (a.open === undefined) return keep;
  const open = !!a.open, type = PR2_TYPES.includes(a.type) ? a.type : 'fix', P = getProsthesisPath(type);
  const want = open ? String(a.stage || '') : '';
  if (!!a0.open === open && String(a0.stage || '') === want && (a0.type || 'fix') === type) return keep;
  let st = want, task = '', mo = 0;
  if (open) { if (ARC6_ST[st]) { [task, mo] = ARC6_ST[st]; st = P.includes('heal') ? 'heal' : P[0]; } else if (!P.includes(st) || st === 'done') return { err: 'مرحله‌ی بعدی بیمار را انتخاب کنید.' }; }
  const last = lines.map(l => l.day).sort().pop() || td;
  let due = isDay(a.due) ? a.due : (task === 'suture' ? addDays(14, last) : addMonths(mo || 3, last)); if (due < td) due = td;
  const pr0 = parse(o.pros, null) || {}, log = Array.isArray(pr0.log) ? pr0.log.slice(-40) : [];
  const note = open ? 'ویرایش پرونده‌ی کاغذی: مرحله‌ی بعدی ' + (want || st) : 'ویرایش پرونده‌ی کاغذی: درمان تمام شده';
  log.push({ k: open ? st : 'done', at: now, by: who, note });
  const pros = open ? Object.assign({}, pr0, { type, stage: st, at: now, ready: '', arc: 1, log }) : Object.assign({}, pr0, { type, stage: 'done', at: now, arc: 1, log });
  const ops = [db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pros), o.id), closeTasks(db, o.id, ['suture', 'uncover', 'impr', 'book'], 'جایگزین با ویرایش پرونده‌ی کاغذی')];
  if (task) ops.push(taskIns(db, { id: o.id, name: h.name }, task, due, task === 'book' ? 'cont' : lines.filter(l => l.k === 'imp').flatMap(l => l.teeth).join(','), h.phone));
  if (task === 'book') { ops.push(db.prepare("UPDATE plans SET queue='surgpart' WHERE id=?").bind(o.id)); } else if (a0.stage === 'impw') { ops.push(db.prepare("UPDATE plans SET queue=CASE WHEN surg<>'' THEN 'surgdone' ELSE 'done' END WHERE id=? AND queue='surgpart'").bind(o.id)); } /* arc9 */
  await db.batch(ops);
  return { open, type, stage: want };
}
