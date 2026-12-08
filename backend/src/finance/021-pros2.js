/* ---- pros2: prosthesis workflow v2 — work types, test outcomes (تأیید/اصلاح), lab remakes, implant failure, patient pause, repair after delivery ---- */
const PR2_TYPES = ['fix', 'aox', 'ovd', 'tmp1'];
const PR2_PATH = { fix: ['heal', 'impr', 'lab', 'rabt', 'frame', 'tryin', 'deliv', 'done'], tmp1: ['tmpd', 'heal', 'impr', 'lab', 'rabt', 'frame', 'tryin', 'deliv', 'done'], aox: ['tmpx', 'heal', 'impr', 'jig', 'lab', 'frame', 'tryin', 'deliv', 'done'], ovd: ['heal', 'impr', 'lab', 'bite', 'lab', 'tryin', 'deliv', 'done'] };
const PR2_TEST = ['rabt', 'frame', 'jig', 'bite', 'tryin'];
const PR2_OPT = { fix: ['rabt', 'frame'], tmp1: ['rabt', 'frame'], aox: [], ovd: [] };
const PR2_AK = { tmpx: 'deliv', impr: 'impr', jig: 'tryin', rabt: 'rabt', frame: 'tryin', bite: 'tryin', tryin: 'tryin', deliv: 'deliv', repair: 'rpr', fail: 'rmv', reimp: 'surg' };
const PR2_APK = ['impr', 'tryin', 'rabt', 'deliv', 'rscr', 'rpr'];
const PR2_FOR = ['tryin', 'rabt', 'deliv', 'frame', 'bite', 'jig', 'abut', 'tmp']; /* tmp: fix7c A2, temporary */
const PR2_REP = { screw: 'شل شدن پیچ', chip: 'پریدگی یا شکستگی', peri: 'التهاب اطراف ایمپلنت', other: 'سایر' };
const PR2_METH = { open: 'تری باز', closed: 'تری بسته', scan: 'اسکن دیجیتال' };
const PR2_TL = { fix: 'تک‌واحد و بریج', aox: 'All-on-X با موقت فوری', ovd: 'اوردنچر', tmp1: 'روکش موقت فوری تک‌واحد' };
const pr2Type = pr => PR2_TYPES.includes(pr && pr.type) ? pr.type : 'fix';
const pr2Path = t => PR2_PATH[PR2_TYPES.includes(t) ? t : 'fix'];
const pr2L = s => EV_PR[s] || s;
const pr2N = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const pr2J = d => { try { return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z')); } catch (e) { return d; } };
/* pr2Next: fix6a around pr2NextCore = the base. after an approved (or skipped) test the next piece is always made by the lab */
function pr2Next(t, st) {
  const n = pr2NextCore(t, st);
  if (!n || !PR2_TEST.includes(st) || n.st === 'lab' || n.st === 'done') return n;
  const P = pr2Path(t); let j = P.indexOf(st) + 1;
  while (j < P.length - 1 && (P[j] === 'lab' || (F6_DEFSKIP[t] || []).includes(P[j]))) j++;
  return { st: 'lab', for: P[j] };
}
// the step after a stage on the path; a following «lab» carries what the lab builds next (optional steps skipped by default)
function pr2NextCore(t, st) {
  const P = pr2Path(t), i = P.indexOf(st); if (i < 0) return null;
  const n = P[i + 1]; if (n !== 'lab') return { st: n };
  let j = i + 2; while (j < P.length - 1 && (PR2_OPT[t] || []).includes(P[j])) j++;
  return { st: 'lab', for: P[j] };
}
function pr2TypeOf(o, ses) {
  const d = parse(o && o.data, {}) || {}, s = d.s || {}, on = k => { const v = s[k]; return !!(v && v.sel && Object.values(v.sel).some(Boolean)); };
  if (on('aox')) return 'aox'; if (on('ovd')) return 'ovd';
  const sg = parse(o && o.surg, null) || {};
  return (ses && ses.tmp) || (sg.sessions || []).some(x => x && x.tmp) ? 'tmp1' : 'fix';
}
function pr2Init(o, ses, ready, by, note) {
  const t = pr2TypeOf(o, ses), st = pr2Path(t)[0], at = nowIso();
  const N = { tmpx: 'پایان جراحی؛ موقت فوری All-on-X باید ظرف ۷۲ ساعت تحویل شود', tmpd: 'پایان جراحی؛ روکش موقت فوری تحویل شد' };
  return { type: t, stage: st, at, ready, log: [{ k: st, at, by: tcut(by, 60), note: N[st] || note }] };
}
// the default lab work after an impression or a step that goes «via lab»
const pr2ForDef = (t, st) => { const n = pr2Next(t, st); return n && n.st === 'lab' ? n.for : (n ? n.st : 'tryin'); };
// open prosthesis tasks to suspend (pause) or close (failure)
const pr2OpenTasks = (db, plan) => db.prepare(`SELECT id, kind, info FROM tasks WHERE plan=? AND done=0 AND (kind IN ('impr','uncover','labready','repair') OR (kind='reno' AND info IN ('impr','tryin','rabt','deliv','rscr','rpr','rmv','uncover')))`).bind(plan).all();
const pr2FutAppts = (db, plan) => db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('impr','tryin','rabt','deliv','rscr','rpr','uncover','rmv')`).bind(plan, tehranDay()).all();
const pr2TodayDone = (db, plan) => db.prepare(`UPDATE appts SET st='done' WHERE plan=? AND st='set' AND day=? AND kind IN ('impr','tryin','rabt','deliv','rscr','rpr')`).bind(plan, tehranDay());
async function prosAct00(db, req) {
  /* fix6a: the tested piece the lab sent («ready») is taken over when the test is approved, so the next step gets its own order */
  {
    const op = String(req.op || '');
    if (op === 'ok' || op === 'skip') {
      const o = await getRow(db, req.id), pr = o ? parse(o.pros, null) : null;
      if (pr && pr.stage && PR2_TEST.includes(pr.stage)) {
        const t = pr2Type(pr), valid = op === 'ok' ? pr2Path(t).includes(pr.stage) : (PR2_OPT[t] || []).includes(pr.stage), n = valid ? pr2Next(t, pr.stage) : null;
        if (n && n.st === 'lab') {
          const rd = (await db.prepare(`SELECT id, log FROM labs WHERE plan=? AND st='ready'`).bind(o.id).all()).results, now = nowIso();
          const ops = rd.map(l => { const lg = parse(l.log, []) || []; lg.push({ st: 'done', at: now, by: tcut(req.by, 60), note: 'تست تأیید شد؛ کار تحویل کلینیک شد', lab: 0 }); return db.prepare(`UPDATE labs SET st='done', upd=?, log=? WHERE id=? AND st='ready'`).bind(now, JSON.stringify(lg.slice(-80)), l.id); });
          if (ops.length) { ops.push(lbump(db)); await db.batch(ops); }
        }
      }
    }
  }
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const pr = parse(o.pros, null); if (!pr || !pr.stage) return { ok: false, error: 'مرحله‌ی پروتز این بیمار هنوز شروع نشده است.' };
  pr.log = pr.log || []; pr.type = pr2Type(pr);
  const op = String(req.op || ''), by = tcut(req.by, 60), now = nowIso(), td = tehranDay(), t = pr.type, st = pr.stage, note = tcut(req.note, 300);
  const ops = [], L = (k, n, x) => { pr.log.push(Object.assign({ k, at: now, by, note: n || '' }, x || {})); pr.log = pr.log.slice(-80); };
  const go = (ns, n, x) => { pr.stage = ns; pr.at = now; delete pr.wait; L(ns, n, x); };
  const openLab = async () => db.prepare(`SELECT * FROM labs WHERE plan=? AND st NOT IN ('done','cancel') ORDER BY created DESC LIMIT 1`).bind(o.id).first();
  const labUpd = (l, st2, d, lnote) => { const lg = parse(l.log, []); lg.push({ st: st2, at: now, by, note: lnote, lab: 0 }); ops.push(db.prepare('UPDATE labs SET st=?, data=?, upd=?, log=? WHERE id=?').bind(st2, JSON.stringify(d), now, JSON.stringify(lg.slice(-80)), l.id), lbump(db)); };
  const before = ['done', 'fail', 'pause'];
  let evt = null;
  if (op === 'type') {
    const nt = PR2_TYPES.includes(req.type) ? req.type : ''; if (!nt) return { ok: false, error: 'نوع کار نامعتبر است.' };
    if (nt === t) return { ok: true, pros: pr };
    pr.type = nt; const P = pr2Path(nt);
    if (!before.includes(st) && !P.includes(st)) { const M = { tmpd: 'heal', tmpx: 'heal', jig: 'lab', bite: 'lab', rabt: 'tryin', frame: 'tryin' }; go(M[st] || 'heal', 'نوع کار: ' + PR2_TL[nt] + ' (مرحله‌ی ' + pr2L(st) + ' در این مسیر نیست)'); }
    else L(st, 'نوع کار: ' + PR2_TL[nt]);
    if (st === 'pause' && pr.prev && !P.includes(pr.prev)) pr.prev = 'heal';
    evt = ['نوع کار پروتز: ' + PR2_TL[nt], 'قبلاً: ' + PR2_TL[t]];
  } else if (op === 'impr') {
    const m = Object.prototype.hasOwnProperty.call(PR2_METH, req.meth) ? req.meth : '';
    const imp = { meth: m, shade: tcut(req.shade, 20), abut: tcut(req.abut, 40), ret: ['پیچی', 'سمانی'].includes(req.ret) ? req.ret : '', at: now, by };
    if (!imp.meth && !imp.shade && !imp.abut && !imp.ret) return { ok: false, error: 'روش قالب‌گیری، رنگ یا نوع اباتمنت را مشخص کنید.' };
    pr.imp = imp;
    const l = await openLab(); if (l && l.st === 'new') { const d = parse(l.data, {}) || {}; d.meth = imp.meth || d.meth || ''; if (imp.shade) d.shade = imp.shade; if (imp.abut) d.abut = imp.abut; if (imp.ret) d.ret = imp.ret; ops.push(db.prepare('UPDATE labs SET data=?, upd=? WHERE id=?').bind(JSON.stringify(d), now, l.id), lbump(db)); }
    const det = [imp.meth ? PR2_METH[imp.meth] : '', imp.shade ? 'رنگ ' + imp.shade : '', imp.abut ? 'اباتمنت ' + imp.abut : '', imp.ret].filter(Boolean).join(' · ');
    L(st, 'جزئیات قالب‌گیری: ' + det); evt = ['جزئیات قالب‌گیری ثبت شد', det];
  } else if (op === 'ok' || op === 'skip') {
    const P = pr2Path(t);
    if (op === 'ok' && !(PR2_TEST.includes(st) && P.includes(st))) return { ok: false, error: 'در این مرحله «تأیید» معنا ندارد.' };
    if (op === 'skip' && !(PR2_OPT[t] || []).includes(st)) return { ok: false, error: 'این مرحله را نمی‌شود رد کرد.' };
    const n = pr2Next(t, st);
    if (n.st === 'lab') {
      const l = await openLab();
      if (l) { const d = parse(l.data, {}) || {}; d.for = n.for; delete d.redo; delete d.redoFor; labUpd(l, 'new', d, 'مرحله‌ی بعد: ساخت برای ' + pr2L(n.for) + (note ? ' — ' + note : '')); }
      pr.after = n.for;
    } else delete pr.after;
    go(n.st, (op === 'ok' ? pr2L(st) + ' تأیید شد' : 'رد شدن از مرحله‌ی ' + pr2L(st)) + (note ? ' — ' + note : ''), op === 'skip' ? { skip: st } : { okd: st });
    if (op === 'ok') ops.push(pr2TodayDone(db, o.id));
    ops.push(closeTasks(db, o.id, ['labready'], 'مرحله‌ی بعد ثبت شد'));
    evt = [op === 'ok' ? 'پروتز: ' + pr2L(st) + ' تأیید شد' : 'پروتز: رد شدن از مرحله‌ی ' + pr2L(st), 'مرحله‌ی بعد: ' + pr2L(n.st) + (n.st === 'lab' ? ' (ساخت ' + pr2L(n.for) + ')' : '') + (note ? ' · ' + note : '')];
  } else if (op === 'redo') {
    if (!PR2_TEST.includes(st)) return { ok: false, error: '«اصلاح» فقط در مرحله‌های تست ممکن است.' };
    if (!note) return { ok: false, error: 'بنویسید چه اصلاحی لازم است.' };
    pr.redo = pr.redo || {}; const n = (Number(pr.redo[st]) || 0) + 1; pr.redo[st] = n; pr.after = st;
    const l = await openLab();
    if (l) { const d = parse(l.data, {}) || {}; d.redo = n; d.redoFor = st; d.for = d.for === 'abut' ? 'abut' : st; d.redoNote = note; labUpd(l, 'redo', d, 'اصلاح ' + pr2N(n) + ' (' + pr2L(st) + '): ' + note); }
    go('lab', 'اصلاح ' + pr2L(st) + ' (بار ' + pr2N(n) + '): ' + note, { redo: n, of: st }); ops.push(pr2TodayDone(db, o.id), closeTasks(db, o.id, ['labready'], 'اصلاح؛ برگشت به لابراتوار'));
    evt = ['پروتز: اصلاح ' + pr2L(st) + ' (بار ' + pr2N(n) + ')', note + (l ? '' : ' · سفارش باز لابراتوار نیست؛ سفارش تازه ثبت کنید')];
  } else if (op === 'fail') {
    if (st === 'done' || st === 'fail') return { ok: false, error: st === 'fail' ? 'شکست ایمپلنت قبلاً ثبت شده است.' : 'بعد از تحویل، مشکل را با «ثبت مشکل بعد از تحویل» ثبت کنید.' };
    const sg = parse(o.surg, null) || {}, all = new Set(); (sg.sessions || []).forEach(s => Object.keys(s.imp || {}).forEach(k => all.add(k)));
    const teeth = (Array.isArray(req.teeth) ? req.teeth : []).slice(0, 32).map(v => tcut(v, 4)).filter(v => all.has(v));
    if (!teeth.length && all.size) return { ok: false, error: 'ایمپلنت(های) شکست‌خورده را انتخاب کنید.' };
    const prev = st === 'pause' ? (pr.prev || 'heal') : st;
    if (st === 'pause') { ops.push(closeTasks(db, o.id, ['pcall'], 'شکست ایمپلنت')); delete pr.pause; }
    const tk = await pr2OpenTasks(db, o.id); tk.results.forEach(x => ops.push(db.prepare(`UPDATE tasks SET done=1, doneAt=?, note='شکست ایمپلنت' WHERE id=?`).bind(now, x.id)));
    const fa = await pr2FutAppts(db, o.id); fa.results.forEach(x => ops.push(db.prepare(`UPDATE appts SET st='cancel' WHERE id=?`).bind(x.id)));
    const ol = await db.prepare(`SELECT * FROM labs WHERE plan=? AND st NOT IN ('done','cancel')`).bind(o.id).all(); ol.results.forEach(l => labUpd(l, 'cancel', parse(l.data, {}) || {}, 'شکست ایمپلنت؛ سفارش لغو شد'));
    pr.fail = { at: now, by, teeth, note, prev }; pr.prev = prev; delete pr.after;
    ops.push(taskIns(db, o, 'pfail', td, teeth.join(',')));
    go('fail', 'شکست ایمپلنت' + (teeth.length ? ' — دندان ' + teeth.join('، ') : '') + (note ? ' — ' + note : ''));
    evt = ['شکست ایمپلنت ثبت شد', [teeth.length ? 'دندان ' + teeth.join('، ') : '', note, 'ایمپلنت شکست‌خورده به انبار برنمی‌گردد', 'تسویه‌ی مالی خودکار نیست؛ تصمیم با مدیر'].filter(Boolean).join(' · ')];
  } else if (op === 'reimp') {
    if (st !== 'fail') return { ok: false, error: 'شکست ایمپلنت برای این بیمار ثبت نشده است.' };
    pr.fail = pr.fail || {}; if (!pr.fail.removed) pr.fail.removed = now;
    ops.push(closeTasks(db, o.id, ['pfail'], note || 'ایمپلنت برداشته شد'));
    if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'book', td, 'reimp'));
    L('fail', 'ایمپلنت برداشته شد؛ نوبت کاشت دوباره' + (note ? ' — ' + note : ''));
    evt = ['ایمپلنت برداشته شد؛ نوبت کاشت دوباره', note];
  } else if (op === 'pause') {
    if (before.includes(st)) return { ok: false, error: st === 'pause' ? 'درمان پروتز همین حالا متوقف است.' : 'در این وضعیت توقف معنا ندارد.' };
    const until = isDay(req.until) ? req.until : addDays(30);
    if (until <= td) return { ok: false, error: 'تاریخ تماس دوباره باید بعد از امروز باشد.' };
    const tk = await pr2OpenTasks(db, o.id), fa = await pr2FutAppts(db, o.id);
    tk.results.forEach(x => ops.push(db.prepare(`UPDATE tasks SET done=1, doneAt=?, note='توقف درمان پروتز' WHERE id=?`).bind(now, x.id)));
    fa.results.forEach(x => ops.push(db.prepare(`UPDATE appts SET st='cancel' WHERE id=?`).bind(x.id)));
    pr.prev = st; pr.pause = { at: now, by, until, note, tids: tk.results.map(x => x.id), ca: fa.results.map(x => x.id) };
    ops.push(taskIns(db, o, 'pcall', until, st));
    go('pause', 'توقف به خواست بیمار؛ تماس دوباره ' + pr2J(until) + (note ? ' — ' + note : ''));
    evt = ['توقف درمان پروتز به خواست بیمار', ['از مرحله‌ی ' + pr2L(st), 'تماس دوباره ' + pr2J(until), note].filter(Boolean).join(' · ')];
  } else if (op === 'resume' || op === 'stop') {
    if (st !== 'pause') return { ok: false, error: 'درمان پروتز این بیمار متوقف نیست.' };
    const ps = pr.pause || {};
    if (op === 'stop') {
      if (ps.stop) return { ok: true, pros: pr };
      ps.stop = now; ps.stopBy = by; pr.pause = ps; ops.push(closeTasks(db, o.id, ['pcall'], 'ادامه نمی‌دهد'));
      L('pause', 'بیمار درمان پروتز را ادامه نمی‌دهد؛ به «بازگشت بیماران» رفت' + (note ? ' — ' + note : ''));
      evt = ['بیمار درمان پروتز را ادامه نمی‌دهد', 'به فهرست بازگشت بیماران رفت' + (note ? ' · ' + note : '')];
    } else {
      const ns = pr.prev && pr2Path(t).includes(pr.prev) ? pr.prev : 'heal';
      (ps.tids || []).slice(0, 40).forEach(id => ops.push(db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE id=? AND plan=? AND note='توقف درمان پروتز'`).bind(String(id), o.id)));
      (ps.ca || []).slice(0, 40).forEach(id => ops.push(db.prepare(`UPDATE appts SET st='set' WHERE id=? AND plan=? AND st='cancel' AND day>=?`).bind(String(id), o.id, td)));
      ops.push(closeTasks(db, o.id, ['pcall'], 'ادامه می‌دهد'));
      pr.pauses = (pr.pauses || []).concat([{ at: ps.at, until: ps.until, end: now, stop: ps.stop || '' }]).slice(-10); delete pr.pause; delete pr.prev;
      go(ns, 'ادامه‌ی درمان بعد از توقف' + (note ? ' — ' + note : ''));
      evt = ['ادامه‌ی درمان پروتز بعد از توقف', 'برگشت به مرحله‌ی ' + pr2L(ns)];
    }
  } else if (op === 'repair') {
    if (st !== 'done') return { ok: false, error: 'مشکل بعد از تحویل فقط برای پروتز تحویل‌شده ثبت می‌شود.' };
    if (pr.repair) return { ok: false, error: 'یک مشکل باز برای این بیمار ثبت شده است.' };
    const k = Object.prototype.hasOwnProperty.call(PR2_REP, req.kind) ? req.kind : ''; if (!k) return { ok: false, error: 'نوع مشکل را انتخاب کنید.' };
    if (k === 'other' && !note) return { ok: false, error: 'مشکل را توضیح دهید.' };
    pr.repair = { at: now, by, kind: k, note }; delete pr.wait;
    ops.push(taskIns(db, o, 'repair', td, k));
    L('repair', PR2_REP[k] + (note ? ' — ' + note : ''));
    evt = ['مشکل بعد از تحویل: ' + PR2_REP[k], note];
  } else if (op === 'rfix' || op === 'rlab') {
    if (!pr.repair || st !== 'done') return { ok: false, error: 'مشکل باز بعد از تحویل برای این بیمار نیست.' };
    ops.push(closeTasks(db, o.id, ['repair'], op === 'rfix' ? 'حل شد' : 'سفارش دوباره‌ی لابراتوار'), pr2TodayDone(db, o.id));
    if (op === 'rfix') {
      pr.repairs = (pr.repairs || []).concat([Object.assign({}, pr.repair, { end: now, res: 'fixed' })]).slice(-10); delete pr.repair; delete pr.wait;
      L('done', 'مشکل بعد از تحویل حل شد' + (note ? ' — ' + note : '')); evt = ['مشکل بعد از تحویل حل شد', note];
    } else {
      pr.repair.lab = now; pr.after = 'deliv';
      go('lab', 'سفارش دوباره‌ی لابراتوار (ترمیم بعد از تحویل)' + (note ? ' — ' + note : '')); evt = ['سفارش دوباره‌ی لابراتوار برای ترمیم بعد از تحویل', note];
    }
  } else return { ok: false, error: 'عملیات نامعتبر' };
  ops.unshift(db.prepare('UPDATE plans SET pros=?, updatedAt=? WHERE id=?').bind(JSON.stringify(pr), now, o.id)); ops.push(bump(db));
  await db.batch(ops);
  return { ok: true, pros: pr, evt };
}
async function prosAct1(db, req) {
  const before = await evSnap(db, String(req.id || ''));
  const out = await prosAct0(db, req);
  if (out && out.ok && out.evt) { const after = await evSnap(db, String(req.id || '')); out._undo = Object.assign(evDiffSnap(before, after), { plan: String(req.id || '') }); }
  return out;
}
/* pr2ApptDone: fix7c around pr2ApptDoneCore = the base. A2: a delivery visit at tmpd (lab-made temporary) → heal; the temporary order closes */
async function pr2ApptDone(db, a, aid, doc) {
  const o = a && a.plan ? await getRow(db, a.plan) : null, pr = o ? parse(o.pros, null) : null, st0 = pr && pr.stage;
  const r = await pr2ApptDoneCore(db, a, aid, doc);
  if (a && a.kind === 'deliv' && F7C_EARLY.includes(st0)) {
    if (st0 === 'tmpd') { try { await prosSet(db, { id: a.plan, stage: 'heal', by: doc || a.doc || 'ثبت نوبت', note: 'پروتز موقت تحویل شد؛ دوره‌ی جوش خوردن ایمپلنت', _auto: 1 }); } catch (e) { } }
    await f7cTmpClose(db, a.plan, doc || a.doc || '');
  }
  return r;
}
// appointment «انجام شد» → prosthesis: impression/delivery/uncover advance; tests and repair visits wait for the doctor's decision
async function pr2ApptDoneCore(db, a, aid, doc) {
  const o = await getRow(db, a.plan); const pr = o ? parse(o.pros, null) : null; if (!o || !pr || !pr.stage) return;
  const t = pr2Type(pr), st = pr.stage, by = doc || a.doc || 'ثبت نوبت';
  if (a.kind === 'rmv') { if (st === 'fail') await prosAct0(db, { id: a.plan, op: 'reimp', by, note: 'نوبت برداشتن ایمپلنت انجام شد' }); return; }
  if ((PR2_TEST.includes(st) || (st === 'done' && pr.repair && !pr.repair.lab)) && PR2_APK.includes(a.kind)) {
    pr.wait = { aid: String(aid || ''), day: tehranDay(), kind: a.kind };
    await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]); return;
  }
  if (['done', 'fail', 'pause'].includes(st)) return;
  let ns = '', note = '';
  if (a.kind === 'uncover' && (st === 'heal' || st === 'tmpd')) { ns = 'impr'; note = 'آنکاوری انجام شد؛ نوبت قالب‌گیری'; }
  else if (a.kind === 'impr' && ['heal', 'tmpd', 'impr'].includes(st)) { const n = pr2Next(t, 'impr'); ns = n.st; note = n.st === 'lab' ? 'قالب گرفته شد؛ منتظر سفارش لابراتوار' : 'قالب گرفته شد؛ مرحله‌ی بعد: ' + pr2L(n.st); }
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
const pr2InDis = o => { if (!['surgdone', 'surgpart'].includes(o.queue || '')) return false; const sg = parse(o.surg, null) || {}; return !!(sg.lastDay && sg.lastDay >= addDays(-60) && !sg.dis); };
// win-back must not repeat a patient reception already has in a work list (needs-appointment list or an overdue prosthesis task)
async function pr2Busy(db, td) {
  const s = new Set((await pr2Idle(db, td)).map(x => x.id));
  (await db.prepare(`SELECT DISTINCT plan FROM tasks WHERE done=0 AND due<=? AND kind IN ('impr','uncover','labready','pcall','pfail','repair')`).bind(td).all()).results.forEach(x => s.add(x.plan));
  return s;
}
// staff: prosthesis patients who need an appointment (one place each; tasks, booked visits and pending decisions excluded)
async function pr2Idle(db, td) {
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
    if (pr2InDis(o)) continue;
    const pr = parse(o.pros, {}) || {}, st = pr.stage, days = pr.at ? Math.floor((Date.now() - Date.parse(pr.at)) / 864e5) : 0, phone = ((parse(o.data, {}).h) || {}).phone || '';
    if (st === 'lab') { if (!OL.has(o.id) && days >= 3) out.push({ id: o.id, name: o.name, phone, stage: 'lab', days }); continue; }
    const need = st === 'done' ? 'repair' : st === 'fail' ? (pr.fail && pr.fail.removed ? 'reimp' : 'fail') : st, kind = PR2_AK[need];
    if (pr.wait || covered(o.id, need, kind) || (need === 'repair' && pr.repair && pr.repair.lab)) continue;
    if (FA.has(o.id + '|' + kind) || (kind === 'rabt' && FA.has(o.id + '|rscr'))) continue;
    out.push({ id: o.id, name: o.name, phone, stage: need, days, kind, type: pr2Type(pr), rk: need === 'repair' && pr.repair ? pr.repair.kind : '' });
  }
  return out;
}
// surgery: a test / repair visit was done; the doctor must choose «تأیید / اصلاح» or «حل شد / سفارش دوباره»
async function pr2Dec(db, td) {
  const pl = (await db.prepare(`SELECT id, name, pros FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND (json_extract(pros,'$.wait') IS NOT NULL)=1 AND COALESCE(queue,'') NOT IN ('lost') /* perf2 */`).all()).results;
  if (!pl.length) return [];
  const ids = pl.map(o => o.id), q = ids.map(() => '?').join(',');
  const tdy = new Set((await db.prepare(`SELECT DISTINCT plan FROM appts WHERE st='set' AND day=? AND plan IN (${q})`).bind(td, ...ids).all()).results.map(x => x.plan));
  return pl.filter(o => !tdy.has(o.id)).map(o => { const pr = parse(o.pros, {}) || {}; return { id: o.id, name: o.name, stage: pr.stage, type: pr2Type(pr), repair: pr.repair ? pr.repair.kind : '', day: (pr.wait || {}).day || '', redo: pr.redo && pr.redo[pr.stage] || 0 }; });
}
async function refundList(db) {
  const r = await db.prepare(`SELECT * FROM refunds WHERE st='open' OR paidAt>=? ORDER BY st DESC, at`).bind(new Date(Date.now() - 60 * 864e5).toISOString()).all();
  return { ok: true, items: r.results };
}
async function refundPay(db, req) { /* folded (step2 batch 13): base → W2 */
  { /* W2: a refund is paid only from money the patient still has with the clinic; closed day (M2) — an open refund only; the base reads the row again below */
    const x = await db.prepare('SELECT * FROM refunds WHERE id=?').bind(String(req.rid || '')).first();
    if (x && x.st === 'open') {
      const role = req._r5 || req._role || '';
      if (role !== 'accountant' && await fx7Closed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) };
      const o = await getRow(db, x.plan);
      if (o) { const a = Number(x.amount) || 0, ok = Number((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM pays WHERE plan=? AND st='ok'`).bind(o.id).first()).s) || 0,
          oth = Number((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st IN ('open','paid') AND id<>?`).bind(o.id, x.id).first()).s) || 0, b = await fx4Bal(db, o);
        const real = ok - oth, cred = b.hold ? real : b.paid - b.total - (b.rfOpen - a), can = Math.max(0, Math.min(real, cred));
        if (a > can) return { ok: false, error: 'بستانکاری فعلی بیمار ' + can + ' تومان است (پرداخت‌ها یا هزینه بعد از ثبت این استرداد تغییر کرده)؛ استرداد ' + a + ' تومانی را لغو کنید و در صورت نیاز با مبلغ درست دوباره ثبت کنید.' }; }
    } }
  const x = await db.prepare('SELECT * FROM refunds WHERE id=?').bind(String(req.rid || '')).first();
  if (!x) return { ok: false, error: 'مورد استرداد پیدا نشد.' };
  if (x.st !== 'open') return { ok: true };
  const m = ['cash', 'card', 'bank'].includes(req.method) ? req.method : 'cash', now = nowIso();
  await db.batch([db.prepare(`UPDATE refunds SET st='paid', paidAt=?, paidBy=?, method=?, upd=? WHERE id=? AND st='open'`).bind(now, tcut(req.by, 60), m, now, x.id), bump(db)]);
  return { ok: true };
}
async function queueAdd(db, p, id) { /* folded (step2 batch 13): base (queueAddCore) → ex1 */
  const prev = tcut(p && p.prev, 60); const r = await queueAddCore(db, p, id);
  /* ex1 c) new course: the new file remembers the old one and the old one lists the new */
  if (r && r.ok && prev && r.id && prev !== r.id) { try { const po = await getRow(db, prev), no = await getRow(db, r.id);
    if (po && no && ['confirmed', 'modified'].includes(po.status || '')) { const nd = parse(no.data, {}) || {}, pd = parse(po.data, {}) || {}; nd.h = nd.h || {};
      if (nd.h.prev !== po.id) { nd.h.prev = po.id; nd.h.prevJ = po.jalali || ''; pd.next = [...new Set((Array.isArray(pd.next) ? pd.next : []).concat([no.id]))].slice(-10);
        await db.batch([db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(nd), no.id), db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(pd), po.id),
          db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), po.id, nowIso(), '', 'staff', 'ex1Next', 'plan', 'دوره‌ی درمان تازه آغاز شد', tcut('پرونده‌ی تازه ' + no.id, 300)), bump(db)]); } } } catch (e) { console.error('ex1 prev', e && e.message); } }
  return r;
}
async function queueAddCore(db, p, id) { /* the base queueAdd; called only by queueAdd */
  p = cleanPatient(p);
  { const e = patErr(p); if (e) return { ok: false, error: e }; }
  id = tcut(id, 60) || uuid();
  if (await getRow(db, id)) return { ok: true, id };
  const now = nowIso();
  const o = { id, name: p.name, nid: p.nid, status: 'queued', total: 0, edits: 0, createdAt: now, updatedAt: now, queue: 'waiting', queuedAt: now,
    data: JSON.stringify({ h: { name: p.name, nid: p.nid, date: p.date, phone: p.phone, age: p.age, asst: p.asst, city: p.city, ref: p.ref, pOnly: p.pOnly, nophone: p.nophone ? 1 : 0, iOnly: p.iOnly ? 1 : 0, oOnly: p.oOnly ? 1 : 0 }, med: p.med, note: p.note, status: 'queued' }) };
  await db.batch([putRow(db, o), bump(db)]);
  return { ok: true, id };
}
async function queueUpdate(db, id, p) {
  p = cleanPatient(p);
  { const e = patErr(p); if (e) return { ok: false, error: e }; }
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'waiting') return { ok: false, error: 'پزشک پرونده را باز کرده؛ دیگر قابل ویرایش نیست.' };
  const d = parse(o.data, {}), now = nowIso();
  d.h = Object.assign(d.h || {}, { name: p.name, nid: p.nid, date: p.date, phone: p.phone, age: p.age, asst: p.asst, city: p.city, ref: p.ref, pOnly: p.pOnly, nophone: p.nophone ? 1 : 0, iOnly: p.iOnly ? 1 : 0, oOnly: p.oOnly ? 1 : 0 });
  d.note = p.note; d.med = p.med;
  const r = await db.prepare(`UPDATE plans SET name=?, nid=?, data=?, updatedAt=? WHERE id=? AND queue='waiting'`).bind(p.name, p.nid, JSON.stringify(d), now, id).run();
  if (!r.meta.changes) return { ok: false, error: 'پزشک پرونده را باز کرده؛ دیگر قابل ویرایش نیست.' };
  await bump(db).run();
  return { ok: true };
}
async function queueReopen(db, id, p) { /* folded (step2 batch 6): fix7e → base → fix7a post */
  /* fix7e: «ارسال به پزشک» keeps «فقط پروتز» for a patient whose prosthesis case started without surgery here (the reception form does not re-tick it) */
  try { const o = await getRow(db, tcut(id, 60));
    if (o && fx7aPOnly(o) && !(p && p.pOnly)) { const sg = parse(o.surg, null) || {}; const pr = parse(o.pros, null);
      if (pr && pr.stage && !(sg.sessions || []).some(s => Object.keys(s.imp || {}).length)) p = Object.assign({}, p || {}, { pOnly: 1 }); } } catch (e) { console.error('fix7e reopen', e && e.message); }
  p = cleanPatient(p);
  { const e = patErr(p); if (e) return { ok: false, error: e }; }
  const o = await getRow(db, tcut(id, 60));
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const q = o.queue || '';
  if (['waiting', 'reviewing', 'consult', 'consulting'].includes(q)) return { ok: false, error: 'این بیمار همین الان در کارتابل است.' };
  if (q === 'surgery' || q === 'surgdone' || q === 'surgpart') return { ok: false, error: 'طرح این بیمار در مرحله‌ی جراحی است؛ برای او طرح تازه بسازید.' };
  const d = parse(o.data, {}), now = nowIso();
  d.h = Object.assign(d.h || {}, { name: p.name, nid: p.nid, date: p.date, phone: p.phone, age: p.age, asst: p.asst, city: p.city, ref: p.ref, pOnly: p.pOnly, nophone: p.nophone ? 1 : 0, iOnly: p.iOnly ? 1 : 0, oOnly: p.oOnly ? 1 : 0 });
  d.note = p.note; d.med = p.med; d.updatedAt = now;
  const r = await db.prepare(`UPDATE plans SET name=?, nid=?, data=?, updatedAt=?, queue='waiting', queuedAt=?, lost=NULL WHERE id=? AND (queue IS NULL OR queue IN ('','done','undecided','lost'))`).bind(p.name, p.nid, JSON.stringify(d), now, now, o.id).run();
  if (!r.meta.changes) return { ok: false, error: 'وضعیت این بیمار همین حالا عوض شد؛ دوباره امتحان کنید.' };
  await db.batch([closeTasks(db, o.id, ['book', 'fol1', 'fol4', 'fol3', 'reno'], 'طرح بازنگری شد'), db.prepare(`UPDATE appts SET st='cancel' WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay())]);
  await bump(db).run();
  const out = { ok: true, id: o.id };
  /* fix7a A11: reopening for the plan doctor also closes past still-open surgery appointments */
  if (out.id) { try { const ca = await fx7aCancelSurg(db, out.id, tehranDay()); if (ca.length) await bump(db).run(); } catch (e) { console.error('fx7a reopen', e && e.message); } }
  return out;
}
async function queueDelete(db, id) {
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.status === 'confirmed' || o.status === 'modified' || o.jalali) return { ok: false, error: 'طرح این بیمار قبلاً تأیید شده؛ پرونده حذف نمی‌شود. اگر بیمار منصرف شده، «انصراف» ثبت کنید.' }; /* fx3 */
  { const [a1, a2, a3] = await db.batch([db.prepare("SELECT COUNT(*) n FROM pays WHERE plan=? AND st<>'del'").bind(o.id), db.prepare("SELECT COUNT(*) n FROM appts WHERE plan=? AND st<>'cancel'").bind(o.id), db.prepare('SELECT COUNT(*) n FROM labs WHERE plan=?').bind(o.id)]);
    if ((a1.results[0] || {}).n || (a2.results[0] || {}).n || (a3.results[0] || {}).n) return { ok: false, error: 'این بیمار پرداخت، نوبت یا کار لابراتوار دارد؛ پرونده حذف نمی‌شود.' }; }
  const r = await db.prepare(`DELETE FROM plans WHERE id=? AND queue='waiting'`).bind(id).run();
  if (!r.meta.changes) return { ok: false, error: 'پزشک پرونده را باز کرده؛ دیگر قابل حذف نیست.' };
  await bump(db).run();
  return { ok: true };
}
async function queueOpen(db, id, role) {
  const from = role === 'consultant' ? 'consult' : 'waiting', to = role === 'consultant' ? 'consulting' : 'reviewing';
  const r = await db.prepare('UPDATE plans SET queue=? WHERE id=? AND queue=?').bind(to, String(id || ''), from).run();
  if (r.meta.changes) await bump(db).run();
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  return { ok: true, id: o.id, data: role === 'doctor' ? hideMoney(parse(o.data, {}), role) : parse(o.data, {}), status: o.status, jalali: o.jalali, emailStatus: o.emailStatus, pdfName: o.fileName, edits: Number(o.edits) || 0 };
}
async function save(db, rec, extra) { /* folded (step2 batch 13): base (saveCore) → fix6b → m18 → m50a */
  let r;
  { /* fix6b A4: version the form was opened with (data.updatedAt); the answer carries the saved version */
    const pre = await fx6bPre(db, rec);
    if (pre.err) r = pre.err;
    else { r = await saveCore(db, rec, extra); if (r && r.ok && !r.stale && rec && rec.data) r.ver = String(rec.data.updatedAt || ''); } }
  /* m18 (2): the doctor (or anyone) changes the treatments or the total of a confirmed plan before surgery → the consultant confirms it again */
  try { if (r && r.ok && !r.stale && !extra && r.status === 'modified') { const o = await getRow(db, r.id), d = o ? (parse(o.data, {}) || {}) : {};
    if (o && d.fx4chg && (!o.queue || o.queue === 'done') && !Number(o.surgN)) { await db.batch([db.prepare("UPDATE plans SET queue='consult', consultAt=? WHERE id=?").bind(nowIso(), o.id), bump(db)]); r.toConsult = 1; } } } catch (e) { }
  /* m50a (A): a plan saved with h.gen (or m50b h.rdoc) makes / closes the reception «gen» task */
  try { if (r && r.ok && !r.stale && rec && rec.id && rec.data && typeof rec.data === 'object' && rec.data.h) await m50Gen(db, String(rec.id), rec.data.h, rec.name); } catch (e) { console.error('m50a gen', e && e.message); }
  return r;
}
async function saveCore(db, rec, extra) { /* the base save; called only by save */
  if (!rec || !rec.data) return { ok: false, error: 'اطلاعات فرم نرسید.' };
  if (JSON.stringify(rec.data).length > 400000) return { ok: false, error: 'اطلاعات فرم بیش از حد بزرگ است.' };
  const now = nowIso();
  if (rec.data.updatedAt && String(rec.data.updatedAt) > new Date(Date.now() + 120000).toISOString()) rec.data.updatedAt = now;
  let o = rec.id ? await getRow(db, rec.id) : null;
  if (o) { const old0 = parse(o.data, {}); if (old0.updatedAt && rec.data.updatedAt && String(old0.updatedAt) > String(rec.data.updatedAt)) return { ok: true, id: o.id, status: o.status, stale: true }; }
  if (o) o.status = (o.status === 'confirmed' || o.status === 'modified') ? 'modified' : 'draft';
  else o = { id: tcut(rec.id, 60) || uuid(), createdAt: now, status: 'draft', edits: 0 };
  o.name = tcut(rec.name, 200); o.nid = tcut(rec.nid, 30); o.updatedAt = now;
  if (o.queue === 'waiting') o.queue = 'reviewing';
  rec.data.status = o.status;
  const old = parse(o.data, {});
  fxKeep(old, rec.data); /* fx1 */
  { if (old.arc) rec.data.arc = old.arc; else delete rec.data.arc; if (old.parts) rec.data.parts = old.parts; else delete rec.data.parts; if (old.ctot != null) rec.data.ctot = old.ctot; else delete rec.data.ctot; rec.data.h = rec.data.h || {}; if (old.h && old.h.file) rec.data.h.file = old.h.file; else if (old.h) delete rec.data.h.file; } /* fx5: money split, paper debt and file number are written only by confirm / fxArc / fxFile */
  if (o.status === 'modified') { const ch = ['s', 'sx', 's2', 'brand'].some(k => JSON.stringify(old[k] === undefined ? null : old[k]) !== JSON.stringify(rec.data[k] === undefined ? null : rec.data[k])) || (Number(rec.total) || 0) !== (Number(o.total) || 0); if (old.fx4chg) rec.data.fx4chg = old.fx4chg; else if (ch) rec.data.fx4chg = { at: now }; else delete rec.data.fx4chg; if (old.fx4c) rec.data.fx4c = old.fx4c; } /* fx4: a confirmed plan changed after the patient signed */
  if (!(old.updatedAt && rec.data.updatedAt && String(old.updatedAt) > String(rec.data.updatedAt))) { o.data = JSON.stringify(rec.data); o.total = Number(rec.total) || 0; }
  if (extra) extra(o, now);
  const ops = [putRow(db, o)];
  if (o.queue) ops.push(bump(db));
  await db.batch(ops);
  return { ok: true, id: o.id, status: o.status };
}
const toConsult = async (db, rec) => { const ex = rec && rec.id ? await getRow(db, String(rec.id)) : null; if (ex && ['surgery', 'surgdone', 'surgpart'].includes(ex.queue || '')) return { ok: false, error: 'این بیمار در مرحله‌ی جراحی است؛ ارسال دوباره به مشاور ممکن نیست. برای درمان تازه، طرح جدید بسازید.' }; return toConsult0(db, rec); };
const toConsult0 = (db, rec) => save(db, rec, (o, now) => { o.queue = 'consult'; o.consultAt = now; if (!o.queuedAt) o.queuedAt = now; });
async function confirm(db, req) { /* folded (step2 batch 13): base (confirmCore) → fix6b → fix7a → fix7e */
  { /* fix7e: the consultant confirms (again) a plan of a patient who is already in the surgery room — no surgery booking task / «surgery today» appointment */
    const rec = req && req.record, o = rec && rec.id ? await getRow(db, String(rec.id)) : null;
    if (o && o.queue === 'surgery' && req.next) req = Object.assign({}, req, { next: '' }); }
  /* fix7a A13: confirming the same plan twice (two tabs, double tap) is not an «edit» */
  const rec = req && req.record, o0 = rec && rec.id ? await getRow(db, String(rec.id)) : null;
  const d0 = o0 ? (parse(o0.data, {}) || {}) : null, was = fx7aConf(o0);
  let out;
  { /* fix6b A4 / A2 / A3: version check, confirmed with the one-split discount, earlier surgery difference set to zero */
    const pre = await fx6bPre(db, rec);
    if (pre.err) out = pre.err;
    else {
      if (rec && rec.data && typeof rec.data === 'object') rec.data.fx6b = 1; /* A2: confirmed with the one-split discount */
      const r = await confirmCore(db, req);
      if (r && r.ok && rec && rec.data) r.ver = String(rec.data.updatedAt || '');
      if (r && r.ok && pre.sgd === 'zero') await fx6bSgZero(db, r.id, req);
      out = r; } }
  if (out && out.ok && was && rec && rec.data) { try {
      const J = v => JSON.stringify(v === undefined ? null : v), same = ['s', 'sx', 's2', 'brand', 'pay'].every(k => J(d0[k]) === J(rec.data[k])) && (Number(o0.total) || 0) === (Number(rec.total) || 0);
      if (same) await db.prepare(`UPDATE plans SET edits=?, data=json_set(data,'$.edits',?) WHERE id=? AND json_valid(data)`).bind(Number(o0.edits) || 0, Number(o0.edits) || 0, o0.id).run();
    } catch (e) { console.error('fx7a confirm', e && e.message); } }
  return out;
}
async function confirmCore(db, req) { /* the base confirm; called only by confirm */
  const rec = req.record;
  if (!rec || !rec.data) return { ok: false, error: 'اطلاعات فرم نرسید.' };
  if (JSON.stringify(rec.data).length > 400000) return { ok: false, error: 'اطلاعات فرم بیش از حد بزرگ است.' };
  const now = nowIso();
  let o = rec.id ? await getRow(db, rec.id) : null;
  if (!o) o = { id: tcut(rec.id, 60) || uuid(), createdAt: now, edits: 0 };
  const was = o.status === 'confirmed' || o.status === 'modified';
  o.name = tcut(rec.name, 200); o.nid = tcut(rec.nid, 30); o.total = Number(rec.total) || 0; o.status = 'confirmed';
  if (['waiting', 'reviewing', 'consult', 'consulting', 'undecided', 'lost'].includes(o.queue)) { o.queue = 'done'; o.doneAt = now; o.doneDay = tehranDay(); }
  o.jalali = String(rec.jalali || '');
  o.fileName = String(req.fileName || '').replace(/[\/\\:*?"<>|]+/g, ' ').slice(0, 180);
  o.edits = was ? (Number(o.edits) || 0) + 1 : (Number(o.edits) || 0);
  o.updatedAt = now; o.emailStatus = ''; o.emailError = '';
  rec.data.status = 'confirmed'; rec.data.edits = o.edits;
  { const od = parse(o.data, {}) || {}; if (od.arc && od.h && od.h.arc && !od.fx4c) { rec.data.arc = Object.assign({}, od.arc, rec.data.arc || {}); if (rec.data.arc.vt == null) rec.data.arc.vt = (req._prev && Number(req._prev.total)) || 0; } /* fx4 */
    const pt = rec.data.parts; if (pt && typeof pt === 'object') { const S0 = Math.max(0, Number(pt.S) || 0), P0 = Math.max(0, Number(pt.P) || 0), T0 = Number(o.total) || 0; if (S0 + P0 > 0 && T0) { const s2 = Math.round(S0 * T0 / (S0 + P0)); rec.data.parts = { S: s2, P: T0 - s2 }; } else delete rec.data.parts; }
    rec.data.fx4c = 1; delete rec.data.fx4chg; rec.data.ctot = Number(o.total) || 0; { const od5 = parse(o.data, {}) || {}; if (o.data) { rec.data.h = rec.data.h || {}; if (od5.h && od5.h.file) rec.data.h.file = od5.h.file; else delete rec.data.h.file; } } }
  fxKeep(parse(o.data, {}) || {}, rec.data); /* fx1 */
  o.data = JSON.stringify(rec.data);
  const ops = [putRow(db, o), bump(db), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'طرح تأیید شد')];
  const nx0 = String(req.next || ''), hh = (rec.data && rec.data.h) || {}, PO = !!hh.pOnly, nx = PO ? '' : nx0;
  if (PO) { { const now4 = nowIso(), t4 = l4PrType(rec.data); ops.push(db.prepare(`UPDATE plans SET pros=? WHERE id=? AND (pros IS NULL OR pros='')`).bind(JSON.stringify({ stage: 'impr', at: now4, type: t4, pOnly: 1, log: [{ k: 'impr', at: now4, by: 'مشاور', note: 'فقط پروتز (ایمپلنت در جای دیگر)؛ طرح تأیید شد' }] }), o.id)); }
    if (nx0 === 'book' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='impr' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'impr', tehranDay(), 'قالب‌گیری (فقط پروتز؛ طرح پذیرفته شد)'));
    if (nx0 === 'today' && !(await db.prepare(`SELECT id FROM appts WHERE plan=? AND kind='impr' AND day=? AND st='set'`).bind(o.id, tehranDay()).first())) ops.push(db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), o.id, o.name || '', tcut(hh.phone, 30), tehranDay(), '', 30, 'impr', tcut(hh.doc, 80), 'قالب‌گیری امروز (فقط پروتز)', 'set', '', nowIso(), 'مشاور', '')); }
  const hasBook = nx === 'book' && await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(o.id).first(); const hasToday = nx === 'today' && await db.prepare(`SELECT id FROM appts WHERE plan=? AND kind='surg' AND day=? AND st='set'`).bind(o.id, tehranDay()).first();
  if (nx === 'book' && !hasBook) ops.push(taskIns(db, o, 'book', tehranDay(), 'نوبت جراحی (بیمار طرح را پذیرفت)')); if (nx === 'today' && !hasToday) ops.push(db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), o.id, o.name || '', tcut(hh.phone, 30), tehranDay(), '', 120, 'surg', tcut(hh.doc, 80), 'جراحی خارج نوبت', 'set', '', nowIso(), 'مشاور', ''));  const sg = String(req.sign || '');
  if (sg && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(sg) && sg.length < 300000) ops.push(db.prepare('UPDATE plans SET sign=? WHERE id=?').bind(sg, o.id));
  await db.batch(ops);
  return { ok: true, id: o.id, emailStatus: '', emailError: '' };
}
async function setFile(db, req) {
  const sets = [], args = [];
  [['fileId', 300], ['emailStatus', 20], ['emailError', 500]].forEach(([k, n]) => { if (req[k] !== undefined) { sets.push(k + '=?'); args.push(tcut(req[k], n)); } });
  if (req.emailStatus === 'sent') { sets.push('emailedAt=?'); args.push(nowIso()); }
  if (!sets.length) return { ok: true };
  await db.prepare(`UPDATE plans SET ${sets.join(', ')} WHERE id=?`).bind(...args, String(req.id || '')).run();
  return { ok: true };
}
/* a retried send (same sendId) returns the first result instead of running again */
async function once(db, sendId, fn, act) {
  sendId = tcut(sendId, 80);
  if (!sendId) return fn();
  const k = 'sid:' + (act ? act + ':' : '') + sendId;
  if (Math.random() < 0.02) await db.prepare(`DELETE FROM kv WHERE k LIKE 'sid:%' AND t < ?`).bind(Date.now() - 30 * 864e5).run();
  const ins = await db.prepare('INSERT OR IGNORE INTO kv (k,v,t) VALUES (?,?,?)').bind(k, '{"pending":1}', Date.now()).run();
  if (!ins.meta.changes) {
    let row = null;
    for (let i = 0; i < 16; i++) {
      row = await db.prepare('SELECT v,t FROM kv WHERE k=?').bind(k).first();
      if (!row) break;
      const r0 = parse(row.v, {});
      if (!r0.pending) return r0;
      if (Date.now() - row.t > 60000) break;               // abandoned attempt: run again
      await new Promise(z => setTimeout(z, 500));
    }
    if (row && Date.now() - row.t <= 60000) return { ok: false, error: 'هنوز در حال انجام است؛ کمی بعد دوباره تلاش می‌شود.' };
    await kvSet(db, k, '{"pending":1}').run();
  }
  let r;
  try { r = await fn(); } catch (e) { await db.prepare('DELETE FROM kv WHERE k=?').bind(k).run(); throw e; }
  if (r && r.ok) await kvSet(db, k, JSON.stringify(r)).run(); else await db.prepare('DELETE FROM kv WHERE k=?').bind(k).run();
  return r;
}
async function backupAll(db) {
  const q = sql => db.prepare(sql).all().then(r => r.results);
  const [plans, kv, items, moves, tasks, pays, labs, appts] = await Promise.all([q('SELECT * FROM plans'), q("SELECT k, v, t FROM kv WHERE k NOT LIKE 'sid:%'"), q('SELECT * FROM inv_items'), q('SELECT * FROM inv_moves'), q('SELECT * FROM tasks'), q('SELECT * FROM pays'), q('SELECT * FROM labs'), q('SELECT * FROM appts')]);
  const [exp, cash, att, rxlog, wb, refunds, users, intake, events] = await Promise.all(['exp', 'cash', 'att', 'rxlog', 'wb', 'refunds', 'users', 'intake', 'events'].map(t => q('SELECT * FROM ' + t))); const FX5F = await fx5Files(db, '', FX5_FILE_BUDGET), files = FX5F.rows; const audit = await q('SELECT * FROM audit').catch(() => []);
  const L2T = {}; for (const t of ['lab_dept', 'lab_proc', 'lab_wt', 'lab_step', 'lab_ret', 'lab_file']) { try { L2T[t] = await q('SELECT * FROM ' + t); } catch (e) { L2T[t] = []; } }
  await finInit(db); const FINT = {}; for (const t of Object.keys(FIN_TB)) FINT[t] = await q('SELECT * FROM ' + t);
  const INV2T = {}; for (const t of ['inv_sup', 'inv_cnt', 'inv_budget', 'inv_po', 'inv_po_line', 'lab_acct', 'lab_plist', 'lab_box', 'lab_inv', 'lab_pay', 'inv_asset', 'inv_asset_log', 'inv_kit', 'inv_kitlog', 'inv_loan', 'inv_cset', 'xl_work', 'fx_note', 'oc_clinic', 'oc_work', 'oc_pay', 'oc_pat', 'oc_ses', 'oc_pros', 'lab_ev']) { try { if (t.startsWith('oc_')) await oc2Init(db); if (t === 'fx_note') await fxInit(db); if (t.startsWith('oc_')) await ocInit(db); if (t === 'lab_ev' || t === 'lab_acct') await l8Init(db); INV2T[t] = await q('SELECT * FROM ' + t); } catch (e) { INV2T[t] = []; } } /* sec8 AR1 */
  let code = null;
  if (typeof CODE !== 'undefined') {
    const f = Object.assign({}, CODE.files), bin = {};
    if (typeof ASSETS !== 'undefined') {
      f['site/index.html'] = ASSETS['/'].d;
      for (const k of Object.keys(ASSETS)) if (ASSETS[k].b) bin['site' + k] = ASSETS[k].d; else if (k !== '/' && k !== '/index.html') f['site' + k + (k.includes('.') ? '' : '.html')] = ASSETS[k].d;
      // a ready-to-paste server file for a new Cloudflare account (site + API; import key empty; no backup key)
      f['worker_core.js'] = '/* implant-plan API + site — Cloudflare Worker (D1 binding: DB) */\n' + (CODE.files['src/hashes.js'] || '') + "const IMPORT_KEY='';\nconst SENDER='user@example.com';\n" + (CODE.files['src/defaults.js'] || '') + 'const ASSETS=' + JSON.stringify(ASSETS) + ';\n' + (CODE.files['src/main.js'] || '');
    }
    code = { files: f, bin };
  }
  const r = { ok: true, at: nowIso(), app: 'implant-plan', tables: Object.assign({ plans, kv, inv_items: items, inv_moves: moves, tasks, pays, labs, appts, exp, cash, att, rxlog, wb, refunds, users, files, intake, events, audit }, FINT, INV2T, L2T), filesNext: FX5F.next, code };
  /* oc3: the oc_plan table goes with the backup */
  try { await oc3Init(db); r.tables.oc_plan = (await db.prepare('SELECT * FROM oc_plan').all()).results; } catch (e) { r.tables.oc_plan = []; }
  /* lf1: the lab-feedback tables lf_case / lf_img go with the backup */
  try { await lfInit(db); if (r && r.tables) { r.tables.lf_case = (await db.prepare('SELECT * FROM lf_case').all()).results; r.tables.lf_img = (await db.prepare('SELECT * FROM lf_img').all()).results; } } catch (e) { }
  return r;
}
/* lf1: the import (nightly copy to Cloudflare) stores lf_case / lf_img and passes the rest on */
async function importAll(db, req) {
  if (Array.isArray(req.count)) return importAllOcPlan(db, req);
  const T = req.tables || {}, W = Array.isArray(req.wipe) ? req.wipe : [], C = { lf_case: ['id', 'no', 'st', 'at', 'upd', 'data'], lf_img: ['id', 'cs', 'at', 'd'] };
  const mine = Object.keys(C).filter(t => Array.isArray(T[t]) || W.includes(t));
  if (mine.length) { await lfInit(db); const ops = [];
    for (const t of mine) { if (W.includes(t)) ops.push(db.prepare('DELETE FROM ' + t)); for (const o of (Array.isArray(T[t]) ? T[t] : [])) if (o && o.id) ops.push(db.prepare(`INSERT OR REPLACE INTO ${t} (${C[t].join(',')}) VALUES (${C[t].map(() => '?').join(',')})`).bind(...C[t].map(k => o[k] === undefined ? null : o[k]))); }
    for (let i = 0; i < ops.length; i += 50) await db.batch(ops.slice(i, i + 50)); }
  const rest = Object.assign({}, req, { tables: Object.fromEntries(Object.entries(T).filter(([t]) => !C[t])), wipe: W.filter(t => !C[t]) });
  if (mine.length && !Object.keys(rest.tables).length && !rest.wipe.length && !Array.isArray(req.items) && !req.settings) return { ok: true, n: 0 };
  return importAllOcPlan(db, rest);
}
/* ex1 d2: the nightly copy sends oc_plan (other clinics' treatment plans) — stored after the import (also after a row-count check); only called by importAll */
async function importAllOcPlan(db, req) {
  const T = req.tables || {}; const rows = Array.isArray(T.oc_plan) ? T.oc_plan : null; const wipe = Array.isArray(req.wipe) && req.wipe.includes('oc_plan');
  const r = await importAllCore(db, req);
  if (r && r.ok && (rows || wipe)) { try { const C = ['id', 'clinic', 'pat', 's', 'note', 'at', 'by', 'upd', 'st']; const ops = []; if (wipe) ops.push(db.prepare('DELETE FROM oc_plan'));
    (rows || []).filter(x => x && x.id).forEach(x => ops.push(db.prepare(`INSERT OR REPLACE INTO oc_plan (${C.join(',')}) VALUES (${C.map(() => '?').join(',')})`).bind(...C.map(c => x[c] === undefined ? null : x[c]))));
    if (ops.length) await db.batch(ops); } catch (e) { console.error('ex1 oc_plan import', e && e.message); } }
  return r;
}
/* ex1 d: backup copy check (row counts, nothing written), then the original importAll body; only called by importAllOcPlan */
async function importAllCore(db, req) {
  if (Array.isArray(req.count)) { const out = {}; for (const t of req.count.slice(0, 120)) { if (!/^[a-z_]{2,40}$/.test(String(t))) continue; try { const r = await db.prepare(`SELECT count(*) AS n FROM ${t}`).first(); out[t] = Number(r && r.n) || 0; } catch (e) { out[t] = null; } } return { ok: true, counts: out }; }
  PW_CACHE.clear(); Q_CACHE.clear(); S_CACHE.r = null;
  await ocInit(db); const WIPE = { oc_pat: 1, oc_ses: 1, oc_pros: 1, lab_ev: 1, oc_clinic: 1, oc_work: 1, oc_pay: 1, audit: 1, plans: 1, tasks: 1, pays: 1, labs: 1, appts: 1, inv_items: 1, inv_moves: 1, inv_sup: 1, inv_cnt: 1, inv_budget: 1, inv_po: 1, inv_po_line: 1, exp: 1, cash: 1, att: 1, rxlog: 1, wb: 1, refunds: 1, users: 1, files: 1, intake: 1, events: 1, lab_dept: 1, lab_proc: 1, lab_wt: 1, lab_step: 1, lab_ret: 1, lab_file: 1, lab_acct: 1, lab_plist: 1, lab_box: 1, lab_inv: 1, lab_pay: 1, inv_asset: 1, inv_asset_log: 1, inv_kit: 1, inv_kitlog: 1, inv_loan: 1, inv_cset: 1, xl_work: 1, fx_note: 1, fin_acc: 1, fin_doc: 1, fin_line: 1, fin_svc: 1, fin_payee: 1, fin_fee: 1, fin_inv: 1, fin_bank: 1, fin_chqo: 1, fin_emp: 1, fin_payroll: 1, fin_budget: 1, fin_cost: 1 };
  await finInit(db); try { await l5Init(db); await l8Init(db); await inv3Init(db); await xl3Init(db); await fxInit(db); } catch (e) { } /* sec8 AR1 + fx1 */
  const wipe = (Array.isArray(req.wipe) ? req.wipe : []).filter(t => typeof t === 'string' && Object.prototype.hasOwnProperty.call(WIPE, t));
  if (wipe.length) await db.batch(wipe.map(t => db.prepare(`DELETE FROM ${t}`)));
  const items = Array.isArray(req.items) ? req.items : (Array.isArray((req.tables || {}).plans) ? req.tables.plans : []);
  const ops = items.filter(o => o && o.id).map(o => putRow(db, o));
  if (req.settings) ops.push(kvSet(db, 'settings', JSON.stringify(req.settings)));
  // full restore from a daily backup: kv (settings, extra passwords) and the inventory tables
  const T = req.tables || {};
  (Array.isArray(T.kv) ? T.kv : []).filter(r => r && r.k && !String(r.k).startsWith('sid:')).forEach(r => ops.push(db.prepare('INSERT OR REPLACE INTO kv (k,v,t) VALUES (?,?,?)').bind(String(r.k), String(r.v ?? ''), Number(r.t) || Date.now())));
  const ICOL = ['id', 'k', 'kind', 'b', 'sys', 'd', 'l', 'name', 'unit', 'min', 'qty', 'upd', 'act', 'avg', 'val', 'cq', 'csup'], MCOL = ['id', 'item', 'delta', 'qty', 'type', 'at', 'by', 'note', 'ref', 'refName', 'sup', 'inv', 'price', 'cost', 'val', 'day', 'cid', 'po', 'cu', 'consign', 'who'];
  const ins = (tb, cols, r) => db.prepare(`INSERT OR REPLACE INTO ${tb} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).bind(...cols.map(c => r[c] === undefined ? null : r[c]));
  (Array.isArray(T.inv_items) ? T.inv_items : []).filter(r => r && r.id).forEach(r => ops.push(ins('inv_items', ICOL, r)));
  (Array.isArray(T.inv_moves) ? T.inv_moves : []).filter(r => r && r.id).forEach(r => ops.push(ins('inv_moves', MCOL, r)));
  (Array.isArray(T.tasks) ? T.tasks : []).filter(r => r && r.id).forEach(r => ops.push(ins('tasks', ['id', 'plan', 'name', 'phone', 'kind', 'due', 'done', 'doneAt', 'note', 'by', 'created', 'info'], r)));
  items.filter(o => o && o.id).forEach(o => { const ex = ['photo', 'pros', 'sign', 'tok', 'snap', 'lost', 'pref'].filter(c => o[c] !== undefined && o[c] !== null && o[c] !== '');
    if (ex.length) ops.push(db.prepare(`UPDATE plans SET ${ex.map(c => c + '=?').join(', ')} WHERE id=?`).bind(...ex.map(c => String(o[c])), o.id)); });
  const TB = { pays: ['id', 'plan', 'name', 'kind', 'part', 'amount', 'due', 'no', 'bank', 'st', 'at', 'by', 'note', 'upd', 'pos', 'meth'], labs: ['id', 'plan', 'name', 'st', 'data', 'due', 'created', 'upd', 'log', 'no'],
    appts: ['id', 'plan', 'name', 'phone', 'day', 'time', 'dur', 'kind', 'doc', 'note', 'st', 'sms', 'created', 'by', 'task', 'onl', 'ref', 'refBy'] };
  Object.assign(TB, { lab_acct: ['id', 'name', 'kind', 'clinic', 'phone', 'code', 'plist', 'note', 'active', 'created', 'parent', 'hid'], lab_plist: ['id', 'name', 'cur', 'items', 'active', 'upd'], lab_inv: ['id', 'no', 'lab', 'acct', 'at', 'day', 'lines', 'sum', 'disc', 'vat', 'total', 'st', 'note', 'by', 'upd'], lab_pay: ['id', 'acct', 'day', 'amount', 'method', 'note', 'by', 'created', 'del'],
    inv_asset: ['id', 'no', 'cls', 'name', 'model', 'serial', 'loc', 'buyDay', 'price', 'sup', 'st', 'note', 'at', 'by', 'upd', 'act'], inv_asset_log: ['id', 'asset', 'kind', 'day', 'note', 'cost', 'who', 'by', 'at'], inv_kit: ['id', 'name', 'parts', 'note', 'act', 'at'], inv_kitlog: ['id', 'kit', 'kind', 'plan', 'pname', 'asst', 'day', 'chk', 'missing', 'note', 'by', 'at', 'ref'],
    inv_loan: ['id', 'item', 'n', 'ret', 'who', 'day', 'note', 'by', 'at', 'st'], inv_cset: ['id', 'item', 'sup', 'n', 'price', 'day', 'note', 'by', 'at'], xl_work: ['id', 'plan', 'day', 'svc', 'qty', 'doc', 'init', 'note', 'by', 'at', 'del'], fx_note: ['id', 'plan', 'at', 'stage', 'role', 'by', 'kind', 'text', 'img', 'upd', 'updBy', 'del', 'author', 'tos'], oc_clinic: ['id', 'name', 'ord', 'active', 'svc', 'ob', 'obDay', 'upd', 'by'], oc_work: ['id', 'clinic', 'day', 'patient', 'items', 'amount', 'note', 'at', 'by', 'upd', 'st', 'src', 'ref'], oc_pay: ['id', 'clinic', 'day', 'kind', 'amount', 'due', 'no', 'bank', 'cst', 'note', 'at', 'by', 'upd', 'st'], oc_pat: ['id', 'clinic', 'name', 'note', 'at', 'by', 'upd', 'st'], oc_ses: ['id', 'clinic', 'pat', 'n', 'day', 'imp', 'items', 'amount', 'last', 'note', 'work', 'at', 'by', 'upd', 'st'], oc_pros: ['id', 'clinic', 'pat', 'stage', 'day', 'amount', 'note', 'work', 'at', 'by', 'st'], lab_ev: ['id', 'at', 'day', 'lab', 'no', 'pname', 'acct', 'acctName', 'doc', 'uid', 'uname', 'role', 'act', 'step', 'dept', 'detail'] }); /* sec8 AR1 + fx1 + oc1 + lab8 */
  (Array.isArray(T.lab_box) ? T.lab_box : []).filter(r => r && r.no != null).forEach(r => ops.push(ins('lab_box', ['no', 'note', 'active', 'sort'], r)));
  Object.assign(TB, { exp: ['id', 'day', 'cat', 'amount', 'pay', 'note', 'by', 'at', 'del'], att: ['id', 'uid', 'name', 'role', 'day', 'inAt', 'outAt', 'inIp', 'outIp'], rxlog: ['id', 'plan', 'at', 'by', 'items'], wb: ['id', 'plan', 'kind', 'until', 'note', 'by', 'at'],
    refunds: ['id', 'plan', 'name', 'amount', 'note', 'st', 'by', 'at', 'paidAt', 'paidBy', 'method', 'upd'], users: ['id', 'name', 'role', 'ph', 'pk', 'active', 'created', 'upd', 'by', 'lab'],
    files: ['id', 'plan', 'kind', 'name', 'mime', 'size', 'thumb', 'data', 'note', 'at', 'by', 'del'], events: ['id', 'plan', 'at', 'user', 'role', 'kind', 'cat', 'title', 'detail', 'undo', 'undone'] });
  Object.assign(TB, { lab_dept: ['id', 'name', 'flags', 'active', 'sort'], lab_proc: ['id', 'name', 'steps', 'active'], lab_wt: ['id', 'name', 'proc', 'active', 'sort'], lab_step: ['id', 'lab', 'idx', 'dept', 'dname', 'grp', 'st', 'asg', 'asg_name', 'acc_by', 'acc_name', 'acc_at', 'done_by', 'done_name', 'done_at', 'note'], lab_ret: ['id', 'lab', 'plan', 'at', 'day', 'kind', 'dept', 'dname', 'suser', 'designer', 'reason', 'by', 'wt', 'no', 'name'], lab_file: ['id', 'lab', 'plan', 'kind', 'name', 'size', 'gz', 'n', 'done', 'by', 'uid', 'role', 'at', 'del'] });
  Object.assign(TB, { inv_sup: ['id', 'name', 'phone', 'note', 'act', 'at'], inv_cnt: ['id', 'at', 'day', 'by', 'note', 'lines'], inv_po: ['id', 'no', 'sup', 'day', 'due', 'st', 'note', 'by', 'at'], inv_po_line: ['id', 'po', 'item', 'qty', 'price'] });
  (Array.isArray(T.inv_budget) ? T.inv_budget : []).filter(r => r && r.month && r.grp).forEach(r => ops.push(ins('inv_budget', ['month', 'grp', 'amount'], r)));
  (Array.isArray(T.intake) ? T.intake : []).filter(r => r && r.tok).forEach(r => ops.push(ins('intake', ['tok', 'created', 'exp', 'st', 'name', 'phone', 'data', 'sign', 'plan', 'by', 'filledAt'], r)));
  Object.keys(TB).forEach(tb => (Array.isArray(T[tb]) ? T[tb] : []).filter(r => r && r.id).forEach(r => ops.push(ins(tb, TB[tb], r))));
  Object.keys(FIN_TB).forEach(tb => (Array.isArray(T[tb]) ? T[tb] : []).filter(r => r && r[FIN_TB[tb][0]] != null).forEach(r => ops.push(ins(tb, FIN_TB[tb], r))));
  (Array.isArray(T.audit) ? T.audit : []).filter(r => r && r.n != null).forEach(r => ops.push(ins('audit', ['n', 'at', 'user', 'role', 'action', 'target', 'info', 'ip'], r)));
  (Array.isArray(T.cash) ? T.cash : []).filter(r => r && r.day).forEach(r => ops.push(ins('cash', ['day', 'cashIn', 'cardIn', 'chqN', 'chqSum', 'cashOut', 'counted', 'diff', 'note', 'by', 'at'], r)));
  ops.push(bump(db));
  for (let i = 0; i < ops.length; i += 50) await db.batch(ops.slice(i, i + 50));
  await inv2Fill(db);
  const c = await db.prepare('SELECT COUNT(*) AS n FROM plans').first();
  return { ok: true, count: c.n };
}

/* failed-password lockout: 20 per 15-minute window per IP (IPv6 per /64); atomic counter so parallel requests can't reset it */
const ipKey = ip => { ip = String(ip); const m = ip.match(/(\d+\.\d+\.\d+\.\d+)$/); if (m) return m[1]; if (!ip.includes(':')) return ip; const [a, b = ''] = ip.split('::'); const A = a ? a.split(':') : [], B = b ? b.split(':') : []; return [...A, ...Array(Math.max(0, 8 - A.length - B.length)).fill('0'), ...B].slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(':'); };
const failKey = ip => 'fail:' + ipKey(ip) + ':' + Math.floor(Date.now() / 9e5);
const AUTH_PEND = new Map(), PW_CACHE = new Map();
let PW_GEN = 0; { const c8 = PW_CACHE.clear.bind(PW_CACHE); PW_CACHE.clear = () => { PW_GEN++; c8(); }; } /* sec8 AR3 */
const failKeyAll = () => 'fail:all:' + Math.floor(Date.now() / 9e5);
async function failChk(db, ip) { const n = Number(await kvGet(db, failKey(ip))) || 0; if (n >= 20) { const ips = parse(await kvGet(db, 'attIps'), []) || [], me = ipKey(ip); if (!ips.some(x => x.k === me) || n >= 60) return true; }
  return false; }
async function failAdd(db, ip) { const now = Date.now(); await db.batch([db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(failKey(ip), now), db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(failKeyAll(), now), db.prepare(`DELETE FROM kv WHERE k LIKE 'fail:%' AND t < ?`).bind(now - 36e5)]); }
/* ===== p5: online intake, post-op/prescription templates, win-back, attendance, performance, simple accounting ===== */
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const tehStart = day => new Date(day + 'T00:00:00+03:30').toISOString();
/* -- online intake form (public page /f#token) -- */
async function intakeNew(db, req) {
  const tok = hex(18), now = nowIso();
  if (Math.random() < 0.05) await db.prepare(`DELETE FROM intake WHERE created < ?`).bind(new Date(Date.now() - 90 * 864e5).toISOString()).run();
  await db.prepare('INSERT INTO intake (tok,created,exp,st,name,phone,data,sign,plan,by,filledAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(tok, now, new Date(Date.now() + 10 * 864e5).toISOString(), 'new', tcut(req.name, 100), tcut(req.phone, 30), '', '', '', tcut(req.by, 60), '').run();
  return { ok: true, tok };
}
async function intakeRow(db, req) {
  const tok = String(req.tok || ''), ip = tcut(req._ip, 60) || 'x';
  if (await ikChk(db, ip)) return { err: 'تلاش زیاد بود؛ کمی بعد دوباره امتحان کنید.' };
  const r = /^[0-9a-f]{36}$/.test(tok) ? await db.prepare('SELECT * FROM intake WHERE tok=?').bind(tok).first() : null;
  if (!r) { await ikAdd(db, ip); await new Promise(x => setTimeout(x, 500)); return { err: 'این لینک معتبر نیست؛ لطفاً با کلینیک تماس بگیرید.' }; }
  if (r.st === 'used' || r.exp < nowIso()) return { err: 'این فرم بسته شده است. اگر لازم است کلینیک لینک تازه می‌فرستد.' };
  return { r };
}
async function intakeGet(db, req) {
  const { r, err } = await intakeRow(db, req); if (err) return { ok: false, error: err };
  const s = await settings(db), d = parse(r.data, {});
  const fl = r.st === 'filled';
  return { ok: true, clinic: s.clinic || '', consent: s.consent || '', name: fl ? '' : (r.name || ''), phone: fl ? '' : (r.phone || ''), filled: fl, p: fl ? null : (d.p || null) };
}
async function intakeSubmit(db, req) {
  const { r, err } = await intakeRow(db, req); if (err) return { ok: false, error: err };
  if (r.st === 'filled') return { ok: false, error: 'این فرم قبلاً فرستاده شده است. اگر چیزی را باید اصلاح کنید، روز مراجعه به پذیرش بگویید.' };
  const p = cleanPatient(req.p); if (!p.name) return { ok: false, error: 'نام و نام خانوادگی را بنویسید.' };
  if (!/^0?9\d{9}$/.test(String(p.phone || '').replace(/[^\d]/g, '').replace(/^98/, '0'))) return { ok: false, error: 'شماره‌ی موبایل را درست بنویسید.' };
  const sign = String(req.sign || '');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sign) || sign.length > 90000) return { ok: false, error: 'لطفاً رضایت‌نامه را امضا کنید.' };
  const data = { p: { name: p.name, nid: p.nid, phone: p.phone, age: p.age, city: p.city, ref: p.ref, note: p.note, med: p.med }, consent: tcut(req.consent, 6000) };
  await db.batch([db.prepare(`UPDATE intake SET st='filled', name=?, phone=?, data=?, sign=?, filledAt=? WHERE tok=?`).bind(p.name, p.phone, JSON.stringify(data), sign, nowIso(), r.tok), bump(db)]);
  return { ok: true };
}
async function intakeUse(db, tok, plan, by) {
  const r = await db.prepare(`SELECT * FROM intake WHERE tok=? AND st='filled'`).bind(String(tok || '')).first(); if (!r) return;
  const ops = [db.prepare(`UPDATE intake SET st='used', plan=? WHERE tok=?`).bind(plan, r.tok), bump(db)];
  const d = parse(r.data, {});
  if (r.sign) ops.push(db.prepare('INSERT INTO files (id,plan,kind,name,mime,size,thumb,data,note,at,by,del) VALUES (?,?,?,?,?,?,?,?,?,?,?,0)')
    .bind(uuid(), plan, 'doc', 'امضای رضایت‌نامه (فرم آنلاین)', 'image/png', Math.round(r.sign.length * 3 / 4), r.sign.length < 60000 ? r.sign : '', r.sign.split(',')[1], tcut('امضا شده در ' + (r.filledAt || '').slice(0, 16).replace('T', ' ') + ' — ' + (d.consent || ''), 300), nowIso(), tcut(by, 60)));
  await db.batch(ops);
}
async function intakeDel(db, req) { await db.batch([db.prepare(`UPDATE intake SET st='used' WHERE tok=?`).bind(String(req.tok || '')), bump(db)]); return { ok: true }; }
/* -- post-op instructions and prescription templates -- */
const RX_DEFAULT = { approved: false, items: [
  { id: 'post', kind: 'post', title: 'دستورات بعد از جراحی ایمپلنت', text: 'تا یک ساعت گاز استریل را محکم روی محل جراحی گاز بگیرید.\nتا ۲۴ ساعت دهان را نشویید، تف نکنید و با نی چیزی ننوشید.\nدر ۲۴ ساعت اول، روی صورت در ناحیه‌ی جراحی کمپرس سرد (۲۰ دقیقه گذاشتن، ۲۰ دقیقه برداشتن) بگذارید.\nتا ۳ روز غذای نرم و ولرم بخورید و با سمت جراحی‌شده نجوید.\nتا یک هفته سیگار و قلیان نکشید.\nداروها را دقیقاً طبق نسخه مصرف کنید.\nاز روز دوم، بعد از غذا با دهان‌شویه‌ی تجویزشده به‌آرامی شستشو دهید.\nاگر خونریزی شدید، تب یا تورم رو به افزایش بعد از روز سوم داشتید، با کلینیک تماس بگیرید.' },
  { id: 'sinus', kind: 'post', title: 'دستورات تکمیلی بعد از سینوس‌لیفت', text: 'تا دو هفته فین نکنید و با دهان باز عطسه کنید.\nاز پرواز، غواصی و فعالیت سنگین تا دو هفته خودداری کنید.\nاگر از بینی خونریزی یا ترشح زیاد داشتید با کلینیک تماس بگیرید.' },
  { id: 'rx', kind: 'rx', title: 'نسخه‌ی بعد از جراحی (نمونه — پزشک تکمیل کند)', text: 'نام دارو — دوز — دفعات — مدت\n(این متن نمونه است و تا پزشک آن را تکمیل و ذخیره نکند چاپ نمی‌شود.)' }] };
async function rxGet(db) { const t = parse(await kvGet(db, 'rxtpl'), null) || RX_DEFAULT; return { ok: true, tpl: t }; }
async function rxSave(db, req, role) {
  const items = (Array.isArray(req.items) ? req.items : []).slice(0, 30).map((x, i) => ({ id: tcut(x && x.id, 30) || ('t' + i + hex(3)), kind: x && x.kind === 'rx' ? 'rx' : 'post', title: tcut(x && x.title, 120), text: tcut(x && x.text, 4000) })).filter(x => x.title && x.text);
  if (!items.length) return { ok: false, error: 'دست‌کم یک قالب لازم است.' };
  const t = { items, approved: role === 'doctor', by: tcut(req.by, 60), at: nowIso() };
  await kvSet(db, 'rxtpl', JSON.stringify(t)).run(); return { ok: true, tpl: t };
}
async function rxGive(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const t = parse(await kvGet(db, 'rxtpl'), null) || RX_DEFAULT; if (!t.approved) return { ok: false, error: 'پزشک باید یک بار قالب‌های نسخه و دستور را بازبینی و ذخیره کند.' };
  const ids = Array.isArray(req.ids) ? req.ids.map(String) : [], items = t.items.filter(x => ids.includes(x.id));
  if (!items.length) return { ok: false, error: 'دست‌کم یک مورد را انتخاب کنید.' };
  const id = uuid(), now = nowIso();
  await db.batch([db.prepare('INSERT INTO rxlog (id,plan,at,by,items) VALUES (?,?,?,?,?)').bind(id, o.id, now, tcut(req.by, 60), JSON.stringify(items.map(x => ({ title: x.title, kind: x.kind, text: x.text })))), bump(db)]);
  return { ok: true, id, at: now, items };
}
/* -- win-back: patients who drifted away -- */
async function winback(db) {
  const td = tehranDay(), now = nowIso(), y1 = new Date(Date.now() - 365 * 864e5).toISOString(), d30 = new Date(Date.now() - 30 * 864e5).toISOString();
  const [pl, rc, sn] = await db.batch([
    db.prepare(`SELECT id, name, status, queue, data, lost, doneAt, updatedAt, surgN, pros FROM plans WHERE ? <> '' AND (queue IN ('undecided','lost') OR (status IN ('confirmed','modified') AND (queue IS NULL OR queue IN ('','done')) AND COALESCE(surgN,0)=0) OR (pros IS NOT NULL AND pros<>''))`).bind(y1),
    db.prepare(`SELECT t.plan, t.name, t.phone, t.due FROM tasks t WHERE t.kind='recall' AND t.done=0 AND t.due < ?`).bind(addDays(-14)),
    db.prepare(`SELECT plan, kind, until FROM wb WHERE until > ?`).bind(now)]);
  const skip = new Set(sn.results.map(x => x.plan + '|' + x.kind)), out = [], BUSY = await pr2Busy(db, td);
  const add = (kind, o, since, info, phone) => { if (!skip.has(o.id + '|' + kind)) out.push({ kind, id: o.id, name: o.name || '', phone: phone || '', since: since || '', info: info || '' }); };
  for (const o of pl.results) {
    const h = (parse(o.data, {}).h) || {};
    if (o.queue === 'undecided' || o.queue === 'lost') { const l = parse(o.lost, {}) || {}; add('lost', o, l.at || o.updatedAt, l.cr || l.r || '', h.phone); continue; }
    const pr = parse(o.pros, null);
    if (pr && pr.stage === 'pause') { if (pr.pause && pr.pause.stop) add('pros', o, pr.pause.stop, 'pause', h.phone); continue; }
    if (pr && pr.stage === 'fail') continue;
    if (pr && pr.stage && pr.stage !== 'done' && BUSY.has(o.id)) continue;
    if (pr && pr.stage && pr.stage !== 'done') { const at = pr.at || '', late = pr.stage === 'heal' ? (pr.ready && pr.ready < addDays(-30)) : (at && at < new Date(Date.now() - 45 * 864e5).toISOString()); if (late) add('pros', o, pr.stage === 'heal' ? pr.ready : at, pr.stage, h.phone); continue; }
    if ((o.status === 'confirmed' || o.status === 'modified') && !Number(o.surgN) && (o.doneAt || o.updatedAt) < d30) add('nosurg', o, o.doneAt || o.updatedAt, '', h.phone);
  }
  for (const t of rc.results) if (!skip.has(t.plan + '|recall')) out.push({ kind: 'recall', id: t.plan, name: t.name || '', phone: t.phone || '', since: t.due, info: '' });
  out.sort((a, b) => String(b.since).localeCompare(String(a.since)));
  const r = { ok: true, items: out.slice(0, 5000), total: out.length, today: td };
  /* m18 (3): patients whose booking task was closed with «بیمار نمی‌آید» and who got no task or appointment since */
  try { if (r && r.ok && Array.isArray(r.items)) {
    const rows = (await db.prepare(`SELECT t.plan, t.name, t.phone, t.kind, t.info, t.doneAt, t.note FROM tasks t JOIN plans p ON p.id=t.plan WHERE t.done=1 AND t.note LIKE ? AND COALESCE(p.queue,'')<>'lost' AND NOT EXISTS (SELECT 1 FROM tasks x WHERE x.plan=t.plan AND x.created>t.doneAt) AND NOT EXISTS (SELECT 1 FROM appts a WHERE a.plan=t.plan AND a.created>t.doneAt) ORDER BY t.doneAt DESC`).bind(M18_NO + '%').all()).results;
    const sn = (await db.prepare('SELECT plan, kind FROM wb WHERE until > ?').bind(nowIso()).all()).results, skip = new Set(sn.map(x => x.plan + '|' + x.kind)), have = new Set(r.items.map(x => x.id));
    for (const t of rows) { const kind = (t.kind === 'book' || t.kind === 'reno') && t.info !== 'reimp' && t.info !== 'cont' ? 'nosurg' : 'pros'; /* re-implant / unfinished surgery: the patient was operated, not «جراحی نکرده» */ if (have.has(t.plan) || skip.has(t.plan + '|' + kind)) continue; have.add(t.plan);
      r.items.push({ kind, id: t.plan, name: t.name || '', phone: t.phone || '', since: t.doneAt || '', info: String(t.note || '').slice(M18_NO.length) }); }
    r.items.sort((a, b) => String(b.since).localeCompare(String(a.since))); r.total = Math.max(Number(r.total) || 0, r.items.length); } } catch (e) { }
  /* m54a: closed files leave the list; prosthesis tasks 30+ days late are listed */
  try { if (r && r.ok && Array.isArray(r.items)) { const S = new Set(await m54Closed(db)), have = new Set(r.items.map(x => x.id));
    const sn = new Set((await db.prepare('SELECT plan, kind FROM wb WHERE until > ?').bind(nowIso()).all()).results.map(x => x.plan + '|' + x.kind));
    const late = (await db.prepare(`SELECT t.plan, t.name, t.phone, MIN(t.due) due, t.kind FROM tasks t JOIN plans p ON p.id=t.plan WHERE t.done=0 AND t.kind IN ('impr','uncover') AND t.due<? AND COALESCE(p.queue,'') NOT IN ('lost','surgery','surgpart') GROUP BY t.plan`).bind(addDays(-30)).all()).results;
    for (const t of late) { if (have.has(t.plan) || sn.has(t.plan + '|pros')) continue; r.items.push({ kind: 'pros', id: t.plan, name: t.name || '', phone: t.phone || '', since: t.due, info: 'heal' }); }
    r.items = r.items.filter(x => !S.has(x.id)); r.items.sort((a, b) => String(b.since).localeCompare(String(a.since))); r.total = r.items.length; } } catch (e) { console.error('m54a winback', e && e.message); }
  return r;
}
async function wbSnooze(db, req) {
  const kind = ['lost', 'nosurg', 'recall', 'pros'].includes(req.kind) ? req.kind : ''; if (!kind) return { ok: false, error: 'نوع نامعتبر' };
  const days = Math.max(1, Math.min(3650, Number(req.days) || 30)), until = new Date(Date.now() + days * 864e5).toISOString();
  await db.prepare('INSERT OR REPLACE INTO wb (id,plan,kind,until,note,by,at) VALUES (?,?,?,?,?,?,?)').bind(tcut(req.id, 60) + '|' + kind, tcut(req.id, 60), kind, until, tcut(req.note, 300), tcut(req.by, 60), nowIso()).run();
  return { ok: true };
}
/* -- attendance (personal accounts only, from the clinic internet) -- */
async function attIpsGet(db) { return parse(await kvGet(db, 'attIps'), []) || []; }
async function attMe(db, req) {
  const ips = await attIpsGet(db), mine = ipKey(req._ip || ''), inside = !ips.length ? false : ips.some(x => x.k === mine);
  if (!req._user) return { ok: true, personal: false, inside, set: ips.length > 0 };
  const { results } = await db.prepare('SELECT * FROM att WHERE uid=? AND day=? ORDER BY inAt').bind(req._user.id, tehranDay()).all();
  return { ok: true, personal: true, inside, set: ips.length > 0, rows: results };
}
async function attMark(db, req) {
  if (!req._user) return { ok: false, error: 'برای ثبت ورود و خروج باید با حساب شخصی وارد شوید.' };
  const ips = await attIpsGet(db); if (!ips.some(x => x.k === ipKey(req._ip || ''))) return { ok: false, error: 'ثبت ورود و خروج فقط با اینترنت (وای‌فای) خود کلینیک ممکن است.' };
  const day = tehranDay(), now = nowIso(), open = await db.prepare(`SELECT * FROM att WHERE uid=? AND day=? AND (outAt IS NULL OR outAt='') ORDER BY inAt DESC`).bind(req._user.id, day).first();
  if (req.type === 'in') { if (open) return { ok: false, error: 'ورود امروز شما قبلاً ثبت شده است.' }; await db.prepare('INSERT INTO att (id,uid,name,role,day,inAt,outAt,inIp,outIp) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(), req._user.id, req._user.name, req._role, day, now, '', tcut(req._ip, 60), '').run(); }
  else { if (!open) return { ok: false, error: 'ورودی باز برای امروز ثبت نشده است.' }; await db.prepare('UPDATE att SET outAt=?, outIp=? WHERE id=?').bind(now, tcut(req._ip, 60), open.id).run(); }
  return { ok: true };
}
async function attIps(db, req) {
  let ips = await attIpsGet(db);
  if (req.op === 'add') { const k = ipKey(req._ip || ''); if (!k || k === 'x') return { ok: false, error: 'آدرس اینترنت این دستگاه پیدا نشد.' }; if (!ips.some(x => x.k === k)) ips.push({ k, label: tcut(req.label, 60) || 'اینترنت کلینیک', at: nowIso() }); }
  if (req.op === 'del') ips = ips.filter(x => x.k !== String(req.k || ''));
  if (req.op) await kvSet(db, 'attIps', JSON.stringify(ips.slice(0, 20))).run();
  return { ok: true, ips, mine: ipKey(req._ip || '') };
}
async function attReport(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  const { results } = await db.prepare('SELECT uid, name, role, day, inAt, outAt FROM att WHERE day>=? AND day<=? ORDER BY day, inAt').bind(from, to).all();
  return { ok: true, rows: results, from, to };
}
const ROLE_FA = { doctor: 'پزشک', consultant: 'مشاور', staff: 'پذیرش', surgery: 'دستیار جراحی', lab: 'لابراتوار', inventory: 'انبار', manager: 'مدیر' };
/* -- performance per person (from the change log) and per doctor (from plans) -- */
async function perf(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), a = tehStart(from), b = tehStart(addDays(1, to));
  const [au, pl, ap] = await db.batch([
    db.prepare(`SELECT user, role, action, info FROM audit WHERE at>=? AND at<?`).bind(a, b),
    db.prepare(`SELECT status, total, data, createdAt FROM plans WHERE createdAt>=? AND createdAt<?`).bind(a, b),
    db.prepare(`SELECT by, st FROM appts WHERE day>=? AND day<=? AND st IN ('done','noshow','set')`).bind(from, to)]);
  const P = {};
  for (const r of au.results) { const k = r.user || ('رمز مشترک ' + (ROLE_FA[r.role] || r.role)), x = P[k] = P[k] || { name: k, role: r.role, n: 0, acts: {}, pay: 0 }; x.n++; x.acts[r.action] = (x.acts[r.action] || 0) + 1; if (r.action === 'payAdd') { const s = parse(r.info, {}); x.pay += Number(s.pay && s.pay.amount) || 0; } }
  for (const r of ap.results) { const k = r.by || ''; if (!k || !P[k]) continue; const x = P[k]; x.ap = x.ap || { done: 0, noshow: 0 }; if (r.st === 'done') x.ap.done++; if (r.st === 'noshow') x.ap.noshow++; }
  const D = {};
  for (const o of pl.results) { const doc = ((parse(o.data, {}).h) || {}).doc || 'نامشخص', x = D[doc] = D[doc] || { doc, plans: 0, conf: 0, value: 0 }; x.plans++; if (o.status === 'confirmed' || o.status === 'modified') { x.conf++; x.value += Number(o.total) || 0; } }
  return { ok: true, from, to, people: Object.values(P).sort((x, y) => y.n - x.n), docs: Object.values(D).sort((x, y) => y.plans - x.plans) };
}
/* -- simple accounting -- */
const EXP_CAT = ['salary', 'rent', 'supply', 'lab', 'implant', 'ads', 'bills', 'equip', 'other'];
async function expAdd(db, req, role) {
  { const e = fx7AmtErr(req.e && req.e.amount, 'هزینه'); if (e) return { ok: false, error: e }; } /* M7: the amount is digits only */
  const e = req.e || {}, amount = Math.max(0, Math.min(1e13, parseInt(toEnD(e.amount).replace(/[^\d]/g, ''), 10) || 0));
  if (!isDay(e.day)) return { ok: false, error: 'تاریخ را درست وارد کنید.' }; if (!amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
  { const set = await finSet(db); if (set.lockDay && e.day <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' }; }
  if (role !== 'accountant' && await db.prepare('SELECT day FROM cash WHERE day=?').bind(e.day).first()) return { ok: false, error: 'صندوق آن روز بسته شده است؛ ثبت یا حذف هزینه‌ی آن روز فقط با حسابدار ممکن است.' };
  await db.prepare('INSERT INTO exp (id,day,cat,amount,pay,note,by,at,del) VALUES (?,?,?,?,?,?,?,?,0)').bind(uuid(), e.day, EXP_CAT.includes(e.cat) ? e.cat : 'other', amount, ['cash', 'card', 'bank'].includes(e.pay) ? e.pay : 'cash', tcut(e.note, 300), tcut(req.by, 60), nowIso()).run();
  return { ok: true };
}
async function expDel(db, req, role) { { const row = await db.prepare('SELECT day FROM exp WHERE id=?').bind(String(req.eid || '')).first(); const set = await finSet(db); if (row && set.lockDay && row.day <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' };
  if (row && role !== 'accountant' && await db.prepare('SELECT day FROM cash WHERE day=?').bind(row.day).first()) return { ok: false, error: 'صندوق آن روز بسته شده است؛ ثبت یا حذف هزینه‌ی آن روز فقط با حسابدار ممکن است.' }; } const r = await db.prepare('UPDATE exp SET del=1 WHERE id=? AND del=0').bind(String(req.eid || '')).run(); return r.meta.changes ? { ok: true } : { ok: false, error: 'پیدا نشد.' }; }
async function cashDay(db, req) {
  const day = isDay(req.day) ? req.day : tehranDay(), a = tehStart(day), b = tehStart(addDays(1, day));
  const [py, ex, cl] = await db.batch([db.prepare(`SELECT kind, amount, st, name, at, by, pos FROM pays WHERE at>=? AND at<? ORDER BY at`).bind(a, b),
    db.prepare(`SELECT * FROM exp WHERE day=? AND del=0 ORDER BY at`).bind(day), db.prepare(`SELECT * FROM cash WHERE day=?`).bind(day)]);
  const rfc = (await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE st='paid' AND method='cash' AND paidAt>=? AND paidAt<?`).bind(a, b).first() || {}).s || 0;
  const sum = f => py.results.filter(p => p.st !== 'del').filter(f).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const cashIn = sum(p => p.kind === 'cash'), cardIn = sum(p => p.kind === 'card'), chq = py.results.filter(p => p.kind === 'chq' && p.st !== 'del'), cashOut = ex.results.filter(e => e.pay === 'cash').reduce((s, e) => s + e.amount, 0) + Number(rfc);
  const r = { ok: true, day, cashIn, cardIn, chqN: chq.length, chqSum: chq.reduce((s, p) => s + (Number(p.amount) || 0), 0), cashOut, expected: cashIn - cashOut, pays: py.results, exps: ex.results, closed: cl.results[0] || null };
  /* dm6: the cash drawer of a day: a float given from the drawer leaves it, a float returned comes back (received money and expenses are not changed) */
  try { if (r && r.ok) { await dm6Init(db);
      const p = (await db.prepare("SELECT kind, COALESCE(SUM(amount),0) s FROM dm6_petty WHERE day=? AND del=0 AND src='cash' GROUP BY kind").bind(r.day).all()).results, g = Number((p.find(x => x.kind === 'give') || {}).s) || 0, b = Number((p.find(x => x.kind === 'back') || {}).s) || 0;
      r.pettyOut = g; r.pettyIn = b; r.cashOut += g; r.expected = r.expected - g + b; } } catch (e) { console.error('dm6 cashDay', e && e.message); } return r;
}
async function cashClose(db, req, role) {
  { const e = fx7AmtErr(req.counted, 'شمارش صندوق'); if (e) return { ok: false, error: e }; } /* M7: the counted amount is digits only */
  { const day0 = isDay(req.day) ? req.day : tehranDay(), set = await finSet(db); if (set.lockDay && day0 <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' };
    if (role !== 'accountant' && await db.prepare('SELECT day FROM cash WHERE day=?').bind(day0).first()) return { ok: false, error: 'صندوق این روز قبلاً بسته شده است؛ بستن دوباره فقط با حسابدار ممکن است.' }; }
  const c = await cashDay(db, req), counted = Math.max(0, parseInt(toEnD(req.counted).replace(/[^\d]/g, ''), 10) || 0);
  await db.prepare('INSERT INTO cash (day,cashIn,cardIn,chqN,chqSum,cashOut,counted,diff,note,by,at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET cashIn=excluded.cashIn, cardIn=excluded.cardIn, chqN=excluded.chqN, chqSum=excluded.chqSum, cashOut=excluded.cashOut, counted=excluded.counted, diff=excluded.diff, note=excluded.note, by=excluded.by, at=excluded.at')
    .bind(c.day, c.cashIn, c.cardIn, c.chqN, c.chqSum, c.cashOut, counted, counted - c.expected, tcut(req.note, 300), tcut(req.by, 60), nowIso()).run();
  return { ok: true, diff: counted - c.expected };
}
async function accReport(db, req, role) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), a = tehStart(from), b = tehStart(addDays(1, to));
  const [py, ex, pl, pa] = await db.batch([
    db.prepare(`SELECT kind, amount, st, due, at FROM pays WHERE (kind<>'chq' AND at>=? AND at<?) OR (kind='chq' AND due>=? AND due<=?)`).bind(a, b, from, to),
    db.prepare(`SELECT cat, amount FROM exp WHERE del=0 AND day>=? AND day<=?`).bind(from, to),
    db.prepare('SELECT 1 WHERE 0'), db.prepare('SELECT 1 WHERE 0')]); /* perf2: these two results were never used */
  const inc = { cash: 0, card: 0, chq: 0, chqWait: 0, chqBounce: 0 };
  for (const p of py.results) { const v = Number(p.amount) || 0; if (p.st === 'del') continue; if (p.kind === 'arc') { inc.arc = (inc.arc || 0) + (p.st === 'ok' ? v : 0); continue; } /* fix6b A6 */ if (p.kind === 'chq') { if (p.st === 'ok') inc.chq += v; else if (p.st === 'bounce') inc.chqBounce += v; else inc.chqWait += v; } else if (p.st === 'ok') inc[p.kind === 'card' ? 'card' : 'cash'] += v; }
  const exp = {}; for (const e of ex.results) exp[e.cat] = (exp[e.cat] || 0) + e.amount;
  { const rf = await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE st='paid' AND paidAt>=? AND paidAt<?`).bind(a, b).first(); if (rf && Number(rf.s)) exp.refund = Number(rf.s); }
  const paid = {}, wait = {}; for (const p of pa.results) { if (p.st === 'ok') paid[p.plan] = (paid[p.plan] || 0) + (Number(p.amount) || 0); else if (p.kind === 'chq' && p.st === 'wait') wait[p.plan] = (wait[p.plan] || 0) + (Number(p.amount) || 0); }
  const { debt, cred } = await fx4Lists(db, role); /* fx4 */
  debt.sort((x, y) => y.rest - x.rest);
  const byPos = (await db.prepare(`SELECT COALESCE(pos,'') id, SUM(amount) s, COUNT(*) n FROM pays WHERE kind='card' AND st='ok' AND at>=? AND at<? GROUP BY COALESCE(pos,'') ORDER BY s DESC`).bind(a, b).all()).results;
  return { ok: true, byPos, from, to, inc, exp, debt: debt.slice(0, 300), debtSum: debt.reduce((s, d) => s + d.rest, 0), cred: cred.slice(0, 300), credSum: cred.reduce((s, d) => s + d.credit, 0) };
}

/* ===== p6: full accounting (double entry) — accountant role ===== */
const FIN_ACC = [
  ['1', 'دارایی‌ها', 'A', ''], ['11', 'دارایی‌های جاری', 'A', '1'],
  ['1101', 'صندوق', 'A', '11'], ['1102', 'تنخواه‌گردان', 'A', '11'], ['1103', 'بانک‌ها', 'A', '11'], ['1104', 'کارتخوان‌ها (در راه بانک)', 'A', '11'],
  ['1105', 'اسناد دریافتنی (چک‌های بیماران)', 'A', '11'], ['1106', 'حساب‌های دریافتنی بیماران', 'A', '11'], ['1107', 'مساعده و پیش‌پرداخت پرسنل', 'A', '11'],
  ['1108', 'موجودی ایمپلنت و قطعات', 'A', '11'], ['1109', 'سایر دریافتنی‌ها', 'A', '11'],
  ['12', 'دارایی‌های ثابت', 'A', '1'], ['1201', 'تجهیزات پزشکی', 'A', '12'], ['1202', 'اثاثه و منصوبات', 'A', '12'], ['1203', 'استهلاک انباشته', 'A', '12'],
  ['2', 'بدهی‌ها', 'L', ''], ['21', 'بدهی‌های جاری', 'L', '2'],
  ['2101', 'حساب‌های پرداختنی (تأمین‌کنندگان)', 'L', '21'], ['2102', 'اسناد پرداختنی (چک‌های کلینیک)', 'L', '21'], ['2103', 'سهم پزشکان و همکاران پرداختنی', 'L', '21'],
  ['2104', 'حقوق پرداختنی', 'L', '21'], ['2105', 'حق بیمه‌ی پرداختنی', 'L', '21'], ['2106', 'مالیات حقوق پرداختنی', 'L', '21'], ['2107', 'مالیات بر ارزش افزوده‌ی پرداختنی', 'L', '21'],
  ['2108', 'پیش‌دریافت از بیماران', 'L', '21'], ['2109', 'سایر پرداختنی‌ها', 'L', '21'],
  ['3', 'حقوق صاحبان سرمایه', 'E', ''], ['3101', 'سرمایه', 'E', '3'], ['3102', 'برداشت شرکا', 'E', '3'], ['3103', 'سود (زیان) انباشته', 'E', '3'],
  ['4', 'درآمدها', 'I', ''], ['4101', 'درآمد خدمات جراحی', 'I', '4'], ['4102', 'درآمد خدمات پروتز', 'I', '4'], ['4103', 'فروش قطعات', 'I', '4'],
  ['4104', 'سایر درآمدها', 'I', '4'], ['4105', 'درآمد سایر خدمات', 'I', '4'], ['4201', 'تخفیفات اعطایی', 'I', '4'],
  ['5', 'بهای تمام‌شده‌ی خدمات', 'X', ''], ['5101', 'سهم پزشکان و همکاران', 'X', '5'], ['5102', 'ایمپلنت و قطعات مصرفی', 'X', '5'], ['5103', 'هزینه‌ی لابراتوار', 'X', '5'], ['5104', 'مواد مصرفی پزشکی', 'X', '5'],
  ['6', 'هزینه‌های عملیاتی', 'X', ''], ['6101', 'حقوق و دستمزد', 'X', '6'], ['6102', 'بیمه‌ی سهم کارفرما', 'X', '6'], ['6103', 'اجاره', 'X', '6'], ['6104', 'قبوض و شارژ', 'X', '6'],
  ['6105', 'تبلیغات', 'X', '6'], ['6106', 'تعمیرات و نگهداری', 'X', '6'], ['6107', 'کارمزد بانکی', 'X', '6'], ['6108', 'استهلاک', 'X', '6'], ['6109', 'سایر هزینه‌ها', 'X', '6'], ['6110', 'کسری و اضافه‌ی صندوق', 'X', '6']];
const EXP2ACC = { salary: '6101', rent: '6103', supply: '5104', lab: '5103', implant: '5102', ads: '6105', bills: '6104', equip: '6106', other: '6109' };
const FIN_SVC = [['GBR 1', 's', 0], ['GBR 2', 's', 0], ['GBR مجدد', 's', 0], ['هزینه جراحی ایتالیایی', 's', 0], ['پوینتیک', 's', 0], ['نسج سخت 1', 's', 0], ['نسج نرم 1', 's', 0],
  ['سینوس باز 1', 's', 0], ['سینوس بسته', 's', 0], ['ریج اسپلیت', 's', 0], ['آلوئولوپلاستی', 's', 0], ['آنکاوری', 's', 0], ['FGG', 's', 0], ['APF', 's', 0],
  ['قالبگیری پایه', 'p', 0], ['تحویل پایه', 'p', 0], ['قالبگیری پوینتیک', 'p', 0], ['تحویل پوینتیک', 'p', 0], ['قالبگیری مجدد پایه', 'p', 0, 'clinic'], ['قالبگیری مجدد پوینتیک', 'p', 0, 'clinic'],
  ['تحویل مجدد پایه', 'p', 0, 'clinic'], ['تحویل مجدد پوینتیک', 'p', 0, 'clinic'], ['قالبگیری سایر کلینیک ها', 'p', 0], ['مابه التفاوت هزینه قالبگیری پایه', 'p', 0], ['دندان نهفته', 's', 0], ['دندان عقل', 's', 0],
  ['قالبگیری پایه ESSIX- PMMA', 'p', 0], ['امتحان رزین', 'p', 0], ['EXT IMPLANT', 's', 0], ['هزینه هلینگ', 's', 0], ['چسب مجدد', 'p', 0], ['معاینه', 'o', 0], ['کاشت مجدد', 's', 0],
  ['سدیشن 1', 's', 0], ['سدیشن 2', 's', 0], ['اصلاحیه', 'p', 0], ['بیس و وکس', 'p', 0], ['کشیدن بخیه', 's', 0], ['خرید ژل', 'o', 0], ['متفرقه', 'o', 0], ['نسج سخت 2', 's', 0],
  ['نسج نرم 2', 's', 0], ['سینوس باز 2', 's', 0], ['بستن هیلینگ', 's', 0], ['هزینه جراحی کره ای', 's', 0], ['هزینه جراحی زایگوما', 's', 0], ['هزینه جراحی رووت', 's', 0], ['هزینه جراحی سویسی', 's', 0],
  ['هزینه روکش', 'p', 0], ['مابه التفاوت پوینتیک', 'p', 0]];
const FIN_PAYEE = [['کلینیک', 'clinic']];
// doctor share per service, from the clinic's Excel (service index → amount for the payees in FIN_PAYEE order)
const FIN_FEE_STD = {};
const FIN_FEE_PROS = {};
const FIN_SET0 = { vatRate: 10, vatCats: ['parts'], insEmp: 7, insEr: 23, taxFree: 0, taxRate: 10, stdHours: 176, otRate: 1.4, labUnit: 0, lockDay: '', posAcc: '1104', bankAcc: '', cashAcc: '1101' };
const nAmt = v => Math.max(-1e14, Math.min(1e14, Math.round(Number(String(v ?? '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d.-]/g, '')) || 0)));
const pAmt = v => Math.max(0, nAmt(v));
const normN = s => String(s || '').replace(/دکتر|^د\.|د\./g, '').replace(/[\s‌.]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک');
let FIN_INIT = false;
async function finInit(db) {
  const r = await finInitCore(db);
  /* m43d: temporary prosthesis services «روکش موقت Essix» / «روکش موقت دنچر» (once per process; tried again after an error) */
  if (!M43D_READY) { M43D_READY = true; try { const s = await settings(db), P = (s && s.prices) || {}, tmp = await db.prepare(`SELECT ord FROM fin_svc WHERE name=?`).bind(M1_ARC_NM.tmp).first(), ord = (tmp && Number(tmp.ord)) || 900;
    await db.batch([['svm43es', M43D_ES, 'tmp_es'], ['svm43dn', M43D_DN, 'tmp_dn']].map(([id, n, k]) => db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) SELECT ?,?,?,?,?,?,1 WHERE NOT EXISTS (SELECT 1 FROM fin_svc WHERE name=?)').bind(id, n, 'p', m14N((P[k] || {}).price) || 0, 'doctor', ord, n))); } catch (e) { M43D_READY = false; console.error('m43d init', e && e.message); } }
  return r;
}
/* finInit's own tables and seed (called only by finInit) */
async function finInitCore(db) {
  if (FIN_INIT) return; FIN_INIT = true;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_acc (code TEXT PRIMARY KEY, name TEXT, type TEXT, parent TEXT, sys INTEGER DEFAULT 0, active INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_doc (id TEXT PRIMARY KEY, no INTEGER, day TEXT, desc TEXT, src TEXT, ref TEXT, sig TEXT, by TEXT, at TEXT, st TEXT, vby TEXT, vat TEXT, vnote TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS fin_doc_ref ON fin_doc(src, ref)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_doc_no ON fin_doc(no)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_doc_day ON fin_doc(day)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_line (id TEXT PRIMARY KEY, doc TEXT, day TEXT, acc TEXT, party TEXT, pname TEXT, dr INTEGER, cr INTEGER, note TEXT, live INTEGER DEFAULT 1, rec INTEGER DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS fin_line_acc ON fin_line(acc, day)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_line_day ON fin_line(day)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_line_doc ON fin_line(doc)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_line_party ON fin_line(party)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_svc (id TEXT PRIMARY KEY, name TEXT, cat TEXT, price INTEGER, rule TEXT, ord INTEGER, active INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_payee (id TEXT PRIMARY KEY, name TEXT, kind TEXT, ord INTEGER, active INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_fee (svc TEXT, payee TEXT, amount INTEGER, PRIMARY KEY (svc, payee))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_inv (id TEXT PRIMARY KEY, no INTEGER, day TEXT, plan TEXT, party TEXT, pname TEXT, nid TEXT, phone TEXT, pfile TEXT, lines TEXT, total INTEGER, discC INTEGER, discD INTEGER, parts INTEGER, net INTEGER, fees INTEGER, note TEXT, by TEXT, at TEXT, st TEXT, doc TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS fin_inv_day ON fin_inv(day)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_inv_party ON fin_inv(party)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_bank (id TEXT PRIMARY KEY, name TEXT, kind TEXT, accno TEXT, acc TEXT, active INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_chqo (id TEXT PRIMARY KEY, no TEXT, bank TEXT, payee TEXT, party TEXT, acc TEXT, amount INTEGER, day TEXT, due TEXT, st TEXT, note TEXT, by TEXT, at TEXT, doc TEXT, pdoc TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_emp (id TEXT PRIMARY KEY, name TEXT, uid TEXT, base INTEGER, hourly INTEGER, allow INTEGER, insured INTEGER DEFAULT 1, active INTEGER DEFAULT 1, note TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_payroll (id TEXT PRIMARY KEY, month TEXT, emp TEXT, data TEXT, gross INTEGER, net INTEGER, st TEXT, doc TEXT, at TEXT, by TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_budget (month TEXT, acc TEXT, amount INTEGER, PRIMARY KEY (month, acc))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_cost (k TEXT PRIMARY KEY, cost INTEGER)`)]);
  await xlSeed(db);
  if (!(await db.prepare('SELECT code FROM fin_acc LIMIT 1').first())) {
    const ops = FIN_ACC.map(([c, n, t, p]) => db.prepare('INSERT OR IGNORE INTO fin_acc (code,name,type,parent,sys,active) VALUES (?,?,?,?,1,1)').bind(c, n, t, p));
    const bid = 'bank-main'; ops.push(db.prepare('INSERT OR IGNORE INTO fin_acc (code,name,type,parent,sys,active) VALUES (?,?,?,?,0,1)').bind('110301', 'بانک اصلی', 'A', '1103'), db.prepare('INSERT OR IGNORE INTO fin_bank (id,name,kind,accno,acc,active) VALUES (?,?,?,?,?,1)').bind(bid, 'بانک اصلی', 'bank', '', '110301'));
    ops.push(db.prepare('INSERT OR IGNORE INTO fin_bank (id,name,kind,accno,acc,active) VALUES (?,?,?,?,?,1)').bind('cash-main', 'صندوق کلینیک', 'cash', '', '1101'), db.prepare('INSERT OR IGNORE INTO fin_bank (id,name,kind,accno,acc,active) VALUES (?,?,?,?,?,1)').bind('pos-main', 'کارتخوان‌ها', 'pos', '', '1104'));
    const pid = {}; FIN_PAYEE.forEach(([n, k], i) => { pid[n] = 'py' + i; ops.push(db.prepare('INSERT OR IGNORE INTO fin_payee (id,name,kind,ord,active) VALUES (?,?,?,?,1)').bind('py' + i, n, k, i)); });
    FIN_SVC.forEach(([n, c, p, rule], i) => ops.push(db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,1)').bind('sv' + i, n, c, p, rule || 'doctor', i)));
    for (const [n, k] of FIN_PAYEE) { if (k !== 'doctor') continue; for (const i in FIN_FEE_STD) ops.push(db.prepare('INSERT OR IGNORE INTO fin_fee (svc,payee,amount) VALUES (?,?,?)').bind('sv' + i, pid[n], FIN_FEE_STD[i]));
      (FIN_FEE_PROS[n] || []).forEach((v, j) => { if (v) ops.push(db.prepare('INSERT OR REPLACE INTO fin_fee (svc,payee,amount) VALUES (?,?,?)').bind('sv' + (14 + j), pid[n], v)); }); }
    /* dm1: no named fees */
    for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
  }
}
async function finSet(db) { return Object.assign({}, FIN_SET0, parse(await kvGet(db, 'finSet'), {}) || {}); }
async function finAccMap(db) { const { results } = await db.prepare('SELECT * FROM fin_acc').all(); const m = {}; results.forEach(a => m[a.code] = a); return m; }
/* a voucher: returns statements (to batch) and the id; refuses unbalanced/empty or locked-period vouchers */
function finPostOps(db, d, set, accs) {
  const lines = (d.lines || []).map(l => ({ acc: String(l.acc || ''), party: tcut(l.party, 80), pname: tcut(l.pname, 120), dr: pAmt(l.dr), cr: pAmt(l.cr), note: tcut(l.note, 200) })).filter(l => l.dr || l.cr);
  const dr = lines.reduce((s, l) => s + l.dr, 0), cr = lines.reduce((s, l) => s + l.cr, 0);
  if (!lines.length || dr !== cr) return { error: 'سند تراز نیست (جمع بدهکار و بستانکار برابر نیست).' };
  if (!isDay(d.day)) return { error: 'تاریخ سند نامعتبر است.' };
  if (!d.sync && set.lockDay && d.day <= set.lockDay) return { error: 'این دوره بسته شده است؛ تاریخ سند باید بعد از ' + set.lockDay + ' باشد.' };
  if (accs) { const bad = lines.find(l => !accs[l.acc] || accs[l.acc].code.length < 4 || !accs[l.acc].active); if (bad) return { error: 'حساب «' + bad.acc + '» معین یا فعال نیست.' }; }
  const id = d.id || uuid(), now = nowIso();
  const ops = [db.prepare(`INSERT INTO fin_doc (id,no,day,desc,src,ref,sig,by,at,st) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM fin_doc),?,?,?,?,?,?,?,'ok')`).bind(id, d.day, tcut(d.desc, 300), d.src || 'man', tcut(d.ref, 80), tcut(d.sig, 200), tcut(d.by, 60), now)];
  lines.forEach(l => ops.push(db.prepare('INSERT INTO fin_line (id,doc,day,acc,party,pname,dr,cr,note,live,rec) VALUES (?,?,?,?,?,?,?,?,?,1,0)').bind(uuid(), id, d.day, l.acc, l.party, l.pname, l.dr, l.cr, l.note)));
  return { id, ops, sum: dr };
}
const finVoidOps = (db, id, by, note) => [db.prepare(`UPDATE fin_doc SET st='void', vby=?, vat=?, vnote=? WHERE id=? AND st='ok'`).bind(tcut(by, 60), nowIso(), tcut(note, 200), id), db.prepare('UPDATE fin_line SET live=0 WHERE doc=?').bind(id)];
const partyOfPlan = plan => String(plan || '').startsWith('x:') ? String(plan) : 'p:' + plan;
/* operational records → vouchers (payments, cheques received, expenses, cash close), idempotent by signature */
let FIN_SYNC_AT = 0, FIN_FP = '';
async function finSync(db, force) {
  /* M3: the collected cheque goes into the bank account of its payee (payee → bank account map and the lock day are read first) */
  if (!force && Date.now() - FIN_SYNC_AT < 5000) return;
  await fx7Init(db);
  try { const m = {}; (await db.prepare(`SELECT name, acc FROM fin_bank WHERE kind='bank' AND active=1`).all()).results.forEach(b => { if (!m[b.name]) m[b.name] = b.acc; }); FX7_PACC = m; FX7_LOCK = (await finSet(db)).lockDay || ''; } catch (e) { }
  if (!force && Date.now() - FIN_SYNC_AT < 5000) return; FIN_SYNC_AT = Date.now();
  const [f1, f2, f3, f4] = await db.batch([db.prepare(`SELECT COUNT(*) n, MAX(upd) u, SUM(amount) s, SUM(CASE st WHEN 'ok' THEN 1 WHEN 'bounce' THEN 2 ELSE 0 END) k FROM pays`), db.prepare('SELECT COUNT(*) n, MAX(at) u, SUM(del) d, SUM(amount) s FROM exp'), db.prepare('SELECT COUNT(*) n, MAX(at) u, SUM(diff) d FROM cash'), db.prepare(`SELECT COUNT(*) n, MAX(upd) u, SUM(amount) s FROM refunds WHERE st='paid'`)]);
  const f5 = await db.prepare(`SELECT COUNT(*) n, MAX(updatedAt) u, SUM(total) t FROM plans WHERE id >= 'arc-' AND id < 'arc.'`).first(); /* perf2: paper files */
  const fp = JSON.stringify([f1.results[0], f2.results[0], f3.results[0], f4.results[0], f5, await dm6Fp(db)]); /* dm6 */
  if (!force && fp === FIN_FP) return;
  const set = await finSet(db), cashA = set.cashAcc || '1101', posA = set.posAcc || '1104', bankA = set.bankAcc || (await db.prepare(`SELECT acc FROM fin_bank WHERE kind='bank' AND active=1 ORDER BY rowid LIMIT 1`).first() || {}).acc || '1103';
  const [py, ex, cs, dc] = await db.batch([db.prepare('SELECT id, plan, name, kind, amount, st, due, at, no, bank, pos, upd, payee FROM pays'), db.prepare('SELECT * FROM exp'), db.prepare('SELECT * FROM cash'),
    db.prepare(`SELECT id, src, ref, sig FROM fin_doc WHERE st='ok' AND src IN ('pay','exp','cash','rfd','arcc','pchq','dm6p') AND by='خودکار'`)]);
  const rfd = await db.prepare(`SELECT * FROM refunds WHERE st='paid'`).all();
  const posM = {}; (await db.prepare(`SELECT id, acc FROM fin_bank WHERE kind='pos'`).all()).results.forEach(b => posM[b.id] = b.acc);
  const have = {}; dc.results.forEach(d => { (have[d.src + '|' + d.ref] = have[d.src + '|' + d.ref] || []).push(d); });
  const want = []; // [src, ref, sig, voucher|null]
  for (const p of py.results) {
    const a = Number(p.amount) || 0, party = partyOfPlan(p.plan), day = tehranDay(p.at) || tehranDay(), sig = [p.kind, a, p.st, p.due].join('|') + (p.kind === 'card' && p.pos ? '|' + p.pos : '') + (p.kind === 'arc' ? '|' + day : '') /* arc6 */;
    let v = null;
    if (a > 0 && p.st !== 'del') {
      if (p.kind === 'chq') v = { day, desc: 'دریافت چک ' + (p.no || '') + ' ' + (p.bank || '') + ' سررسید ' + ux2J(p.due) + ' — ' + (p.name || ''), lines: [{ acc: '1105', dr: a, party, pname: p.name }, { acc: '1106', cr: a, party, pname: p.name }] };
      else if (p.kind === 'chq' && p.st === 'ok') v = { day: isDay(p.due) ? p.due : day, desc: 'وصول چک ' + (p.no || '') + ' — ' + (p.name || ''), lines: [{ acc: bankA, dr: a }, { acc: '1106', cr: a, party, pname: p.name }] };
      else if (p.kind === 'arc' && p.st === 'ok') v = { day, desc: 'پرداخت قبلی (پرونده‌ی کاغذی) — ' + (p.name || ''), lines: [{ acc: '3103', dr: a }, { acc: '1106', cr: a, party, pname: p.name }] }; /* fx2 */
      else if (p.kind !== 'chq' && p.st === 'ok') v = { day, desc: (p.kind === 'card' ? 'دریافت کارتخوان' : 'دریافت نقدی') + ' — ' + (p.name || ''), lines: [{ acc: p.kind === 'card' ? (posM[p.pos] || posA) : cashA, dr: a }, { acc: '1106', cr: a, party, pname: p.name }] };
    }
    if (p.kind === 'chq' && a > 0 && p.st !== 'del') { const sd = tehranDay(p.upd) || day, pty = partyOfPlan(p.plan); want.push(['pchq', p.id, p.st + '|' + sd + (p.st === 'ok' ? fx7PchqSig(p, sd) : '') /* fix7d M3 */, p.st === 'ok' ? { day: sd, desc: 'وصول چک ' + (p.no || '') + ' — ' + (p.name || ''), lines: [{ acc: fx7PchqAcc(p, sd) || bankA, dr: a }, { acc: '1105', cr: a }] } : p.st === 'bounce' ? { day: sd, desc: 'برگشت چک ' + (p.no || '') + ' — ' + (p.name || ''), lines: [{ acc: '1106', dr: a, party: pty, pname: p.name }, { acc: '1105', cr: a }] } : null]); } /* fx4: cashing or bouncing a cheque is a new voucher; the receipt stays */
    want.push(['pay', p.id, p.kind === 'chq' ? ['chq', a, p.due, p.no || '', p.bank || ''].join('|') + (p.st === 'del' ? '|del' : '') : sig, v]); /* fix6b: a deleted cheque takes its receipt voucher with it */
  }
  { const ap = await db.prepare("SELECT id, name, total, data FROM plans WHERE id LIKE 'arc-%'").all(); /* fx2: earlier debt of a forgotten (paper) file */
    for (const o of ap.results) { const d = parse(o.data, {}) || {}, a2 = d.arc || {}, t = a2.vt != null ? (Number(a2.vt) || 0) : (Number(o.total) || 0), day = a2.day || ((a2.visits || [])[0] || {}).day || tehranDay(); if (a2.v6) { arc6Want(want, o, d); continue; } /* arc6 */
      want.push(['arcc', o.id, t + '|' + day, t > 0 ? { day, desc: 'بدهی قبلی بیمار (پرونده‌ی کاغذی) — ' + (o.name || ''), lines: [{ acc: '1106', dr: t, party: partyOfPlan(o.id), pname: o.name }, { acc: '3103', cr: t }] } : null]); } }
  for (const e of ex.results) { const sig = [e.amount, e.cat, e.pay, e.day, e.del, e.acc || ''].join('|');
    const v = e.del ? null : { day: e.day, desc: 'هزینه: ' + (e.note || e.cat), lines: [{ acc: e.acc || EXP2ACC[e.cat] || '6109', dr: e.amount, note: e.note }, { acc: e.pay === 'petty' ? '1102' /* dm6 */ : e.pay === 'cash' ? cashA : e.pay === 'card' ? posA : bankA, cr: e.amount }] }; want.push(['exp', e.id, sig, v]); }
  for (const x of rfd.results) { const a = Number(x.amount) || 0, party = partyOfPlan(x.plan), day = tehranDay(x.paidAt) || tehranDay(), sig = [a, x.method, day].join('|');
    want.push(['rfd', x.id, sig, a > 0 ? { day, desc: 'استرداد به بیمار — ' + (x.name || '') + (x.note ? ' (' + x.note + ')' : ''), lines: [{ acc: '1106', dr: a, party, pname: x.name }, { acc: x.method === 'card' ? posA : x.method === 'bank' ? bankA : cashA, cr: a }] } : null]); }
  for (const c of cs.results) { const d = Number(c.diff) || 0, sig = String(d);
    const v = !d ? null : { day: c.day, desc: 'بستن صندوق — ' + (d < 0 ? 'کسری' : 'اضافه'), lines: d < 0 ? [{ acc: '6110', dr: -d }, { acc: cashA, cr: -d }] : [{ acc: cashA, dr: d }, { acc: '4104', cr: d }] }; want.push(['cash', c.day, sig, v]); }
  { await dm6Init(db); for (const x of (await db.prepare('SELECT * FROM dm6_petty').all()).results) { const a = Number(x.amount) || 0, o = x.src === 'bank' ? bankA : cashA; /* dm6: the petty float */
      want.push(['dm6p', x.id, [x.kind, a, x.src, x.day, x.del].join('|'), x.del || !a ? null : { day: x.day, desc: (x.kind === 'give' ? 'شارژ تنخواه' : 'برگشت تنخواه') + (x.holder ? ' — ' + x.holder : ''), lines: x.kind === 'give' ? [{ acc: '1102', dr: a }, { acc: o, cr: a }] : [{ acc: o, dr: a }, { acc: '1102', cr: a }] }]); } }
  const ops = [];
  for (const [src, ref, sig, v] of want) {
    const h = have[src + '|' + ref] || []; delete have[src + '|' + ref];
    if (h.length === 1 && h[0].sig === sig) continue;
    if (!h.length && !v) continue;
    h.forEach(d => ops.push(...finVoidOps(db, d.id, 'سیستم', 'تغییر در پرونده')));
    if (v) { const r = finPostOps(db, Object.assign(v, { src, ref, sig, by: 'خودکار', sync: 1 }), set); if (r.ops) ops.push(...r.ops); }
  }
  Object.values(have).flat().forEach(d => ops.push(...finVoidOps(db, d.id, 'سیستم', 'رکورد اصلی حذف شد')));
  for (let i = 0; i < ops.length; i += 200) await db.batch(ops.slice(i, i + 200));
  FIN_FP = fp;
}
/* ---- catalog: services, payees, fees, banks, employees, costs, settings ---- */
async function finCatalog(db) {
  const [sv, pe, fe, bk, em, ac, co, it] = await db.batch([db.prepare('SELECT * FROM fin_svc ORDER BY ord, name'), db.prepare('SELECT * FROM fin_payee ORDER BY ord, name'), db.prepare('SELECT * FROM fin_fee'),
    db.prepare('SELECT * FROM fin_bank ORDER BY kind, name'), db.prepare('SELECT * FROM fin_emp ORDER BY name'), db.prepare('SELECT * FROM fin_acc ORDER BY code'), db.prepare('SELECT * FROM fin_cost'),
    db.prepare(`SELECT DISTINCT kind, b FROM inv_items WHERE kind IN ('fix','heal','cover','abut','other') ORDER BY kind, b`)]);
  const users = await db.prepare(`SELECT id, name, role FROM users WHERE active=1 ORDER BY name`).all();
  return { ok: true, svc: sv.results, payees: pe.results, fees: fe.results, banks: bk.results, emps: em.results, accs: ac.results, costs: co.results, invKinds: it.results, users: users.results, set: await finSet(db) };
}
async function finCatSave(db, req) {
  const t = String(req.t || ''), x = req.x || {}, ops = [];
  if (t === 'svc') { const id = (await sec6Id(db, 'fin_svc', x.id)) || 'sv' + hex(5); if (!tcut(x.name, 120)) return { ok: false, error: 'نام خدمت را بنویسید.' };
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,?)').bind(id, tcut(x.name, 120), ['s', 'p', 'o'].includes(x.cat) ? x.cat : 'o', pAmt(x.price), x.rule === 'clinic' ? 'clinic' : 'doctor', Number(x.ord) || 0, x.active === false ? 0 : 1)); }
  else if (t === 'payee') { const id = (await sec6Id(db, 'fin_payee', x.id)) || 'py' + hex(5); if (!tcut(x.name, 80)) return { ok: false, error: 'نام را بنویسید.' };
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_payee (id,name,kind,ord,active) VALUES (?,?,?,?,?)').bind(id, tcut(x.name, 80), ['doctor', 'staff', 'clinic'].includes(x.kind) ? x.kind : 'doctor', Number(x.ord) || 0, x.active === false ? 0 : 1)); }
  else if (t === 'fees') { (Array.isArray(x.rows) ? x.rows : []).slice(0, 3000).forEach(r => { const a = pAmt(r.amount); ops.push(a ? db.prepare('INSERT OR REPLACE INTO fin_fee (svc,payee,amount) VALUES (?,?,?)').bind(tcut(r.svc, 40), tcut(r.payee, 40), a) : db.prepare('DELETE FROM fin_fee WHERE svc=? AND payee=?').bind(tcut(r.svc, 40), tcut(r.payee, 40))); }); }
  else if (t === 'bank') { let id = tcut(x.id, 40), acc = '';
    if (!tcut(x.name, 80)) return { ok: false, error: 'نام حساب را بنویسید.' };
    const kind = ['bank', 'pos', 'cash', 'petty'].includes(x.kind) ? x.kind : 'bank';
    if (id) { const o = await db.prepare('SELECT * FROM fin_bank WHERE id=?').bind(id).first(); if (!o) return { ok: false, error: 'پیدا نشد.' }; acc = o.acc; }
    else { id = 'bk' + hex(5); const par = kind === 'pos' ? '1104' : kind === 'petty' ? '1102' : kind === 'cash' ? '1101' : '1103';
      const last = await db.prepare(`SELECT MAX(code) m FROM fin_acc WHERE parent=?`).bind(par).first(); acc = last && last.m ? String(Number(last.m) + 1) : par + '01';
      ops.push(db.prepare('INSERT INTO fin_acc (code,name,type,parent,sys,active) VALUES (?,?,?,?,0,1)').bind(acc, tcut(x.name, 80), 'A', par)); }
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_bank (id,name,kind,accno,acc,active) VALUES (?,?,?,?,?,?)').bind(id, tcut(x.name, 80), kind, tcut(x.accno, 60), acc, x.active === false ? 0 : 1), db.prepare('UPDATE fin_acc SET name=? WHERE code=? AND sys=0').bind(tcut(x.name, 80), acc)); }
  else if (t === 'emp') { const id = (await sec6Id(db, 'fin_emp', x.id)) || 'em' + hex(5); if (!tcut(x.name, 80)) return { ok: false, error: 'نام را بنویسید.' };
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_emp (id,name,uid,base,hourly,allow,insured,active,note) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, tcut(x.name, 80), tcut(x.uid, 60), pAmt(x.base), pAmt(x.hourly), pAmt(x.allow), x.insured === false ? 0 : 1, x.active === false ? 0 : 1, tcut(x.note, 200))); }
  else if (t === 'acc') { const code = String(x.code || '').replace(/[^\d]/g, ''), par = String(x.parent || ''); if (code.length < 4 || code.length > 8) return { ok: false, error: 'کد حساب ۴ تا ۸ رقم باشد.' };
    const p = await db.prepare('SELECT * FROM fin_acc WHERE code=?').bind(par).first(); if (!p) return { ok: false, error: 'حساب کل (والد) را انتخاب کنید.' };
    if (!code.startsWith(par.slice(0, 1))) return { ok: false, error: 'کد حساب باید با کد گروه والد شروع شود.' };
    const old = await db.prepare('SELECT * FROM fin_acc WHERE code=?').bind(code).first();
    if (old && old.sys && x.active === false) return { ok: false, error: 'حساب‌های اصلی سیستم غیرفعال نمی‌شوند.' };
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_acc (code,name,type,parent,sys,active) VALUES (?,?,?,?,?,?)').bind(code, tcut(x.name, 100) || (old && old.name) || code, p.type, par, old ? old.sys : 0, x.active === false ? 0 : 1)); }
  else if (t === 'cost') { (Array.isArray(x.rows) ? x.rows : []).slice(0, 500).forEach(r => ops.push(db.prepare('INSERT OR REPLACE INTO fin_cost (k,cost) VALUES (?,?)').bind(tcut(r.k, 80), pAmt(r.cost)))); }
  else if (t === 'set') { const s = await finSet(db), n = Object.assign({}, s);
    ['vatRate', 'insEmp', 'insEr', 'taxRate', 'otRate'].forEach(k => { if (x[k] !== undefined) n[k] = Math.max(0, Math.min(100, Number(String(x[k]).replace(/[^\d.]/g, '')) || 0)); });
    ['taxFree', 'stdHours', 'labUnit'].forEach(k => { if (x[k] !== undefined) n[k] = pAmt(x[k]); });
    ['posAcc', 'bankAcc', 'cashAcc'].forEach(k => { if (x[k] !== undefined) n[k] = String(x[k]).replace(/[^\d]/g, ''); });
    if (x.vatCats !== undefined) n.vatCats = (Array.isArray(x.vatCats) ? x.vatCats : []).filter(c => ['parts', 's', 'p', 'o'].includes(c));
    if (x.lockDay !== undefined) { if (x.lockDay && !isDay(x.lockDay)) return { ok: false, error: 'تاریخ بستن دوره نامعتبر است.' }; n.lockDay = x.lockDay || ''; }
    ops.push(kvSet(db, 'finSet', JSON.stringify(n))); }
  else return { ok: false, error: 'نوع نامعتبر' };
  for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
  const r = { ok: true };
  /* m43c: a changed service or payee writes the share rules into fin_fee again */
  try { if (r && r.ok !== false && req && (req.t === 'svc' || req.t === 'payee')) await m43Mat(db); } catch (e) { console.error('m43 cat', e && e.message); } return r;
}
/* ---- invoices (visit bills) ---- */
async function finSuggest0(db, req) {
  await m43Init(db); /* m43c: implants of a live surgery session are invoiced on their own brand row (before: Iranian and Root went to the Korean row) */
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const day = isDay(req.day) ? req.day : tehranDay(), s = await settings(db), d = parse(o.data, {}), h = d.h || {}, sg = parse(o.surg, {}) || {}, pr = parse(o.pros, null);
  const [sv, pe] = await db.batch([db.prepare('SELECT * FROM fin_svc WHERE active=1'), db.prepare('SELECT * FROM fin_payee WHERE active=1')]);
  const byName = n => sv.results.find(x => normN(x.name) === normN(n)), payee = n => { const k = normN(n); return k ? pe.results.find(p => normN(p.name) === k || (k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name))))) : null; };
  const out = [], add = (svc, qty, who, why) => { const x = byName(svc); if (!x || !qty) return; const e = out.find(l => l.svc === x.id && l.payee === (who ? who.id : '')); if (e) e.qty += qty; else out.push({ svc: x.id, name: x.name, qty, payee: who ? who.id : '', why }); };
  const surgeon0 = payee(s.surgeon) || payee(h.doc), doc = payee(h.doc) || surgeon0; let surgeon = surgeon0;
  for (const ses of (sg.sessions || [])) {
    if (tehranDay(ses.at) !== day) continue;
    surgeon = payee(ses.by) || surgeon0;
    const BR = { it: 'هزینه جراحی ایتالیایی', ko: 'هزینه جراحی کره ای', sw: 'هزینه جراحی سویسی', rt: 'هزینه جراحی رووت', ir: 'هزینه جراحی ایرانی' }; /* m43c: every brand group on its own row */
    Object.entries(ses.imp || {}).forEach(([k, m]) => { const x = byName(BR[(m && (m.g || m.br)) || ''] || BR[sg.brand || ''] || 'هزینه جراحی کره ای') || byName('هزینه جراحی کره ای'); if (!x) return; const rs = m && XL_RS[m.rs] ? m.rs : 'new';
      out.push({ svc: x.id, name: x.name, qty: 1, payee: surgeon ? surgeon.id : '', fee0: rs === 'new' ? 0 : 1, why: XL_RS[rs] + ' | ' + [m && m.b, m && m.sys].filter(Boolean).join(' ') + ' | ' + xlSize(m) + ' | دندان ' + k }); });
    const S = ses.s || {}, cnt = k => { /* ord1 */ const x = S[k]; if (!x) return 0; const n = Array.isArray(x.sel) ? x.sel.length : Object.values(x.sel || {}).filter(Boolean).length, jc = x.jc || {}; return n + (parseInt(toEnD(jc.U), 10) || 0) + (parseInt(toEnD(jc.L), 10) || 0) + (parseInt(toEnD(x.cnt), 10) || 0); };
    if (cnt('gbr')) add('GBR 1', cnt('gbr'), surgeon, 'GBR');
    const sin = S.sin && Array.isArray(S.sin.isel) ? S.sin.isel : []; if (sin.some(k => /^o/.test(k))) add('سینوس باز 1', 1, surgeon, 'سینوس'); if (sin.some(k => /^c/.test(k))) add('سینوس بسته', 1, surgeon, 'سینوس');
    if (cnt('alv')) add('آلوئولوپلاستی', 1, surgeon, 'آلوئولوپلاستی'); if (cnt('fgg')) add('FGG', 1, surgeon, 'FGG'); if (cnt('surg') || (S.surg && (S.surg.isel || []).length)) add('دندان نهفته', 1, surgeon, 'جراحی نهفته');
    if (ses.unc) add('آنکاوری', 1, surgeon, 'آنکاوری'); if (ses.sa) add('سدیشن 1', 1, payee(ses.sa), 'سدیشن'); if (ses.sa2) add('سدیشن 2', 1, payee(ses.sa2), 'سدیشن');
  }
  if (pr && Array.isArray(pr.log)) { const map = pr.map || {}, na = Object.values(map).filter(v => v === 'a').length || 1, np = Object.values(map).filter(v => v === 'p').length;
    pr.log.filter(l => tehranDay(l.at) === day).forEach(l => { const who = payee(l.by) || doc, re = l.rep ? 'مجدد ' : '';
      if (l.k === 'impr') { add('قالبگیری ' + re + 'پایه', na, who, 'قالب‌گیری'); if (np) add('قالبگیری ' + re + 'پوینتیک', np, who, 'قالب‌گیری'); }
      if (l.k === 'deliv') { add('تحویل ' + re + 'پایه', na, who, 'تحویل پروتز'); if (np) add('تحویل ' + re + 'پوینتیک', np, who, 'تحویل پروتز'); }
      if (l.k === 'tryin') add('امتحان رزین', 1, who, 'امتحان پروتز'); if (l.k === 'rabt') add('امتحان رزین اباتمنت', 1, who, 'امتحان پروتز'); });
    out.forEach(l => { if (!/مجدد/.test(l.name) || l.init) return; const f0 = pr.log.find(z => z.k === (/قالبگیری/.test(l.name) ? 'impr' : 'deliv') && !z.rep), w = (f0 && payee(f0.by)) || doc; if (w) l.init = w.id; }); }
  const bal = await db.prepare('SELECT COALESCE(SUM(dr-cr),0) b FROM fin_line WHERE live=1 AND acc=? AND party=?').bind('1106', partyOfPlan(o.id)).first();
  const r = { ok: true, lines: out, patient: { plan: o.id, name: o.name || '', nid: o.nid || h.nid || '', phone: h.phone || '', doc: h.doc || '' }, balance: bal.b };
  if (!r || r.ok === false || !Array.isArray(r.lines)) return r;
  /* m11: pontics on the surgery day are the surgeon's (never split to assistants) and get a «پوینتیک» line on the visit bill (reads the plan and settings again) */
  try {
    const o = await getRow(db, req.id); if (!o) return r; const day = isDay(req.day) ? req.day : tehranDay(), sg = parse(o.surg, {}) || {}, d = parse(o.data, {}) || {}, h = d.h || {}, s = await settings(db);
    let n = 0, by = '';
    for (const ses of (sg.sessions || [])) { if (tehranDay(ses.at) !== day) continue; const x = (ses.s || {}).pon; if (!x) continue; const k = Array.isArray(x.sel) ? x.sel.length : Object.values(x.sel || {}).filter(Boolean).length; if (k) { n += k; by = by || ses.by || ''; } }
    if (!n) return r;
    const [sv, pe] = await db.batch([db.prepare("SELECT * FROM fin_svc WHERE active=1"), db.prepare('SELECT * FROM fin_payee WHERE active=1')]);
    const svc = sv.results.find(x => normN(x.name) === normN('پوینتیک')); if (!svc || r.lines.some(l => l.svc === svc.id)) return r;
    const payee = nm => { const k = normN(nm); return k ? pe.results.find(p => normN(p.name) === k || (k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name))))) : null; };
    const w = payee(by) || payee(s.surgeon) || payee(h.doc);
    r.lines.push({ svc: svc.id, name: svc.name, qty: n, payee: w ? w.id : '', why: 'پوینتیک (جراح)' });
  } catch (e) { }
  return r;
}
async function finInvCalc(db, x) {
  const [sv, pe, fe] = await db.batch([db.prepare('SELECT * FROM fin_svc'), db.prepare('SELECT * FROM fin_payee'), db.prepare('SELECT * FROM fin_fee')]);
  const S = {}, P = {}, F = {}; sv.results.forEach(s => S[s.id] = s); pe.results.forEach(p => P[p.id] = p); fe.results.forEach(f => F[f.svc + '|' + f.payee] = f.amount);
  const lines = []; let err = '';
  for (const l of (Array.isArray(x.lines) ? x.lines : []).slice(0, 80)) {
    const s = S[l.svc], q = Math.max(0, Math.min(999, Number(String(l.qty).replace(/[^\d.]/g, '')) || 0)); if (!s || !q) continue;
    const p = P[l.payee] || null; if (s.rule !== 'clinic' && !p) { err = 'برای «' + s.name + '» پزشک یا همکار را انتخاب کنید.'; break; }
    if (s.rule === 'clinic' && !l.init) { err = 'برای «' + s.name + '» پزشک اولیه را انتخاب کنید.'; break; }
    const price = l.price !== undefined && l.price !== '' ? pAmt(l.price) : s.price, amt = l.amtFix !== undefined && l.amtFix !== '' && l.amtFix !== null ? pAmt(l.amtFix) : Math.round(price * q);
    const fee0 = l.fee0 ? 1 : 0, fx = l.feeFix !== undefined && l.feeFix !== '' && l.feeFix !== null ? pAmt(l.feeFix) : null, clin = !p || p.kind === 'clinic';
    const fee = fee0 || clin ? 0 : fx !== null ? fx : Math.round((F[s.id + '|' + p.id] || 0) * q);
    const ln = { svc: s.id, name: s.name, cat: s.cat, qty: q, price, amt, payee: p ? p.id : '', pname: p ? p.name : 'کلینیک', fee, fee0, why: tcut(l.why, 160), init: tcut(l.init, 40), initName: P[l.init] ? P[l.init].name : '' };
    if (fx !== null && clin) ln.xfee = fx; /* the Excel's «مبلغ کل» of a clinic row: report only, no journal */
    lines.push(ln);
  }
  if (err) return { err };
  const total = lines.reduce((a, l) => a + l.amt, 0), discC = pAmt(x.discC), parts = pAmt(x.parts), feeSum = lines.reduce((a, l) => a + l.fee, 0);
  let discD = pAmt(x.discD); if (discD > feeSum) return { err: 'تخفیف سهم پزشک بیشتر از جمع سهم پزشکان در این صورتحساب است.' };
  if (discC + discD > total) return { err: 'جمع تخفیف‌ها بیشتر از هزینه‌ی خدمات است.' };
  let left = discD; lines.forEach((l, i) => { const share = feeSum ? (i === lines.length - 1 ? left : Math.round(discD * l.fee / feeSum)) : 0; l.feeNet = l.fee - Math.min(share, l.fee); left -= Math.min(share, l.fee); });
  const c = { lines, total, discC, discD, parts, net: total - discC - discD + parts, fees: lines.reduce((a, l) => a + l.feeNet, 0) };
  if (!c || c.err || !Array.isArray(c.lines)) return c;
  /* M5: the doctors' discount is shared only over lines with a doctor share; the remainder goes to the last of those */
  { const L = c.lines.filter(l => (Number(l.fee) || 0) > 0), feeSum = L.reduce((s, l) => s + l.fee, 0), dd = Number(c.discD) || 0;
  c.lines.forEach(l => { l.feeNet = Number(l.fee) || 0; });
  if (dd > 0 && feeSum > 0) { let left = Math.min(dd, feeSum);
    L.forEach((l, i) => { let s = i === L.length - 1 ? left : Math.round(dd * l.fee / feeSum); s = Math.max(0, Math.min(s, l.fee, left)); l.feeNet = l.fee - s; left -= s; });
    for (const l of L.slice().reverse()) { if (left <= 0) break; const s = Math.min(l.feeNet, left); l.feeNet -= s; left -= s; } } }
  c.fees = c.lines.reduce((s, l) => s + l.feeNet, 0); return c;
}
async function finInvSave(db, req, role) {
  /* pk4: the automatic invoice drops the price: put the typed amount (or 0 for «مجدد») back */
  try { const x = req && req.inv; if (req && req.by === 'خودکار' && x && Array.isArray(x.lines)) x.lines.forEach(l => { const m = /#pk4:amt=(\d+)/.exec(String(l && l.why || '')); if (m) { const a = Number(m[1]), q = Math.max(1, Number(l.qty) || 1); l.price = Math.round(a / q); l.amtFix = a; if (!a) l.fee0 = 1; } }); } catch (e) { console.error('pk4 finInvSave', e && e.message); }
  /* pk2: the automatic invoice drops the price; put the typed re-implant tariff back by tooth */
  try { const x = req && req.inv; if (req && req.by === 'خودکار' && x && x.plan && !String(x.plan).startsWith('x:') && Array.isArray(x.lines) && x.lines.some(l => l && /#pk2:/.test(String(l.why || '')))) {
    const o = await getRow(db, x.plan); const sg = o ? (parse(o.surg, {}) || {}) : {}, R = pk2Redo(sg, isDay(x.day) ? x.day : tehranDay());
    x.lines.forEach(l => { const m = /#pk2:([A-Z]{2}\d)/.exec(String(l.why || '')); if (m && R[m[1]] && (l.price === '' || l.price === undefined)) { l.price = R[m[1]].rp; l.qty = 1; l.fee0 = 1; } }); } } catch (e) { console.error('pk2 finInvSave', e && e.message); }
  /* pk1: the surgical guide line gets the consultant's price per jaw; the discount: on the automatic invoice(s) of the plan, what is still left of the consultant's amount — clinic share, doctor share (capped by the doctors' fees), or split in proportion */
  try { const x = req && req.inv; if (req && req.by === 'خودکار' && x && x.plan && !String(x.plan).startsWith('x:')) {
    const o = await getRow(db, x.plan), d = o ? (parse(o.data, {}) || {}) : {}; const g = o ? pk1Gd(d) : null, sg = o ? pk1Sgd(d) : null;
    if (sg && Array.isArray(x.lines)) { const sid = await pk1SgdSvc(db); x.lines.forEach(l => { if (l && l.svc === sid && (l.price === '' || l.price === undefined)) { l.price = sg.a; l.qty = sg.n; } }); }
    if (g) { const c = await finInvCalc(db, Object.assign({}, x, { discC: 0, discD: 0 })); if (!c.err && c.lines && c.lines.length) {
      const others = (await db.prepare(`SELECT id, discC, discD FROM fin_inv WHERE plan=? AND st='ok' AND by='خودکار' AND note LIKE ?`).bind(x.plan, '%' + PK1_TAG + '%').all()).results.filter(v => v.id !== x.id);
      const used = others.reduce((a, v) => a + (Number(v.discC) || 0) + (Number(v.discD) || 0), 0), rem = Math.max(0, g.amt - used), total = c.total, feeSum = c.lines.reduce((a, l) => a + (l.fee || 0), 0);
      let dC = 0, dD = 0;
      if (rem > 0 && total > 0) { if (g.w === 'c') dC = Math.min(total, rem); else if (g.w === 'd') { dD = Math.min(feeSum, rem); dC = Math.min(total - dD, rem - dD); } else { dD = Math.min(feeSum, Math.round(rem * feeSum / total)); dC = Math.min(total - dD, rem - dD); } }
      x.discC = dC; x.discD = dD; const base = String(x.note || '').replace(new RegExp(' · ' + PK1_TAG + '[^·]*'), '').trim();
      x.note = dC + dD > 0 ? (base ? base + ' · ' : '') + PK1_TAG + (g.why ? ' (' + g.why + ')' : '') + ': ' + (dC + dD) : base; } } } } catch (e) { console.error('pk1 finInvSave', e && e.message); }
  /* M5 (fix7d M7): amounts digits only, a closed day refuses payments (not for the accountant), a card needs a card reader or account, payments mapped; after the save the cross-service cache is reset and the plan's transfers fixed */
  await fx7Init(db); const x = req.inv || {};
  const e = fx7AmtList(x.pays, 'دریافت') || fx7AmtErr(x.discC, 'تخفیف کلینیک') || fx7AmtErr(x.discD, 'تخفیف پزشک') || fx7AmtErr(x.parts, 'فروش قطعات'); if (e) return { ok: false, error: e };
  const P = Array.isArray(x.pays) ? x.pays.filter(p => p && p.amount) : [];
  if (P.length && role !== 'accountant' && await fx7Closed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) };
  for (const p of P) if (p.kind === 'card' && !p.pos && !FIN1_ACC.includes(p.acct)) return { ok: false, error: 'کارتخوان (یا حساب کارت‌به‌کارت) را انتخاب کنید.' };
  const pays = []; for (const p of (Array.isArray(x.pays) ? x.pays : [])) pays.push(await fx7MapPay(db, p));
  const out = await finInvSaveCore(db, Object.assign({}, req, { inv: Object.assign({}, x, { pays }) }), role); FX7_X = null;
  if (out && out.ok && x.plan) { try { await fx7FixXfer(db, String(x.plan)); } catch (z) { } }
  return out;
}
/* finInvSave's own rule (called only by finInvSave) */
async function finInvSaveCore(db, req, role) {
  const x = req.inv || {}, set = await finSet(db), day = isDay(x.day) ? x.day : '';
  if (!day) return { ok: false, error: 'تاریخ صورتحساب را درست بنویسید.' };
  let plan = tcut(x.plan, 60), pname = tcut(x.pname, 120);
  if (plan) { const o = await getRow(db, plan); if (!o) return { ok: false, error: 'بیمار پیدا نشد.' }; pname = o.name || pname; }
  else { if (!pname) return { ok: false, error: 'نام بیمار را بنویسید.' }; plan = 'x:' + normN(pname).slice(0, 40) + ':' + String(x.phone || x.nid || '').replace(/[^\d]/g, '').slice(-10); }
  if (role === 'staff' || role === 'consultant') { /* sec8 X1 */ let z = new Set(); try { const sg = plan.startsWith('x:') ? null : await finSuggest(db, { id: plan, day }); z = new Set(((sg && sg.lines) || []).filter(l => l && l.fee0).map(l => l.svc)); } catch (e) { }
    x.lines = (Array.isArray(x.lines) ? x.lines : []).map(l => Object.assign({}, l, { feeFix: undefined, fee0: l && z.has(l.svc) ? 1 : 0 })); }
  const c = await finInvCalc(db, x); if (c.err) return { ok: false, error: c.err };
  if (!c.lines.length && !c.parts) return { ok: false, error: 'دست‌کم یک خدمت یا فروش قطعه وارد کنید.' };
  const old = x.id ? await db.prepare('SELECT * FROM fin_inv WHERE id=?').bind(String(x.id)).first() : null;
  if (x.id && !old) return { ok: false, error: 'صورتحساب پیدا نشد.' };
  if (old && old.st === 'void') return { ok: false, error: 'این صورتحساب باطل شده است.' };
  if (old && set.lockDay && old.day <= set.lockDay) return { ok: false, error: 'دوره‌ی این صورتحساب بسته شده است.' };
  if (old && (role === 'staff' || role === 'consultant') && old.by !== 'خودکار') return { ok: false, error: 'ویرایش صورتحساب ثبت‌شده فقط با حسابدار است.' };
  const party = partyOfPlan(plan), id = old ? old.id : (tcut(x.sendId, 60) || uuid());
  if (!old && x.sendId && await db.prepare('SELECT id FROM fin_inv WHERE id=?').bind(id).first()) return { ok: true, id, dup: true };
  const inc = {}; c.lines.forEach(l => { const a = l.cat === 's' ? '4101' : l.cat === 'p' ? '4102' : '4105'; inc[a] = (inc[a] || 0) + l.amt; });
  const L = [];
  if (c.net > 0) L.push({ acc: '1106', dr: c.net, party, pname }); else if (c.net < 0) L.push({ acc: '1106', cr: -c.net, party, pname });
  if (c.discC + c.discD) L.push({ acc: '4201', dr: c.discC + c.discD, note: 'تخفیف کلینیک ' + c.discC + ' / پزشک ' + c.discD });
  Object.keys(inc).forEach(a => L.push({ acc: a, cr: inc[a] }));
  if (c.parts) L.push({ acc: '4103', cr: c.parts, note: 'فروش قطعات' });
  const fee = {}; c.lines.forEach(l => { if (l.feeNet > 0) fee[l.payee] = (fee[l.payee] || 0) + l.feeNet; });
  Object.keys(fee).forEach(pid => { const nm = (c.lines.find(l => l.payee === pid) || {}).pname || ''; L.push({ acc: '5101', dr: fee[pid], party: 'd:' + pid, pname: nm }, { acc: '2103', cr: fee[pid], party: 'd:' + pid, pname: nm }); });
  /* xl2 */ const r = L.some(l => pAmt(l.dr) || pAmt(l.cr)) ? finPostOps(db, { day, desc: 'صورتحساب ' + pname + (x.note ? ' — ' + x.note : ''), src: 'inv', ref: id, by: req.by, lines: L }, set) : { ops: [], id: '' };
  if (r.error) return { ok: false, error: r.error };
  const ops = old && old.doc ? finVoidOps(db, old.doc, req.by, 'ویرایش صورتحساب') : [];
  ops.push(...r.ops);
  ops.push(db.prepare(`INSERT OR REPLACE INTO fin_inv (id,no,day,plan,party,pname,nid,phone,pfile,lines,total,discC,discD,parts,net,fees,note,by,at,st,doc) VALUES (?,${old ? '?' : '(SELECT COALESCE(MAX(no),0)+1 FROM fin_inv)'},?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'ok',?)`)
    .bind(...[id].concat(old ? [old.no] : []), day, plan, party, pname, tcut(x.nid, 20), tcut(x.phone, 30), tcut(x.pfile, 30), JSON.stringify(c.lines), c.total, c.discC, c.discD, c.parts, c.net, c.fees, tcut(x.note, 500), tcut(req.by, 60), nowIso(), r.id));
  // money taken at the counter goes through the normal payments (same as the consultant's), so cash/cheques are never counted twice
  { const ps = (Array.isArray(x.pays) ? x.pays : []).map(p => p && p.kind === 'card' && p.pos ? String(p.pos) : '').filter(Boolean); if (ps.length) { await posInit(db); for (const q0 of ps) if (!(await db.prepare("SELECT id FROM fin_bank WHERE id=? AND kind='pos'").bind(q0).first())) return { ok: false, error: 'کارتخوان انتخاب‌شده پیدا نشد.' }; } } /* fx4 */
  const pays = (Array.isArray(x.pays) ? x.pays : []).slice(0, 20);
  pays.forEach((p, i) => { const q = cleanPay(Object.assign({ part: 's' }, p, { by: req.by })); if (!q.part) q.part = 's'; /* fx3 */ if (!q.kind || !q.amount || (q.kind === 'chq' && !q.due)) return;
    ops.push(db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind('iv-' + id.slice(0, 36) + '-' + (old ? 'e' + Date.now().toString(36) + i : i), plan, pname, q.kind, q.part, q.amount, q.due, q.no, q.bank, q.kind === 'chq' ? 'wait' : 'ok', nowIso(), q.by, 'صورتحساب ' + day, nowIso(), q.pos || '')); });
  ops.push(bump(db));
  for (let i = 0; i < ops.length; i += 60) await db.batch(ops.slice(i, i + 60));
  FIN_SYNC_AT = 0; FIN_FP = '';
  return { ok: true, id };
}
async function finInvVoid(db, req) {
  const r = await finInvVoidCore(db, req); FX7_X = null; /* M5: the M4 cache of other services is rebuilt */
  return r;
}
/* finInvVoid's own rule (called only by finInvVoid) */
async function finInvVoidCore(db, req) {
  const o = await db.prepare('SELECT * FROM fin_inv WHERE id=?').bind(String(req.iid || '')).first(); if (!o || o.st === 'void') return { ok: false, error: 'صورتحساب پیدا نشد.' };
  const set = await finSet(db); if (set.lockDay && o.day <= set.lockDay) return { ok: false, error: 'دوره‌ی این صورتحساب بسته شده است.' };
  if (!tcut(req.note, 200)) return { ok: false, error: 'علت ابطال را بنویسید.' };
  await db.batch([...(o.doc ? finVoidOps(db, o.doc, req.by, req.note) : []), db.prepare(`UPDATE fin_inv SET st='void', note=COALESCE(note,'')||' — باطل: '||? WHERE id=?`).bind(tcut(req.note, 200), o.id)]);
  return { ok: true };
}
async function finInvList(db, req, role) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), q = tcut(req.q, 60);
  let sql = 'SELECT * FROM fin_inv WHERE day>=? AND day<=?', a = [from, to];
  if (req.party) { sql = 'SELECT * FROM fin_inv WHERE party=?'; a = [String(req.party)]; }
  if (q && role === 'manager') { sql += ' AND (pname LIKE ? OR pfile LIKE ? OR CAST(no AS TEXT)=?)'; a.push('%' + q + '%', '%' + q + '%', q); }
  else if (q) { sql += ' AND (pname LIKE ? OR nid LIKE ? OR phone LIKE ? OR pfile LIKE ? OR CAST(no AS TEXT)=?)'; a.push('%' + q + '%', '%' + q + '%', '%' + q + '%', '%' + q + '%', q); }
  const { results } = await db.prepare(sql + ' ORDER BY day DESC, no DESC LIMIT 2000').bind(...a).all();
  return { ok: true, from, to, items: results.map(r => { const L = parse(r.lines, []); if (role !== 'accountant' && role !== 'manager') L.forEach(l => { delete l.fee; delete l.feeNet; }); if (role === 'manager') { r.phone = ''; r.nid = ''; } return Object.assign(r, { lines: L, fees: role === 'staff' ? undefined : r.fees }); }) };
}
/* ---- generic money movements: payment, receipt, transfer, purchase, cheque issue, manual voucher ---- */
async function finMove(db, req) {
  const x = req.m || {}, set = await finSet(db), accs = await finAccMap(db), day = isDay(x.day) ? x.day : '', amt = pAmt(x.amount), t = String(x.t || ''), desc = tcut(x.desc, 300);
  if (!day) return { ok: false, error: 'تاریخ را درست بنویسید.' };
  let L = [], src = t === 'pay' ? 'mpay' : t;
  const money = String(x.from || x.to || ''), party = tcut(x.party, 80), pname = tcut(x.pname, 120), acc = String(x.acc || '');
  if (t !== 'voucher' && !amt) return { ok: false, error: 'مبلغ را وارد کنید.' };
  if (t === 'pay') { if (!acc || !money) return { ok: false, error: 'طرف حساب و محل پرداخت را انتخاب کنید.' }; L = [{ acc, dr: amt, party, pname }, { acc: money, cr: amt }]; }
  else if (t === 'rcv') { if (!acc || !money) return { ok: false, error: 'محل دریافت و حساب مقابل را انتخاب کنید.' }; L = [{ acc: money, dr: amt }, { acc, cr: amt, party, pname }]; }
  else if (t === 'xfer') { if (!x.from || !x.to || x.from === x.to) return { ok: false, error: 'دو حساب متفاوت انتخاب کنید.' }; L = [{ acc: String(x.to), dr: amt }, { acc: String(x.from), cr: amt }]; const fee = pAmt(x.fee); if (fee) L.push({ acc: '6107', dr: fee }, { acc: String(x.from), cr: fee }); }
  else if (t === 'buy') { if (!acc || !pname) return { ok: false, error: 'تأمین‌کننده و حساب خرید را انتخاب کنید.' }; const vat = pAmt(x.vat);
    L = [{ acc, dr: amt }, { acc: '2101', cr: amt + vat, party: 'v:' + normN(pname), pname }]; if (vat) L.push({ acc: '2107', dr: vat, note: 'ارزش افزوده‌ی خرید' }); }
  else if (t === 'voucher') { L = (Array.isArray(x.lines) ? x.lines : []).slice(0, 60); src = x.open ? 'open' : 'man'; }
  else return { ok: false, error: 'نوع نامعتبر' };
  const r = finPostOps(db, { day, desc: desc || ({ pay: 'پرداخت', rcv: 'دریافت', xfer: 'انتقال بین حساب‌ها', buy: 'خرید از ' + pname }[t] || 'سند دستی'), src, ref: tcut(x.ref, 80), by: req.by, lines: L }, set, accs);
  if (r.error) return { ok: false, error: r.error };
  await db.batch(r.ops); return { ok: true, id: r.id };
}
async function finChqo(db, req) {
  const x = req.c || {}, set = await finSet(db), accs = await finAccMap(db), op = String(req.op || '');
  if (op === 'new') { const amt = pAmt(x.amount); if (!amt || !isDay(x.due) || !isDay(x.day) || !x.bank || !x.acc) return { ok: false, error: 'بانک، شماره، مبلغ، تاریخ صدور، سررسید و طرف حساب را کامل کنید.' };
    const id = uuid(), pname = tcut(x.pname, 120), party = tcut(x.party, 80);
    const r = finPostOps(db, { day: x.day, desc: 'صدور چک ' + tcut(x.no, 30) + ' در وجه ' + pname + ' سررسید ' + ux2J(x.due), src: 'chqo', ref: id, by: req.by, lines: [{ acc: String(x.acc), dr: amt, party, pname }, { acc: '2102', cr: amt, party: 'c:' + id, pname }] }, set, accs);
    if (r.error) return { ok: false, error: r.error };
    await db.batch([...r.ops, db.prepare('INSERT INTO fin_chqo (id,no,bank,payee,party,acc,amount,day,due,st,note,by,at,doc,pdoc) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, tcut(x.no, 30), tcut(x.bank, 40), pname, party, String(x.acc), amt, x.day, x.due, 'wait', tcut(x.note, 200), tcut(req.by, 60), nowIso(), r.id, '')]);
    return { ok: true, id }; }
  const c = await db.prepare('SELECT * FROM fin_chqo WHERE id=?').bind(String(req.id || '')).first(); if (!c) return { ok: false, error: 'چک پیدا نشد.' };
  const bk = await db.prepare('SELECT * FROM fin_bank WHERE id=?').bind(c.bank).first();
  if (op === 'paid') { if (c.st !== 'wait') return { ok: false, error: 'وضعیت این چک «در انتظار» نیست.' }; const day = isDay(req.day) ? req.day : c.due;
    const r = finPostOps(db, { day, desc: 'پاس شدن چک ' + c.no + ' — ' + c.payee, src: 'chqp', ref: c.id, by: req.by, lines: [{ acc: '2102', dr: c.amount, party: 'c:' + c.id, pname: c.payee }, { acc: bk ? bk.acc : '1103', cr: c.amount }] }, set, accs);
    if (r.error) return { ok: false, error: r.error }; await db.batch([...r.ops, db.prepare(`UPDATE fin_chqo SET st='paid', pdoc=? WHERE id=?`).bind(r.id, c.id)]); return { ok: true }; }
  if (op === 'undo') { if (c.st !== 'paid') return { ok: false, error: 'این چک پاس نشده است.' }; await db.batch([...finVoidOps(db, c.pdoc, req.by, 'برگشت پاس چک'), db.prepare(`UPDATE fin_chqo SET st='wait', pdoc='' WHERE id=?`).bind(c.id)]); return { ok: true }; }
  if (op === 'void' || op === 'bounce') { if (c.st === 'paid') return { ok: false, error: 'اول پاس شدن را برگردانید.' }; if (c.st !== 'wait') return { ok: false, error: 'وضعیت نامعتبر' };
    await db.batch([...finVoidOps(db, c.doc, req.by, op === 'void' ? 'ابطال چک' : 'برگشت چک'), db.prepare('UPDATE fin_chqo SET st=? WHERE id=?').bind(op === 'void' ? 'void' : 'bounce', c.id)]); return { ok: true }; }
  return { ok: false, error: 'عملیات نامعتبر' };
}
async function finDocVoid(db, req) {
  const d = await db.prepare('SELECT * FROM fin_doc WHERE id=?').bind(String(req.did || '')).first(); if (!d || d.st !== 'ok') return { ok: false, error: 'سند پیدا نشد.' };
  if (!['man', 'open', 'pay', 'mpay', 'rcv', 'xfer', 'buy', 'payroll', 'salary'].includes(d.src) || (d.src === 'pay' && d.ref && await db.prepare('SELECT id FROM pays WHERE id=?').bind(d.ref).first())) return { ok: false, error: 'این سند خودکار است؛ از همان بخش (صورتحساب، دریافت، چک، هزینه) اصلاح کنید.' };
  const set = await finSet(db); if (set.lockDay && d.day <= set.lockDay) return { ok: false, error: 'دوره‌ی این سند بسته شده است.' };
  if (!tcut(req.note, 200)) return { ok: false, error: 'علت ابطال را بنویسید.' };
  const ops = finVoidOps(db, d.id, req.by, req.note); if (d.src === 'payroll') ops.push(db.prepare(`UPDATE fin_payroll SET st='draft', doc='' WHERE doc=?`).bind(d.id));
  await db.batch(ops); return { ok: true };
}
async function finRec(db, req) { await db.prepare('UPDATE fin_line SET rec=? WHERE id=?').bind(req.on ? 1 : 0, String(req.lid || '')).run(); return { ok: true }; }
/* ---- reports ---- */
async function finJournal(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), src = String(req.src || '');
  const ds = await db.prepare(`SELECT * FROM fin_doc WHERE day>=? AND day<=?${src ? ' AND src=?' : ''}${req.void ? '' : " AND st='ok'"} ORDER BY day, no LIMIT 3000`).bind(...[from, to].concat(src ? [src] : [])).all();
  const ids = ds.results.map(d => d.id), lines = [];
  for (let i = 0; i < ids.length; i += 400) { const part = ids.slice(i, i + 400); const r = await db.prepare(`SELECT * FROM fin_line WHERE doc IN (${part.map(() => '?').join(',')})`).bind(...part).all(); lines.push(...r.results); }
  const by = {}; lines.forEach(l => (by[l.doc] = by[l.doc] || []).push(l));
  return { ok: true, from, to, docs: ds.results.map(d => Object.assign(d, { lines: by[d.id] || [] })) };
}
async function finTrial(db, req) {
  const from = isDay(req.from) ? req.from : '0000-01-01', to = isDay(req.to) ? req.to : tehranDay();
  const [op, pe, ac] = await db.batch([db.prepare('SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day<? GROUP BY acc').bind(from), db.prepare('SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day>=? AND day<=? GROUP BY acc').bind(from, to), db.prepare('SELECT * FROM fin_acc ORDER BY code')]);
  const m = {}; op.results.forEach(r => { m[r.acc] = { odr: r.dr || 0, ocr: r.cr || 0, dr: 0, cr: 0 }; }); pe.results.forEach(r => { (m[r.acc] = m[r.acc] || { odr: 0, ocr: 0, dr: 0, cr: 0 }); m[r.acc].dr = r.dr || 0; m[r.acc].cr = r.cr || 0; });
  return { ok: true, from, to, accs: ac.results, rows: Object.keys(m).map(a => Object.assign({ acc: a }, m[a])) };
}
async function finLedger(db, req) {
  const acc = String(req.acc || ''), party = req.party !== undefined ? String(req.party) : null, from = isDay(req.from) ? req.from : '0000-01-01', to = isDay(req.to) ? req.to : tehranDay();
  const like = acc.length < 4 ? acc + '%' : acc, pc = party !== null ? ' AND l.party=?' : '', pa = party !== null ? [party] : [];
  const [ob, ln] = await db.batch([db.prepare(`SELECT COALESCE(SUM(dr),0) dr, COALESCE(SUM(cr),0) cr FROM fin_line l WHERE live=1 AND acc LIKE ? AND day<?${pc}`).bind(like, from, ...pa),
    db.prepare(`SELECT l.*, d.no, d.desc, d.src, d.ref FROM fin_line l JOIN fin_doc d ON d.id=l.doc WHERE l.live=1 AND l.acc LIKE ? AND l.day>=? AND l.day<=?${pc} ORDER BY l.day, d.no LIMIT 5000`).bind(like, from, to, ...pa)]);
  return { ok: true, acc, party, from, to, open: (ob.results[0].dr || 0) - (ob.results[0].cr || 0), lines: ln.results };
}
async function finParties(db, req) {
  const acc = String(req.acc || '1106'), to = isDay(req.to) ? req.to : tehranDay();
  const { results } = await db.prepare(`SELECT party, MAX(pname) pname, SUM(dr) dr, SUM(cr) cr, MAX(day) last FROM fin_line WHERE live=1 AND acc=? AND day<=? AND party<>'' GROUP BY party`).bind(acc, to).all();
  return { ok: true, acc, to, rows: results.map(r => Object.assign(r, { bal: (r.dr || 0) - (r.cr || 0) })).filter(r => req.all || r.bal !== 0).sort((a, b) => Math.abs(b.bal) - Math.abs(a.bal)) };
}
async function finPayee(db, req) {
  const pid = String(req.pid || ''), from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  const p = await db.prepare('SELECT * FROM fin_payee WHERE id=?').bind(pid).first(); if (!p) return { ok: false, error: 'پیدا نشد.' };
  const inv = await db.prepare(`SELECT id, no, day, pname, lines, discD FROM fin_inv WHERE st='ok' AND day>=? AND day<=? AND lines LIKE ? ORDER BY day`).bind(from, to, '%"payee":"' + pid + '"%').all();
  const rows = []; inv.results.forEach(v => parse(v.lines, []).forEach(l => { if (l.payee === pid) rows.push({ day: v.day, no: v.no, pname: v.pname, svc: l.name, qty: l.qty, amt: l.amt, fee: l.fee, feeNet: l.feeNet }); }));
  const led = await finLedger(db, { acc: '2103', party: 'd:' + pid, from, to });
  return { ok: true, payee: p, from, to, rows, open: led.open, lines: led.lines };
}
async function finStatements(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  const [pl, bs, ac] = await db.batch([db.prepare(`SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day>=? AND day<=? AND (acc LIKE '4%' OR acc LIKE '5%' OR acc LIKE '6%') GROUP BY acc`).bind(from, to),
    db.prepare(`SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day<=? GROUP BY acc`).bind(to), db.prepare('SELECT * FROM fin_acc ORDER BY code')]);
  return { ok: true, from, to, pl: pl.results, bs: bs.results, accs: ac.results };
}
async function finDash(db, req) {
  const td = tehranDay(), m0 = addDays(-29), w = addDays(7);
  const [bal, pl, cin, cout, ar, dp, mon] = await db.batch([db.prepare(`SELECT acc, SUM(dr-cr) b FROM fin_line WHERE live=1 AND (acc LIKE '1101%' OR acc LIKE '1102%' OR acc LIKE '1103%' OR acc LIKE '1104%') GROUP BY acc`),
    db.prepare(`SELECT SUBSTR(acc,1,1) g, SUM(cr-dr) v FROM fin_line WHERE live=1 AND day>=? AND (acc LIKE '4%' OR acc LIKE '5%' OR acc LIKE '6%') GROUP BY g`).bind(m0),
    db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM pays WHERE kind='chq' AND st='wait' AND due<=?`).bind(w), db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM fin_chqo WHERE st='wait' AND due<=?`).bind(w),
    db.prepare(`SELECT COALESCE(SUM(dr-cr),0) b FROM fin_line WHERE live=1 AND acc='1106'`), db.prepare(`SELECT COALESCE(SUM(cr-dr),0) b FROM fin_line WHERE live=1 AND acc='2103'`),
    db.prepare('SELECT 1')]);
  const months = [];
  for (const m of (Array.isArray(req.months) ? req.months : []).slice(0, 12).filter(m => m && isDay(m.from) && isDay(m.to))) {
    const r = await db.prepare(`SELECT SUM(CASE WHEN acc LIKE '4%' THEN cr-dr ELSE 0 END) inc, SUM(CASE WHEN acc LIKE '5%' OR acc LIKE '6%' THEN dr-cr ELSE 0 END) exp FROM fin_line WHERE live=1 AND day>=? AND day<=?`).bind(m.from, m.to).first();
    months.push({ m: m.k, inc: (r && r.inc) || 0, exp: (r && r.exp) || 0 }); }
  const accs = await finAccMap(db);
  return { ok: true, today: td, balances: bal.results.map(r => ({ acc: r.acc, name: (accs[r.acc] || {}).name || r.acc, b: r.b })), pl: pl.results, chqIn: cin.results[0], chqOut: cout.results[0], ar: ar.results[0].b, docPay: dp.results[0].b, months };
}
async function finProfit(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), set = await finSet(db);
  const [iv, co, mv, lb] = await db.batch([db.prepare(`SELECT * FROM fin_inv WHERE st='ok' AND day>=? AND day<=?`).bind(from, to), db.prepare('SELECT * FROM fin_cost'),
    db.prepare(`SELECT m.ref, m.delta, i.kind, i.b FROM inv_moves m JOIN inv_items i ON i.id=m.item WHERE m.type='use' AND m.at>=? AND m.at<?`).bind(new Date(from + 'T00:00:00+03:30').toISOString(), new Date(addDays(1, to) + 'T00:00:00+03:30').toISOString()),
    db.prepare(`SELECT plan, data FROM labs WHERE st<>'cancel' AND created>=? AND created<?`).bind(new Date(from + 'T00:00:00+03:30').toISOString(), new Date(addDays(1, to) + 'T00:00:00+03:30').toISOString())]);
  const C = {}; co.results.forEach(c => C[c.k] = c.cost);
  const P = {}, D = {}, pat = (party, name) => P[party] = P[party] || { party, name, rev: 0, disc: 0, parts: 0, fees: 0, imp: 0, lab: 0, docs: {} };
  iv.results.forEach(v => { const x = pat(v.party, v.pname); x.rev += v.total; x.disc += v.discC + v.discD; x.parts += v.parts; x.fees += v.fees;
    parse(v.lines, []).forEach(l => { const d = D[l.pname] = D[l.pname] || { name: l.pname, rev: 0, fees: 0, n: 0, pats: new Set() }; d.rev += l.amt; d.fees += l.feeNet || 0; d.n += l.qty; d.pats.add(v.party); x.docs[l.pname] = 1; }); });
  mv.results.forEach(m => { const x = pat('p:' + m.ref, ''); x.imp += -m.delta * (C[m.kind + ':' + m.b] || C[m.kind] || 0); });
  lb.results.forEach(l => { const x = pat('p:' + l.plan, ''); const d = parse(l.data, {}); x.lab += ((d.teeth || []).length || 1) * (set.labUnit || 0); });
  const names = Object.keys(P).filter(k => k.startsWith('p:') && !P[k].name).map(k => k.slice(2));
  for (let i = 0; i < names.length; i += 300) { const part = names.slice(i, i + 300); const r = await db.prepare(`SELECT id, name FROM plans WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all(); r.results.forEach(o => { if (P['p:' + o.id]) P['p:' + o.id].name = o.name; }); }
  const rows = Object.values(P).map(x => Object.assign(x, { docs: Object.keys(x.docs).join('، '), profit: x.rev - x.disc + x.parts - x.fees - x.imp - x.lab }));
  return { ok: true, from, to, rows: rows.sort((a, b) => b.profit - a.profit), docs: Object.values(D).map(d => Object.assign(d, { pats: d.pats.size, share: d.rev - d.fees })).sort((a, b) => b.rev - a.rev) };
}
async function finBudget(db, req) {
  if (req.op === 'save') { const ops = (Array.isArray(req.rows) ? req.rows : []).slice(0, 2000).map(r => pAmt(r.amount) ? db.prepare('INSERT OR REPLACE INTO fin_budget (month,acc,amount) VALUES (?,?,?)').bind(tcut(r.month, 10), tcut(r.acc, 10), pAmt(r.amount)) : db.prepare('DELETE FROM fin_budget WHERE month=? AND acc=?').bind(tcut(r.month, 10), tcut(r.acc, 10)));
    for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80)); return { ok: true }; }
  // months are jalali labels (1405-08) with their gregorian day ranges sent by the client
  const months = (Array.isArray(req.months) ? req.months : []).slice(0, 12).filter(m => m && isDay(m.from) && isDay(m.to));
  const bud = await db.prepare(`SELECT * FROM fin_budget WHERE month IN (${months.map(() => '?').join(',') || "''"})`).bind(...months.map(m => m.k)).all();
  const act = [];
  for (const m of months) { const r = await db.prepare(`SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day>=? AND day<=? AND (acc LIKE '4%' OR acc LIKE '5%' OR acc LIKE '6%') GROUP BY acc`).bind(m.from, m.to).all(); r.results.forEach(x => act.push(Object.assign({ month: m.k }, x))); }
  return { ok: true, budget: bud.results, actual: act };
}
async function finTax(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-90), to = isDay(req.to) ? req.to : tehranDay(), set = await finSet(db);
  const [iv, ln, pr] = await db.batch([db.prepare(`SELECT lines, parts, discC, discD, total FROM fin_inv WHERE st='ok' AND day>=? AND day<=?`).bind(from, to),
    db.prepare(`SELECT acc, SUM(dr) dr, SUM(cr) cr FROM fin_line WHERE live=1 AND day>=? AND day<=? GROUP BY acc`).bind(from, to),
    db.prepare(`SELECT p.*, e.name FROM fin_payroll p LEFT JOIN fin_emp e ON e.id=p.emp WHERE p.st='posted' AND p.month>=? AND p.month<=?`).bind(String(req.m1 || ''), String(req.m2 || 'zzzz'))]);
  const by = { s: 0, p: 0, o: 0, parts: 0 }; iv.results.forEach(v => { parse(v.lines, []).forEach(l => { by[l.cat] = (by[l.cat] || 0) + l.amt; }); by.parts += v.parts; });
  const base = (set.vatCats || []).reduce((a, k) => a + (by[k] || 0), 0);
  return { ok: true, from, to, by, vatBase: base, vat: Math.round(base * (set.vatRate || 0) / 100), lines: ln.results, payroll: pr.results.map(p => Object.assign(p, { data: parse(p.data, {}) })), set };
}
/* ---- payroll ---- */
async function finPayroll(db, req) {
  const set = await finSet(db), month = String(req.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: 'ماه نامعتبر' };
  const from = isDay(req.from) ? req.from : '', to = isDay(req.to) ? req.to : ''; if (!from || !to) return { ok: false, error: 'بازه‌ی ماه نامعتبر' };
  const [em, pr, at] = await db.batch([db.prepare('SELECT * FROM fin_emp WHERE active=1 ORDER BY name'), db.prepare('SELECT * FROM fin_payroll WHERE month=?').bind(month), db.prepare('SELECT uid, day, inAt, outAt FROM att WHERE day>=? AND day<=?').bind(from, to)]);
  const hrs = {}, days = {}; at.results.forEach(a => { if (!a.outAt) return; hrs[a.uid] = (hrs[a.uid] || 0) + Math.max(0, (Date.parse(a.outAt) - Date.parse(a.inAt)) / 36e5); (days[a.uid] = days[a.uid] || new Set()).add(a.day); });
  const adv = await db.prepare(`SELECT party, SUM(dr-cr) b FROM fin_line WHERE live=1 AND acc='1107' GROUP BY party`).all(), A = {}; adv.results.forEach(r => A[r.party] = r.b);
  const saved = {}; pr.results.forEach(p => saved[p.emp] = p);
  const rows = em.results.map(e => { const s = saved[e.id], d = s ? parse(s.data, {}) : {}, h = Math.round((hrs[e.uid] || 0) * 10) / 10;
    const r = { emp: e.id, name: e.name, uid: e.uid, st: s ? s.st : 'new', doc: s ? s.doc : '', hours: h, days: days[e.uid] ? days[e.uid].size : 0, base: d.base ?? e.base, allow: d.allow ?? e.allow, hourly: e.hourly,
      otH: d.otH ?? Math.max(0, Math.round((h - (set.stdHours || 176)) * 10) / 10), bonus: d.bonus ?? 0, advance: d.advance ?? Math.max(0, A['s:' + e.id] || 0), other: d.other ?? 0, insured: e.insured, note: d.note || '' };
    return finPayCalc(r, set); });
  return { ok: true, month, rows, set };
}
function finPayCalc(r, set) {
  const ot = Math.round((Number(r.otH) || 0) * (Number(r.hourly) || 0) * (set.otRate || 1.4)), gross = pAmt(r.base) + pAmt(r.allow) + ot + pAmt(r.bonus);
  const insE = r.insured ? Math.round(gross * (set.insEmp || 0) / 100) : 0, insR = r.insured ? Math.round(gross * (set.insEr || 0) / 100) : 0, tax = Math.max(0, Math.round((gross - insE - (set.taxFree || 0)) * (set.taxRate || 0) / 100));
  return Object.assign(r, { ot, gross, insE, insR, tax, net: gross - insE - tax - pAmt(r.advance) - pAmt(r.other) });
}
async function finPayrollSave(db, req) {
  const set = await finSet(db), month = String(req.month || ''), post = !!req.post, day = isDay(req.day) ? req.day : '';
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: 'ماه نامعتبر' }; if (post && !day) return { ok: false, error: 'تاریخ سند حقوق را بنویسید.' };
  const em = {}; (await db.prepare('SELECT * FROM fin_emp').all()).results.forEach(e => em[e.id] = e);
  const ops = [], L = []; let n = 0;
  for (const x of (Array.isArray(req.rows) ? req.rows : []).slice(0, 300)) {
    const e = em[x.emp]; if (!e) continue; const old = await db.prepare('SELECT * FROM fin_payroll WHERE month=? AND emp=?').bind(month, e.id).first();
    if (old && old.st === 'posted') continue;
    const r = finPayCalc({ base: pAmt(x.base), allow: pAmt(x.allow), hourly: e.hourly, otH: Math.max(0, Number(x.otH) || 0), bonus: pAmt(x.bonus), advance: pAmt(x.advance), other: pAmt(x.other), insured: e.insured, note: tcut(x.note, 200) }, set);
    const id = old ? old.id : uuid(); n++;
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_payroll (id,month,emp,data,gross,net,st,doc,at,by) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id, month, e.id, JSON.stringify(r), r.gross, r.net, post ? 'posted' : 'draft', '', nowIso(), tcut(req.by, 60)));
    if (post) { const party = 's:' + e.id; L.push({ acc: '6101', dr: r.gross, party, pname: e.name }); if (r.insR) L.push({ acc: '6102', dr: r.insR, party, pname: e.name });
      if (r.insE + r.insR) L.push({ acc: '2105', cr: r.insE + r.insR, party, pname: e.name }); if (r.tax) L.push({ acc: '2106', cr: r.tax, party, pname: e.name });
      if (r.advance) L.push({ acc: '1107', cr: r.advance, party, pname: e.name }); if (r.other) L.push({ acc: '2109', cr: r.other, party, pname: e.name, note: 'سایر کسورات' });
      if (r.net) L.push(r.net > 0 ? { acc: '2104', cr: r.net, party, pname: e.name } : { acc: '2104', dr: -r.net, party, pname: e.name }); }
  }
  if (post) { if (!L.length) return { ok: false, error: 'ردیفی برای ثبت نیست.' }; const v = finPostOps(db, { day, desc: 'سند حقوق ماه ' + month, src: 'payroll', ref: month, by: req.by, lines: L }, set); if (v.error) return { ok: false, error: v.error };
    ops.push(...v.ops, db.prepare(`UPDATE fin_payroll SET doc=? WHERE month=? AND st='posted' AND (doc='' OR doc IS NULL)`).bind(v.id, month)); }
  for (let i = 0; i < ops.length; i += 60) await db.batch(ops.slice(i, i + 60));
  return { ok: true, n };
}
/* ---------- xl: the clinic's Excel (sabt) reports inside accounting ---------- */
// the 9 services of the Excel that the default catalogue did not have (ids follow the 50 defaults)
const XL_SVC = [['آلوئولوپلاستی2', 's', 0], ['فيل اوليه', 's', 0], ['خدمات 3', 'o', 0], ['خدمات 4', 'o', 0], ['خدمات 5', 'o', 0], ['خدمات 6', 'o', 0], ['خدمات 7', 'o', 0], ['خدمات 8', 'o', 0], ['خدمات 9', 'o', 0]];
let XL_SEEDED = false;
async function xlSeed(db) {
  if (XL_SEEDED) return; XL_SEEDED = true;
  const ops = XL_SVC.map(([n, c, p], i) => db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,1)').bind('sv' + (50 + i), n, c, p, 'doctor', 50 + i));
  ops.push(db.prepare(`INSERT OR IGNORE INTO fin_fee (svc,payee,amount) SELECT 'sv50', id, 0 FROM fin_payee WHERE kind='doctor' AND 1=0`));
  await db.batch(ops);
}
const XL_RS = { new: 'جديد', redo: 'کاشت مجدد', fail: 'فيل اوليه' };
const xlSize = m => m ? [m.d ? String(m.d) : '', m.l ? String(m.l) : ''].filter(Boolean).join('×') : '';
async function finXl(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), s = await settings(db);
  const [iv, pl] = await db.batch([db.prepare(`SELECT id, no, day, party, pname, lines FROM fin_inv WHERE st='ok' AND day>=? AND day<=? ORDER BY day`).bind(from, to),
    db.prepare(`SELECT id, name, nid, data, surg FROM plans WHERE surg IS NOT NULL AND surg<>'' AND surg<>'null'`)]);
  /* 1 + 3: «گزارش پزشکان و خدمات» (sum of مبلغ کل = qty × doctor tariff, service × doctor) and «دستمزد پزشکان تخصصی» */
  const M = {}, D = {}, SV = {}, docs = new Set();
  iv.results.forEach(v => parse(v.lines, []).forEach(l => { const dn = l.pname || 'کلینیک', fee = Number(l.xfee !== undefined ? l.xfee : l.fee) || 0; docs.add(dn); SV[l.name] = 1;
    const m = M[l.name] = M[l.name] || { svc: l.name, c: {}, tot: 0, n: 0 }; m.c[dn] = (m.c[dn] || 0) + fee; m.tot += fee; m.n += Number(l.qty) || 0;
    const d = D[dn] = D[dn] || { doc: dn, rows: 0, n: 0, fee: 0, amt: 0, pats: new Set() }; d.rows++; d.n += Number(l.qty) || 0; d.fee += (l.xfee === undefined && l.feeNet !== undefined && l.feeNet !== null ? Number(l.feeNet) || 0 : fee); /* sec8 X3 */ d.amt += Number(l.amt) || 0; d.pats.add(v.party); }));
  const docList = [...docs].sort((a, b) => a.localeCompare(b, 'fa'));
  const matrix = Object.values(M).sort((a, b) => a.svc.localeCompare(b.svc, 'fa'));
  const perDoc = Object.values(D).map(d => ({ doc: d.doc, rows: d.rows, n: d.n, fee: d.fee, amt: d.amt, pats: d.pats.size })).sort((a, b) => b.fee - a.fee);
  /* 2 + 4: «گزارش تعداد فیکسچر» and «آرشيو ايمپلنت» from the surgery sessions (one row per fixture) */
  const arch = [], FX = {};
  pl.results.forEach(o => { const sg = parse(o.surg, {}) || {}, d = parse(o.data, {}) || {}, h = d.h || {};
    (sg.sessions || []).forEach(ses => { const day = tehranDay(ses.at || ses.savedAt); if (!day || day < from || day > to) return;
      const S = ses.s || {}, aox = S.aox && S.aox.sel ? S.aox.sel : {};
      Object.entries(ses.imp || {}).forEach(([k, m]) => { if (!m) return; const size = xlSize(m), brand = [m.b, m.sys].filter(Boolean).join(' ');
        arch.push({ day, plan: o.id, name: o.name || h.name || '', nid: o.nid || h.nid || '', phone: h.phone || '', doc: s.surgeon || h.doc || '', kind: aox[k] ? 'All on X' : 'ایمپلنت', tooth: k, rs: XL_RS[m.rs] || XL_RS.new, brand, size, note: m.ht ? (m.ht === 'heal' ? 'هیلینگ اباتمنت' : 'کاور اسکرو') + (m.hs ? ' ' + m.hs : '') : '', n: ses.n || 0 });
        const key = brand + '|' + size, f = FX[key] = FX[key] || { brand, size, n: 0, new: 0, redo: 0, fail: 0 }; f.n++; f[m.rs === 'redo' || m.rs === 'fail' ? m.rs : 'new']++; if (m.rs === 'fail' && Number(m.rep)) { const s2 = m44It(m) || m, b2 = [s2.b, s2.sys].filter(Boolean).join(' '), z2 = xlSize(s2), k2 = b2 + '|' + z2, g2 = FX[k2] = FX[k2] || { brand: b2, size: z2, n: 0, new: 0, redo: 0, fail: 0 }; g2.n++; g2.new++; } /* m44a: the fixture placed after the failed one */ }); }); });
  arch.sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0);
  const fixtures = Object.values(FX).sort((a, b) => a.brand.localeCompare(b.brand, 'fa') || a.size.localeCompare(b.size, 'en', { numeric: true }));
  const sizes = {}; fixtures.forEach(f => sizes[f.size] = (sizes[f.size] || 0) + f.n);
  return { ok: true, from, to, docs: docList, matrix, perDoc, fixtures, sizes: Object.entries(sizes).map(([size, n]) => ({ size, n })).sort((a, b) => a.size.localeCompare(b.size, 'en', { numeric: true })), arch };
}