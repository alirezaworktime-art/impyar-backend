/* the prosthesis after an appointment is done; a delivery visit at tmpd (lab-made temporary) → heal, and the temporary order closes */
async function advanceProsthesisAfterAppt(db, a, aid, doc) {
  const o = a && a.plan ? await getRow(db, a.plan) : null, pr = o ? parse(o.pros, null) : null, st0 = pr && pr.stage;
  const r = await advanceProsthesisByApptKind(db, a, aid, doc);
  if (a && a.kind === 'deliv' && F7C_EARLY.includes(st0)) {
    if (st0 === 'tmpd') { try { await prosSet(db, { id: a.plan, stage: 'heal', by: doc || a.doc || 'ثبت نوبت', note: 'پروتز موقت تحویل شد؛ دوره‌ی جوش خوردن ایمپلنت', _auto: 1 }); } catch (e) { } }
    await closeTemporaryLabOrders(db, a.plan, doc || a.doc || '');
  }
  return r;
}
// appointment «انجام شد» → prosthesis: impression/delivery/uncover advance; tests and repair visits wait for the doctor's decision
async function advanceProsthesisByApptKind(db, a, aid, doc) {
  const o = await getRow(db, a.plan); const pr = o ? parse(o.pros, null) : null; if (!o || !pr || !pr.stage) return;
  const t = getProsthesisType(pr), st = pr.stage, by = doc || a.doc || 'ثبت نوبت';
  if (a.kind === 'rmv') { if (st === 'fail') await runProsthesisAction(db, { id: a.plan, op: 'reimp', by, note: 'نوبت برداشتن ایمپلنت انجام شد' }); return; }
  if ((PR2_TEST.includes(st) || (st === 'done' && pr.repair && !pr.repair.lab)) && PR2_APK.includes(a.kind)) {
    pr.wait = { aid: String(aid || ''), day: tehranDay(), kind: a.kind };
    await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]); return;
  }
  if (['done', 'fail', 'pause'].includes(st)) return;
  let ns = '', note = '';
  if (a.kind === 'uncover' && (st === 'heal' || st === 'tmpd')) { ns = 'impr'; note = 'آنکاوری انجام شد؛ نوبت قالب‌گیری'; }
  else if (a.kind === 'impr' && ['heal', 'tmpd', 'impr'].includes(st)) { const n = nextProsthesisStep(t, 'impr'); ns = n.st; note = n.st === 'lab' ? 'قالب گرفته شد؛ منتظر سفارش لابراتوار' : 'قالب گرفته شد؛ مرحله‌ی بعد: ' + getProsthesisStageLabel(n.st); }
  else if (a.kind === 'deliv' && st === 'tmpx') { ns = 'heal'; note = 'موقت فوری تحویل شد؛ دوره‌ی جوش خوردن ایمپلنت'; }
  else if (a.kind === 'deliv' && !['tmpd', 'heal'].includes(st)) { ns = 'done'; note = 'پروتز تحویل شد'; }
  if (ns) { try { await prosSet(db, { id: a.plan, stage: ns, by, note, _auto: 1 }); } catch (e) { } }
  if (ns === 'impr' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='impr' AND done=0`).bind(a.plan).first())) {
    let due = addDays(14); if (new Date(due + 'T12:00:00Z').getUTCDay() === 5) due = addDays(15); const tid = uuid(), now = nowIso();
    await db.batch([db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(tid, a.plan, a.name, a.phone || '', 'impr', due, now, 'بعد از آنکاوری'),
      db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), a.plan, a.name, a.phone || '', due, '', 30, 'impr', a.doc || '', 'قالب‌گیری (بعد از آنکاوری)', 'set', '', now, 'خودکار', tid)]);
  }
}
// a patient still in the discharge window after surgery (reception shows the «ترخیص» row) — prosthesis rows wait until discharge or day 60
const isAwaitingSurgeryDischarge = o => { if (!['surgdone', 'surgpart'].includes(o.queue || '')) return false; const sg = parse(o.surg, null) || {}; return !!(sg.lastDay && sg.lastDay >= addDays(-60) && !sg.dis); };
// win-back must not repeat a patient reception already has in a work list (needs-appointment list or an overdue prosthesis task)
async function listPatientsWithOpenWork(db, td) {
  const s = new Set((await listProsthesisNeedingAppt(db, td)).map(x => x.id));
  (await db.prepare(`SELECT DISTINCT plan FROM tasks WHERE done=0 AND due<=? AND kind IN ('impr','uncover','labready','pcall','pfail','repair')`).bind(td).all()).results.forEach(x => s.add(x.plan));
  return s;
}
// staff: prosthesis patients who need an appointment (one place each; tasks, booked visits and pending decisions excluded)
async function listProsthesisNeedingAppt(db, td) {
  const pl = (await db.prepare(`SELECT id, name, data, pros, queue, surg FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.stage') IN ('tmpx','impr','jig','lab','rabt','frame','bite','tryin','deliv','fail') AND COALESCE(queue,'') NOT IN ('lost') UNION ALL SELECT id, name, data, pros, queue, surg FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND (json_extract(pros,'$.repair') IS NOT NULL)=1 AND COALESCE(json_extract(pros,'$.stage'),'')='done' AND COALESCE(queue,'') NOT IN ('lost')`).all()).results; /* perf2 */
  if (!pl.length) return [];
  const ids = pl.map(o => o.id), q = ids.map(() => '?').join(',');
  const [ol, ap, tk] = await db.batch([db.prepare(`SELECT DISTINCT plan FROM labs WHERE st NOT IN ('done','cancel') AND plan IN (${q})`).bind(...ids),
    db.prepare(`SELECT plan, kind FROM appts WHERE st='set' AND day>=? AND plan IN (${q})`).bind(td, ...ids),
    db.prepare(`SELECT plan, kind, info FROM tasks WHERE done=0 AND plan IN (${q}) AND (kind IN ('impr','labready','pfail','repair','book') OR (kind='reno' AND info IN ('impr','tryin','rabt','deliv','rscr','rpr','rmv','surg')))`).bind(...ids)]);
  const OL = new Set(ol.results.map(x => x.plan)), FA = new Set(ap.results.map(x => x.plan + '|' + x.kind)), TK = {};
  tk.results.forEach(x => { (TK[x.plan] = TK[x.plan] || []).push(x); });
  // an open task hides the patient only when it is the task for the step they need
  const covered = (plan, need, kind) => (TK[plan] || []).some(x => x.kind === 'labready' ? PR2_TEST.includes(need) || need === 'deliv' : x.kind === 'impr' ? need === 'impr' : x.kind === 'pfail' ? need === 'fail' : x.kind === 'repair' ? need === 'repair' : x.kind === 'book' ? need === 'reimp' : x.kind === 'reno' ? (x.info === kind || (kind === 'rabt' && x.info === 'rscr')) : false);
  const out = [];
  for (const o of pl) {
    if (isAwaitingSurgeryDischarge(o)) continue;
    const pr = parse(o.pros, {}) || {}, st = pr.stage, days = pr.at ? Math.floor((Date.now() - Date.parse(pr.at)) / 864e5) : 0, phone = ((parse(o.data, {}).h) || {}).phone || '';
    if (st === 'lab') { if (!OL.has(o.id) && days >= 3) out.push({ id: o.id, name: o.name, phone, stage: 'lab', days }); continue; }
    const need = st === 'done' ? 'repair' : st === 'fail' ? (pr.fail && pr.fail.removed ? 'reimp' : 'fail') : st, kind = PR2_AK[need];
    if (pr.wait || covered(o.id, need, kind) || (need === 'repair' && pr.repair && pr.repair.lab)) continue;
    if (FA.has(o.id + '|' + kind) || (kind === 'rabt' && FA.has(o.id + '|rscr'))) continue;
    out.push({ id: o.id, name: o.name, phone, stage: need, days, kind, type: getProsthesisType(pr), rk: need === 'repair' && pr.repair ? pr.repair.kind : '' });
  }
  return out;
}
// surgery: a test / repair visit was done; the doctor must choose «تأیید / اصلاح» or «حل شد / سفارش دوباره»
async function listProsthesisDecisions(db, td) {
  const pl = (await db.prepare(`SELECT id, name, pros FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND (json_extract(pros,'$.wait') IS NOT NULL)=1 AND COALESCE(queue,'') NOT IN ('lost') /* perf2 */`).all()).results;
  if (!pl.length) return [];
  const ids = pl.map(o => o.id), q = ids.map(() => '?').join(',');
  const tdy = new Set((await db.prepare(`SELECT DISTINCT plan FROM appts WHERE st='set' AND day=? AND plan IN (${q})`).bind(td, ...ids).all()).results.map(x => x.plan));
  return pl.filter(o => !tdy.has(o.id)).map(o => { const pr = parse(o.pros, {}) || {}; return { id: o.id, name: o.name, stage: pr.stage, type: getProsthesisType(pr), repair: pr.repair ? pr.repair.kind : '', day: (pr.wait || {}).day || '', redo: pr.redo && pr.redo[pr.stage] || 0 }; });
}