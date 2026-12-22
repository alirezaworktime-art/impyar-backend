/* «جراحی انجام نشد»: back from the surgery list to booking when no session was saved
   (fix7b, replaced: «امروز جراحی نشد»: every patient on the surgeon's list goes back where he came from; today's surgery appointment is not «done») */
async function cancelSurgeryDay(db, req, role) {
  if (!['staff', 'surgery', 'consultant', 'manager'].includes(role)) return { ok: false, error: 'این کار با این ورود ممکن نیست.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'surgery') return { ok: false, error: 'این بیمار در کارتابل جراحی نیست.' };
  const why = tcut(req.reason, 300); if (why.length < 3) return { ok: false, error: 'دلیل را بنویسید.' };
  const sg = parse(o.surg, null) || {}, back = sg.fx7back && typeof sg.fx7back === 'object' ? sg.fx7back : null, n = (sg.sessions || []).length || Number(o.surgN) || 0;
  const to = !n ? 'done' : back ? (back.q === 'surgdone' || back.q === 'surgpart' ? back.q : (back.fin ? 'surgdone' : 'surgpart')) : (sg.finishedAt ? 'surgdone' : 'surgpart');
  delete sg.fx7back; if (to === 'surgdone') sg.finished = true; else if (to === 'surgpart') sg.finished = false;
  const now = nowIso(), td = tehranDay(), who = tcut((req._user && req._user.name) || req.by, 60), ops = [];
  ops.push(db.prepare("UPDATE plans SET queue=?, surg=?, surgAt=CASE WHEN ?='done' THEN '' ELSE surgAt END WHERE id=? AND queue='surgery'").bind(to, JSON.stringify(sg), to, o.id));
  const apIds = back && Array.isArray(back.ap) ? back.ap.map(String).slice(0, 20) : null, apNote = 'انجام نشد — ' + why;
  const apSet = "UPDATE appts SET st='cancel', note=substr(CASE WHEN COALESCE(note,'')='' THEN ? ELSE note || ' · ' || ? END,1,300) WHERE plan=? AND st='done' AND ";
  if (apIds) { if (apIds.length) ops.push(db.prepare(apSet + 'id IN (' + apIds.map(() => '?').join(',') + ')').bind(apNote, apNote, o.id, ...apIds)); }
  else ops.push(db.prepare(apSet + "day=? AND kind IN ('surg','tooth','soft')").bind(apNote, apNote, o.id, td));
  let title;
  if (to === 'done') { ops.push(closeTasks(db, o.id, ['book'], 'جایگزین شد'), taskIns(db, o, 'book', td, tcut('جراحی انجام نشد: ' + why, 300))); title = 'جراحی انجام نشد؛ بیمار به نوبت‌دهی برگشت'; }
  else if (to === 'surgpart') { if (!(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0").bind(o.id).first())) ops.push(taskIns(db, o, 'book', td, 'cont')); title = 'جلسه‌ی امروز جراحی انجام نشد؛ بیمار به «ادامه‌ی جراحی» برگشت'; }
  else title = 'جلسه‌ی اضافه‌ی جراحی انجام نشد؛ بیمار به «جراحی‌شده» برگشت';
  ops.push(db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, now, who, role, 'fx5sc', 'plan', title, tcut(why, 500)), bump(db));
  await db.batch(ops);
  return { ok: true, back: to };
}