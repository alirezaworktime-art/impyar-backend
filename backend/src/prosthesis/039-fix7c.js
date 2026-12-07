/* ---- fix7c: prosthesis and lab flow (journey review 2026-11-04: rv3 A1–A9, B1–B4; walker W7–W9; owner R6, R7) ----
   wraps: fx5Tidy, labNew, labSet, prosSess, prosAct0, prosMap, prosSet, p5AfterSurg, pr2ApptDone, apptSave, apptSet, fx4Gate,
   patientView, lab6, l5AutoInv, prosList, handle. Adds the lab order purpose «tmp» (temporary) to PR2_FOR. */
if (!PR2_FOR.includes('tmp')) PR2_FOR.push('tmp'); /* fix7c: A2 */
const F7C_EARLY = ['tmpx', 'tmpd'];
const F7C_FOR = { fix: ['tryin', 'rabt', 'frame', 'deliv', 'abut'], tmp1: ['tryin', 'rabt', 'frame', 'deliv', 'abut'], aox: ['jig', 'frame', 'tryin', 'deliv'], ovd: ['bite', 'tryin', 'deliv'] };
const F7C_FL = { tryin: 'رزین پیچ‌شونده', rabt: 'رزین اباتمنت', deliv: 'کار نهایی', abut: 'اباتمنت', frame: 'فریم', jig: 'جیگ', bite: 'موم و بایت', tmp: 'پروتز موقت' };
const F7C_NOSURG = 'این بیمار هنوز جراحی ایمپلنت نشده است؛ «پایه و پونتیک» و سفارش لابراتوار بعد از جراحی (یا برای بیمار «فقط پروتز» یا پرونده‌ی کاغذی) ثبت می‌شود.';
const F7C_CLIN = ['ok', 'redo', 'fail'];
const F7C_LOSTN = 'انصراف بیمار (فقط پروتز)';
const F7C_OPEN = "st IN ('new','recv','making','redo')";
/* W8: a prosthesis case only after surgery, for a prosthesis-only patient, or for a paper file */
function f7cCanPros(o) {
  if (!o) return false; if (Number(o.surgN) > 0) return true;
  const sg = parse(o.surg, null) || {}; if ((sg.sessions || []).some(s => s && Object.keys(s.imp || {}).length)) return true;
  const d = parse(o.data, {}) || {}, h = d.h || {}; return !!(h.pOnly || h.arc || d.arc);
}
/* A2 / A6 / W9: which lab work an order may be for, at this stage of this path */
function f7cForErr(pr, f) {
  const t = pr2Type(pr), st = pr.stage || '';
  if (f === 'tmp') return F7C_EARLY.includes(st) ? '' : '«پروتز موقت» فقط قبل از تحویل موقت (بعد از جراحی با بارگذاری فوری) سفارش داده می‌شود.';
  if (st === 'tmpx') return 'برای All-on-X اول پروتز موقت تحویل می‌شود؛ الان فقط سفارش «پروتز موقت» ممکن است.';
  if (!(F7C_FOR[t] || F7C_FOR.fix).includes(f)) return 'سفارش «' + (F7C_FL[f] || f) + '» در مسیر «' + (PR2_TL[t] || t) + '» نیست؛ یکی از این‌ها را انتخاب کنید: ' + (F7C_FOR[t] || F7C_FOR.fix).filter(k => k !== 'frame' && k !== 'jig' || t === 'aox').map(k => F7C_FL[k]).join('، ') + '.';
  if (['heal', 'tmpd'].includes(st) && !pr.imp) return 'اول قالب‌گیری را ثبت کنید (جلسه‌ی پروتز «قالب‌گیری»)؛ سفارش لابراتوار بعد از قالب است.';
  return '';
}
/* B4: the order of a prosthesis session is checked before anything is written */
function f7cOrderErr(pr, ord, asImpr) {
  /* m47a: an order sent from a prosthesis session (order.m47): teeth and the base-pontic map are not required; only the route rules */
  const m47 = !!(ord && ord.m47);
  const d = cleanOrder(ord);
  if (!m47) {
    if (!d.teeth.length && !d.note) return 'دندان‌ها یا توضیح سفارش را مشخص کنید.';
    const M = pr.map || {}, K = Object.keys(M);
    if (!K.some(k => M[k] === 'a')) return 'اول «پایه و پونتیک» را روی چارت دندان تعیین کنید.';
    if (d.teeth.some(k => !K.includes(k))) return 'دندان‌های سفارش باید از پایه‌ها و پونتیک‌های تعیین‌شده باشند.';
  }
  const p = asImpr && ['heal', 'tmpd'].includes(pr.stage) && d.for !== 'tmp' ? Object.assign({}, pr, { stage: 'impr' }) : pr;
  return f7cForErr(p, d.for);
}
/* A2: the temporary was delivered → its order closes, the «ready» task closes */
async function f7cTmpClose(db, plan, by) {
  const L = (await db.prepare(`SELECT id, log FROM labs WHERE plan=? AND st NOT IN ('done','cancel') AND json_extract(data,'$.for')='tmp'`).bind(plan).all()).results, now = nowIso();
  const ops = L.map(l => { const lg = parse(l.log, []) || []; lg.push({ st: 'done', at: now, by: tcut(by, 60), note: 'پروتز موقت تحویل بیمار شد', lab: 0 }); return db.prepare(`UPDATE labs SET st='done', upd=?, log=? WHERE id=?`).bind(now, JSON.stringify(lg.slice(-80)), l.id); });
  ops.push(db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind='labready' AND info LIKE '%|tmpx'`).bind(now, 'پروتز موقت تحویل شد', plan));
  if (L.length) ops.push(lbump(db)); ops.push(bump(db)); await db.batch(ops);
}

/* A1 / A6: suture, uncover and impression reminders are not closed by the prosthesis stage before an impression really happened
   (tmpx / tmpd are «after surgery», not «after impression»); the suture reminder closes only by a done visit */
fx5Tidy = (orig => async function (db, planId) {
  const o = await getRow(db, String(planId || '')); if (!o) return orig.apply(this, arguments);
  const T = (await db.prepare(`SELECT id, kind, created FROM tasks WHERE plan=? AND done=0 AND kind IN ('suture','uncover','impr')`).bind(o.id).all()).results;
  if (!T.length) return orig.apply(this, arguments);
  const AP = (await db.prepare(`SELECT id, task FROM appts WHERE plan=? AND st='set' AND task IS NOT NULL`).bind(o.id).all()).results;
  const r = await orig.apply(this, arguments);
  const after = new Map((await db.prepare(`SELECT id, done, note FROM tasks WHERE plan=? AND kind IN ('suture','uncover','impr')`).bind(o.id).all()).results.map(x => [x.id, x]));
  const A = (await db.prepare(`SELECT kind, day FROM appts WHERE plan=? AND st='done' AND kind IN ('suture','uncover','impr')`).bind(o.id).all()).results;
  const pr = parse(o.pros, null) || {}, st = pr.stage || '', lv = st === 'impr' ? 2 : (st && !['heal', 'impr', 'fail', 'pause', 'tmpx', 'tmpd'].includes(st)) ? 3 : 0, ops = [];
  for (const t of T) {
    const x = after.get(t.id); if (!x || !Number(x.done) || x.note !== 'انجام شد (مرحله‌ی بعد ثبت شد)') continue;
    const tl = FX5_LV[t.kind], td = tehranDay(t.created) || '0000-00-00';
    const keep = A.some(a => FX5_LV[a.kind] >= tl && a.day >= td) || (t.kind !== 'suture' && lv >= tl && String(pr.at || '') >= String(t.created || ''));
    if (keep) continue;
    ops.push(db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE id=?`).bind(t.id));
    AP.filter(a => a.task === t.id).forEach(a => ops.push(db.prepare(`UPDATE appts SET st='set' WHERE id=? AND st='cancel'`).bind(a.id)));
  }
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
  return r;
})(fx5Tidy);

/* W8 + A2 + A6 + W9: lab orders */
labNew = (orig => async function (db, req) {
  const o = await getRow(db, req.id); if (!o) return orig.apply(this, arguments);
  const pr = parse(o.pros, null), d = cleanOrder(req.order);
  if (!pr || !pr.stage) { if (!f7cCanPros(o)) return { ok: false, error: F7C_NOSURG }; if (d.for === 'tmp') return { ok: false, error: f7cForErr({ stage: '' }, 'tmp') }; return orig.apply(this, arguments); }
  if (!['pause', 'fail'].includes(pr.stage)) { const e = f7cForErr(pr, d.for); if (e) return { ok: false, error: e }; }
  if (d.for !== 'tmp' || ['pause', 'fail'].includes(pr.stage)) return orig.apply(this, arguments);
  const r = await orig.apply(this, arguments); if (!r || !r.ok || r.dup) return r;
  /* a temporary does not start the final prosthesis: the stage stays */
  const o2 = await getRow(db, o.id), p2 = parse(o2.pros, null) || {}; p2.stage = pr.stage; p2.at = pr.at; p2.tmpLab = r.id; if (pr.after) p2.after = pr.after; else delete p2.after;
  const lg = p2.log || []; if (lg.length && lg[lg.length - 1].k === 'lab') Object.assign(lg[lg.length - 1], { k: pr.stage, note: 'سفارش پروتز موقت به لابراتوار' });
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p2), o.id), bump(db)]);
  return r;
})(labNew);

/* A2 temporary, A4 the lab's own work, A5 return / cancel, B2 next piece while a test decision is pending, W9 off-path stage */
labSet = (orig => async function (db, req, role) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  if (!l || !l.plan) return orig.apply(this, arguments);
  const d = parse(l.data, {}) || {}, o0 = await getRow(db, l.plan), p0s = o0 ? o0.pros : null, p0 = parse(p0s, null), t0 = nowIso();
  const st = LAB_ST.includes(req.st) ? req.st : '', changed = !!st && st !== l.st;
  const r = await orig.apply(this, arguments);
  if (!r || r.ok === false || !changed || !o0) return r;
  const o1 = await getRow(db, l.plan), p1 = parse(o1 && o1.pros, null), ops = [];
  if (d.byLab) { /* the lab's own work never moves the clinic's prosthesis */
    if ((o1.pros || null) !== (p0s || null)) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(p0s || null, l.plan));
    ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='labready' AND done=0 AND created>=?`).bind(l.plan, t0));
  } else if (d.for === 'tmp') { /* the temporary keeps the stage; its «ready» asks for the temporary delivery */
    if (p0 && p1) { const q = p0; q.log = (p1.log || []).filter(g => !(g.at >= t0 && g.k !== q.stage)).concat(st === 'ready' ? [{ k: q.stage, at: nowIso(), by: role === 'lab' ? 'لابراتوار' : tcut(req.by, 60), note: 'پروتز موقت از لابراتوار آماده شد' }] : []).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(q), l.plan)); }
    if (st === 'ready' && p0 && F7C_EARLY.includes(p0.stage)) ops.push(db.prepare(`UPDATE tasks SET info=? WHERE plan=? AND kind='labready' AND done=0`).bind('کار لابراتوار آماده است (پروتز موقت)|deliv|tmpx', l.plan));
    else ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='labready' AND done=0 AND created>=?`).bind(l.plan, t0));
  } else {
    if (role !== 'lab' && (st === 'redo' || st === 'cancel') && !(await db.prepare(`SELECT id FROM labs WHERE plan=? AND st='ready' LIMIT 1`).bind(l.plan).first()))
      ops.push(closeTasks(db, l.plan, ['labready'], st === 'redo' ? 'برگشت به لابراتوار برای اصلاح' : 'سفارش لابراتوار لغو شد'));
    if (p1 && st === 'ready') {
      let ch = false;
      if (p0 && p0.wait && PR2_TEST.includes(p0.stage) && p1.stage !== p0.stage) { p1.pend = { lid: l.id, to: p1.stage }; p1.stage = p0.stage; p1.at = p0.at; p1.wait = p0.wait; p1.log = (p1.log || []).concat([{ k: p0.stage, at: nowIso(), by: 'لابراتوار', note: 'کار بعدی (' + pr2L(p1.pend.to) + ') آماده شد؛ بعد از ثبت نتیجه‌ی تست' }]).slice(-80); ch = true; }
      if (PR2_TEST.includes(p1.stage) && !pr2Path(pr2Type(p1)).includes(p1.stage)) { const was = p1.stage; p1.stage = 'tryin'; p1.log = (p1.log || []).concat([{ k: 'tryin', at: nowIso(), by: 'لابراتوار', note: 'مرحله‌ی «' + pr2L(was) + '» در مسیر «' + PR2_TL[pr2Type(p1)] + '» نیست؛ تست رزین' }]).slice(-80); ch = true; }
      if (ch) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p1), l.plan));
    }
  }
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
  return r;
})(labSet);

/* B4 order checked first; impression on heal / tmpd moves to «قالب‌گیری» before the order; temporary delivery → heal */
prosSess = (orig => async function (db, req) {
  const o = await getRow(db, req.id), pr = o ? parse(o.pros, null) : null;
  if (!o || !pr || !pr.stage || ['pause', 'fail'].includes(pr.stage)) return orig.apply(this, arguments);
  const work = String(req.work || ''), ord = req.order && typeof req.order === 'object' ? req.order : null, by = tcut(req.by, 60) || 'پزشک';
  if (ord) {
    const joins = work !== 'impr' && req.result === 'redo' && await db.prepare(`SELECT id FROM labs WHERE plan=? AND st NOT IN ('done','cancel') LIMIT 1`).bind(o.id).first();
    if (!joins) { const e = f7cOrderErr(pr, ord, work === 'impr'); if (e) return { ok: false, error: e }; }
  }
  if (work === 'impr' && ['heal', 'tmpd'].includes(pr.stage) && !(ord && ord.for === 'tmp')) await prosSet(db, { id: o.id, stage: 'impr', by, note: 'قالب‌گیری در جلسه‌ی پروتز', _auto: 1 });
  const r = await orig.apply(this, arguments);
  if (r && r.ok && work === 'deliv' && F7C_EARLY.includes(pr.stage)) {
    if (pr.stage === 'tmpd') { await prosSet(db, { id: o.id, stage: 'heal', by, note: 'پروتز موقت تحویل شد؛ دوره‌ی جوش خوردن ایمپلنت', _auto: 1 }); r.stage = 'heal'; }
    await f7cTmpClose(db, o.id, by);
  }
  return r;
})(prosSess);

/* R6 clinical decision by reception / consultant needs the doctor's name; W9 an in-flight case off its path; B2 the piece made meanwhile */
prosAct0 = (orig => async function (db, req) {
  const op = String(req.op || '');
  if (['staff', 'consultant'].includes(req._role) && F7C_CLIN.includes(op)) {
    const doc = tcut(String(req.doc || '').trim(), 50); if (doc.length < 2) return { ok: false, error: 'نام پزشکی را که این تصمیم را گرفت انتخاب کنید.' };
    const who = tcut(req.by, 40); req.by = doc + (who && who !== doc ? ' (ثبت: ' + who + ')' : '');
  }
  let p0 = null;
  if (['ok', 'redo', 'skip'].includes(op)) {
    const o = await getRow(db, req.id); p0 = o ? parse(o.pros, null) : null;
    if (p0 && PR2_TEST.includes(p0.stage) && !pr2Path(pr2Type(p0)).includes(p0.stage)) {
      const was = p0.stage; p0.stage = 'tryin'; p0.log = (p0.log || []).concat([{ k: 'tryin', at: nowIso(), by: tcut(req.by, 60), note: 'مرحله‌ی «' + pr2L(was) + '» در مسیر «' + PR2_TL[pr2Type(p0)] + '» نیست؛ تست رزین' }]).slice(-80);
      await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p0), o.id), bump(db)]);
    }
  }
  const r = await orig.apply(this, arguments);
  if (r && r.ok && op === 'ok' && p0 && p0.pend) {
    const o = await getRow(db, req.id), p = parse(o.pros, null) || {}, pd = p.pend || p0.pend, now = nowIso();
    const l = await db.prepare('SELECT id, st, log FROM labs WHERE id=?').bind(String(pd.lid || '')).first();
    if (p.stage === 'lab' && l && ['ready', 'done'].includes(l.st) && pr2Path(pr2Type(p)).includes(pd.to)) {
      const ops = [];
      if (l.st === 'done') { const lg = (parse(l.log, []) || []).filter(g => !(g.st === 'done' && g.at >= now.slice(0, 16))); ops.push(db.prepare(`UPDATE labs SET st='ready', log=? WHERE id=?`).bind(JSON.stringify(lg.slice(-80)), l.id), lbump(db)); }
      p.stage = pd.to; p.at = now; delete p.after; delete p.pend; p.log = (p.log || []).concat([{ k: pd.to, at: now, by: tcut(req.by, 60), note: 'کار بعدی از قبل آماده بود' }]).slice(-80);
      ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p), o.id));
      if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'labready', tehranDay(), 'کار لابراتوار آماده است|' + (PR2_AK[pd.to] || 'tryin') + '|' + pd.to));
      ops.push(bump(db)); await db.batch(ops); r.pros = p;
    } else if (p.pend) { delete p.pend; await db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p), o.id).run(); }
  }
  return r;
})(prosAct0);

/* W8: no prosthesis case for a patient without surgery (prosthesis-only and paper files excepted) */
prosMap = (orig => async function (db, req) { const o = await getRow(db, req.id); if (o && !o.pros && !f7cCanPros(o)) return { ok: false, error: F7C_NOSURG }; return orig.apply(this, arguments); })(prosMap);
prosSet = (orig => async function (db, req) { if (!req._auto) { const o = await getRow(db, req.id); if (o && !o.pros && !f7cCanPros(o)) return { ok: false, error: F7C_NOSURG }; } return orig.apply(this, arguments); })(prosSet);

/* A3: re-implant after a partial failure — the tooth is back on the chart; a delivered case reopens at «ترمیم و جوش خوردن» */
p5AfterSurg = (orig => async function (db, req) {
  const o0 = await getRow(db, req.id), p0 = o0 ? parse(o0.pros, null) : null;
  await orig.apply(this, arguments);
  if (!p0 || !Array.isArray(p0.fails)) return;
  const o = await getRow(db, req.id), pr = parse(o.pros, null); if (!pr || !Array.isArray(pr.fails)) return;
  const ended = pr.fails.filter((f, i) => f.res === 'reimp' && f.end && !(p0.fails[i] && p0.fails[i].end)); if (!ended.length) return;
  pr.map = pr.map || {}; const teeth = [];
  ended.forEach(f => { (f.teeth || []).forEach(k => { teeth.push(k); if (!pr.map[k]) pr.map[k] = (f.map && f.map[k]) || 'a'; }); });
  const now = nowIso();
  if (pr.stage === 'done') { pr.stage = 'heal'; pr.at = now; delete pr.after; delete pr.wait; pr.reimp = teeth; const tk = await db.prepare(`SELECT due FROM tasks WHERE plan=? AND done=0 AND kind IN ('uncover','impr') ORDER BY due LIMIT 1`).bind(o.id).first(); pr.ready = tk ? tk.due : addMonths(4); }
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by: tcut((req.session || {}).by, 60), note: 'کاشت دوباره — دندان ' + teeth.join('، ') + (pr.stage === 'heal' ? '؛ پروتز این دندان‌ها از اول' : '؛ این دندان‌ها دوباره در «پایه و پونتیک»') }]).slice(-80);
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
})(p5AfterSurg);

/* A2: a delivery visit at tmpd (lab-made temporary) → heal; the temporary order closes */
pr2ApptDone = (orig => async function (db, a, aid, doc) {
  const o = a && a.plan ? await getRow(db, a.plan) : null, pr = o ? parse(o.pros, null) : null, st0 = pr && pr.stage;
  const r = await orig.apply(this, arguments);
  if (a && a.kind === 'deliv' && F7C_EARLY.includes(st0)) {
    if (st0 === 'tmpd') { try { await prosSet(db, { id: a.plan, stage: 'heal', by: doc || a.doc || 'ثبت نوبت', note: 'پروتز موقت تحویل شد؛ دوره‌ی جوش خوردن ایمپلنت', _auto: 1 }); } catch (e) { } }
    await f7cTmpClose(db, a.plan, doc || a.doc || '');
  }
  return r;
})(pr2ApptDone);

/* A7 the next checkup is planned when this one is done (not when it is booked); A8 a test / delivery visit booked from the calendar closes «ready» */
apptSave = (orig => async function (db, req) {
  const t0 = nowIso(), tid = req.task ? tcut(req.task, 60) : '', tk = tid ? await db.prepare('SELECT kind, plan FROM tasks WHERE id=?').bind(tid).first() : null;
  const r = await orig.apply(this, arguments);
  if (!r || r.ok === false) return r;
  const a = req.appt || {}, plan = tcut(a.plan, 60), ops = [];
  if (tk && tk.kind === 'recall') ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='recall' AND done=0 AND created>=? AND id<>?`).bind(tk.plan, t0, tid));
  if (plan && ['tryin', 'rscr', 'rabt', 'deliv'].includes(a.kind) && isDay(a.day) && a.day >= tehranDay()) ops.push(closeTasks(db, plan, ['labready'], 'نوبت داده شد: ' + a.day + ' ' + (a.time || '')));
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
  return r;
})(apptSave);
apptSet = (orig => async function (db, req) {
  const r = await orig.apply(this, arguments);
  try {
    if (r && r.ok !== false && req.st === 'done' && req.aid) {
      const a = await db.prepare('SELECT plan, name, phone, day, task FROM appts WHERE id=?').bind(String(req.aid)).first();
      const t = a && a.task ? await db.prepare('SELECT kind FROM tasks WHERE id=?').bind(a.task).first() : null;
      if (t && t.kind === 'recall' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(a.plan).first()))
        await db.batch([db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(uuid(), a.plan, a.name || '', a.phone || '', 'recall', addMonths(12, isDay(a.day) ? a.day : undefined), nowIso(), 'چکاپ سالانه'), bump(db)]);
    }
  } catch (e) { console.error('fix7c recall', e && e.message); }
  return r;
})(apptSet);

/* R7: delivery when no lab order was ever placed asks first («F7NOLAB|…»; «noLabAck» continues) */
async function f7cNoLabAsk(db, req) {
  const a = req.action; let plan = '';
  if (a === 'apptSet') { if (req.st !== 'done' || req.sms) return null; const ap = await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(String(req.aid || '')).first(); if (!ap || ap.kind !== 'deliv' || !ap.plan) return null; plan = ap.plan; }
  else if (a === 'prosSess') { if (req.work !== 'deliv') return null; plan = String(req.id || ''); }
  else if (a === 'prosSet') { if (req.stage !== 'done') return null; plan = String(req.id || ''); }
  else return null;
  const o = await getRow(db, plan), pr = o ? parse(o.pros, null) : null; if (!pr || !pr.stage) return null;
  if (['done', 'fail', 'pause', 'tmpd', 'heal', 'tmpx'].includes(pr.stage) || (a === 'apptSet' && PR2_TEST.includes(pr.stage))) return null;
  const n = await db.prepare(`SELECT COUNT(*) n FROM labs WHERE plan=? AND st<>'cancel' AND json_extract(data,'$.byLab') IS NULL AND COALESCE(json_extract(data,'$.for'),'')<>'tmp'`).bind(plan).first();
  if (n && n.n > 0) return null;
  return { ok: false, error: 'F7NOLAB|برای این بیمار هیچ سفارش لابراتواری ثبت نشده است. پروتز واقعاً تحویل بیمار شد؟ با «بله» مرحله‌ی پروتز «تحویل شد» می‌شود و چکاپ دوره‌ای شروع می‌شود.' };
}
fx4Gate = (orig => async function (db, req, role) {
  if (!req.noLabAck) { try { const ask = await f7cNoLabAsk(db, req); if (ask) return ask; } catch (e) { console.error('fix7c nolab', e && e.message); } }
  return orig.apply(this, arguments);
})(fx4Gate);

/* B1: the patient page shows what the lab is making instead of going back a step */
patientView = (orig => async function (db, req) {
  const r = await orig.apply(this, arguments);
  try { if (r && r.ok && r.pros === 'lab') { const o = await db.prepare('SELECT pros FROM plans WHERE tok=?').bind(String(req.tok || '')).first(); const pr = o ? parse(o.pros, null) : null; if (pr && pr.after) r.prosAfter = pr.after; } } catch (e) { }
  return r;
})(patientView);

/* A9: a deleted order is not restored over a newer order or a finished case */
lab6 = (orig => async function (db, req, role, me, sup) {
  if (String(req.op || '') === 'undel' && sup) {
    const l = await db.prepare('SELECT id, plan, created FROM labs WHERE id=?').bind(String(req.lid || '')).first();
    if (l && l.plan) {
      const nw = await db.prepare(`SELECT no FROM labs WHERE plan=? AND id<>? AND created>? AND ${F7C_OPEN} LIMIT 1`).bind(l.plan, l.id, l.created || '').first();
      if (nw) return { ok: false, error: 'برای این بیمار سفارش تازه‌تری' + (nw.no ? ' (#' + nw.no + ')' : '') + ' باز است؛ سفارش حذف‌شده برگردانده نمی‌شود.' };
      const o = await getRow(db, l.plan), pr = o ? parse(o.pros, null) : null;
      if (pr && ['done', 'fail'].includes(pr.stage)) return { ok: false, error: pr.stage === 'done' ? 'پروتز این بیمار تحویل شده است؛ سفارش حذف‌شده برگردانده نمی‌شود.' : 'برای این بیمار شکست ایمپلنت ثبت شده است؛ سفارش حذف‌شده برگردانده نمی‌شود.' };
    }
  }
  return orig.apply(this, arguments);
})(lab6);

/* B3: no automatic invoice of 0 when the price list has no price for the work type (the supervisor issues it by hand) */
l5AutoInv = (orig => async function (db, lid) {
  try {
    await l5Init(db); const S = await l5Set(db); if (!Number(S.auto_invoice)) return;
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(lid || '')).first(); if (!l) return;
    const d = parse(l.data, {}) || {}, A = await l5Accts(db), acct = await l5AcctOf(db, l, d, S, A);
    if (acct && !(await db.prepare(`SELECT 1 x FROM lab_inv WHERE lab=? AND st<>'void' LIMIT 1`).bind(l.id).first())) { const pr = await l5Price(db, l, d, acct, A); if (!pr.lines.length) return; }
  } catch (e) { console.error('fix7c inv', e && e.message); }
  return orig.apply(this, arguments);
})(l5AutoInv);

/* W7: a prosthesis-only patient who left before any prosthesis work — tasks close, the case leaves the prosthesis lists; back again → reopened */
/* a lost prosthesis-only patient (not delivered) — also when fix7a has paused the case on «انصراف» */
const F7C_DEAD = `queue='lost' AND pros IS NOT NULL AND json_valid(pros) AND (json_extract(pros,'$.pOnly')=1 OR (json_valid(data) AND json_extract(data,'$.h.pOnly')=1)) AND COALESCE(json_extract(pros,'$.stage'),'')<>'done'`;
const F7C_A7N = 'انصراف بیمار «فقط پروتز»';
async function f7cLostSync(db, id) {
  const o = await getRow(db, id); if (!o) return; const pr = parse(o.pros, null); if (!pr || !(pr.pOnly || ((parse(o.data, {}) || {}).h || {}).pOnly)) return;
  const dead = await db.prepare(`SELECT id FROM plans WHERE id=? AND ${F7C_DEAD}`).bind(id).first(), now = nowIso(), td = tehranDay(), ops = [];
  if (dead) {
    if (pr.stage === 'pause') return; /* fix7a already paused the case and closed its tasks */
    const fa = (await db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('impr','tryin','rabt','deliv','rscr','rpr','pother','chkp')`).bind(id, td).all()).results.map(x => x.id);
    ops.push(db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND (kind IN ('impr','labready') OR (kind='reno' AND info IN ('impr','tryin','rabt','deliv','rscr','rpr')))`).bind(now, F7C_LOSTN, id));
    fa.forEach(x => ops.push(db.prepare(`UPDATE appts SET st='cancel' WHERE id=?`).bind(x)));
    if (fa.length) { pr.f7cCa = fa; ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), id)); }
  } else if (o.queue !== 'lost') {
    if (pr.stage === 'pause' && pr.pause && pr.pause.note === F7C_A7N) { /* back after fix7a's pause (queueReopen / undecidedSet clear lost): stage and tasks return */
      const at = pr.pause.at || ''; pr.stage = pr.prev || 'impr'; pr.at = now; delete pr.pause; delete pr.prev; pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by: '', note: 'بیمار برگشت؛ ادامه‌ی درمان پروتز' }]).slice(-80);
      ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), id), db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE plan=? AND done=1 AND note='انصراف؛ نوبت نگرفت' AND doneAt>=? AND kind IN ('impr','reno','labready','uncover')`).bind(id, at)); }
    ops.push(db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE plan=? AND done=1 AND note=?`).bind(id, F7C_LOSTN));
    (pr.f7cCa || []).forEach(x => ops.push(db.prepare(`UPDATE appts SET st='set' WHERE id=? AND st='cancel' AND day>=?`).bind(String(x), td)));
    if (pr.f7cCa) { delete pr.f7cCa; ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), id)); }
  }
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
}
prosList = (orig => async function (db) {
  const r = await orig.apply(this, arguments);
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const D = new Set((await db.prepare(`SELECT id FROM plans WHERE ${F7C_DEAD}`).all()).results.map(x => x.id)); if (D.size) r.items = r.items.filter(x => !D.has(x.id)); } } catch (e) { }
  return r;
})(prosList);
handle = (orig => async function (req, env) {
  const out = await orig.apply(this, arguments);
  try { if (out && out.ok !== false && req && ['bookLost', 'undecidedSet', 'undecided', 'bookUndo', 'queueReopen', 'confirm'].includes(req.action)) { const id = String(req.id || (req.record && req.record.id) || (out && out.id) || ''); if (id) await f7cLostSync(env.DB, id); } } catch (e) { console.error('fix7c lost', e && e.message); }
  return out;
})(handle);
