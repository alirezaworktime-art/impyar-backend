/* ---------- pa5: assistant per tooth in surgery sessions; implant failure per abutment at uncovering or any prosthesis stage, with a future re-implant appointment ---------- */
const P5_SOLO = ['imp', 'ovd', 'aox', 'sub'];
/* units of a section = the selected keys (teeth, items, quadrants); ses.st[sec][key] = the assistant who did that unit */
const p5Units = s => { if (!s || typeof s !== 'object') return []; const on = v => Array.isArray(v) ? v : Object.keys(v || {}).filter(k => v[k]); return [...on(s.sel), ...on(s.isel)]; };
const p5CleanSt = st => { const out = {}; if (!st || typeof st !== 'object') return out; Object.keys(st).slice(0, 30).forEach(id => { const m = st[id]; if (!m || typeof m !== 'object' || P5_SOLO.includes(id)) return; const o = {}; Object.keys(m).slice(0, 64).forEach(k => { const v = tcut(m[k], 60); if (v) o[tcut(k, 12)] = v; }); if (Object.keys(o).length) out[id] = o; }); return out; };
/* who did each unit of a section: {name: [keys]} */
function p5Who(ses, id) {
  const S = (ses && ses.s) || {}, s = S[id]; if (!s || P5_SOLO.includes(id)) return null;
  const a1 = (ses.sa || {})[id] || ses.asst || ses.by || '', a2 = (ses.sa2 || {})[id] || '', st = (ses.st || {})[id] || {}, out = {};
  p5Units(s).forEach(k => { const w = st[k] || a1; if (!w) return; (out[w] = out[w] || []).push(k); });
  if (a2 && !out[a2] && !Object.keys(st).length) { /* second assistant named but no split recorded: both names, no per-tooth data */ out[a2] = []; }
  return out;
}
async function surgSave(db, req) {
  /* m46c: «سایر خدمات» rows also carry teeth, a count and the doctor (session.othx; row i of othx belongs to row i of oth) */
  try { const ses = req && req.session; if (ses && typeof ses === 'object' && ses.othx !== undefined) {
    const n = Array.isArray(ses.oth) ? ses.oth.filter(o => o && String(o.t || '').trim()).length : 0;
    const L = (Array.isArray(ses.othx) ? ses.othx : []).slice(0, Math.min(20, n)).map(x => { x = x && typeof x === 'object' ? x : {}; const c = Math.round(Number(toEnD(String(x.n == null ? '' : x.n)).replace(/[^\d]/g, ''))) || 0;
      return { teeth: (Array.isArray(x.teeth) ? x.teeth : []).map(String).filter(k => /^[UL][RL][1-8]$/.test(k)).filter((k, i, a) => a.indexOf(k) === i).slice(0, 32), n: c > 0 && c <= 99 ? c : 0, doc: tcut(String(x.doc || '').trim(), 60) }; });
    if (L.some(x => x.teeth.length || x.n || x.doc)) ses.othx = L; else delete ses.othx; } } catch (e) { console.error('m46c', e && e.message); if (req && req.session) delete req.session.othx; }
  /* m45a: (1) suture kind ses.sut; (2) a «سرجیکال گاید» row without an amount gets the manager's tariff × jaws */
  try { const ses = req && req.session; if (ses && typeof ses === 'object') {
    if (ses.sut !== undefined && !['no', 'abs', 'non'].includes(ses.sut)) delete ses.sut;
    if (Array.isArray(ses.oth)) { let price = null;
      for (const o of ses.oth.slice(0, 20)) { if (!o || typeof o.t !== 'string' || !o.t.trim().startsWith(M45_GD)) continue;
        const a = Number(toEnD(String(o.amt == null ? '' : o.amt)).replace(/[^\d.]/g, '')) || 0; if (a > 0) continue;
        if (price === null) { const s = await settings(db); price = m14N(((((s || {}).prices) || {}).arc_sgd || {}).price) || 0; } if (!price) continue;
        const n = /هر دو/.test(o.t) ? 2 : 1; o.amt = price * n; if (req.actual !== undefined && req.actual !== null && Number.isFinite(Number(req.actual))) req.actual = Number(req.actual) + price * n; } } } } catch (e) { console.error('m45a pre', e && e.message); }
  /* m42e: a session time from a wrong tablet clock (future > 10 min or older than 7 days) is replaced by the server time; the tablet's value is kept in «clk» */
  try { const ses = req && req.session; if (ses && typeof ses === 'object') { const t = Date.parse(ses.at), now = Date.now();
    if (!Number.isFinite(t) || t > now + 10 * 60000 || t < now - 7 * 864e5) { ses.clk = tcut(String(ses.at == null ? '' : ses.at), 40); ses.at = nowIso(); ses.jalali = pr2J(tehranDay()); } } }
  catch (e) { console.error('m42e clock', e && e.message); }
  /* m31: «سایر درمان‌ها» of a surgery session (session.oth = [{ t, amt }], max 20 rows) */
  try { const ses = req && req.session; if (ses && typeof ses === 'object' && ses.oth !== undefined) {
    const L = (Array.isArray(ses.oth) ? ses.oth : []).slice(0, 200).map(o => { const t = tcut(String((o && o.t) || '').trim(), 80), raw = toEnD(String(o && o.amt != null ? o.amt : '')).trim(), n = /^-/.test(raw) ? 0 : Math.round(Number(raw.replace(/[^\d.]/g, ''))); return t ? { t, amt: Number.isFinite(n) && n > 0 && n <= 1e10 ? n : 0 } : null; }).filter(Boolean).slice(0, 20);
    if (L.length) ses.oth = L; else delete ses.oth; } } catch (e) { console.error('m31 surgSave', e && e.message); if (req && req.session) delete req.session.oth; }
  const r = await surgSaveCore(db, req);
  /* r2 (fix7d): an open refund is netted against a new extra surgery cost; only the remainder is collected */
  if (r && r.ok) { try { const n = await fx7NetPlan(db, req.id, req.by || 'سیستم', 'surgery'); if (n.used) { r.settle = n.settle; r.fx7net = n.used; } } catch (e) { console.error('fix7d net', e && e.message); } }
  /* pl11: «فقط ایمپلنت» — no prosthesis stage, impression or lab tasks */
  try { if (r && r.ok !== false) await pl11Clean(db, req.id); } catch (e) { console.error('pl11 surg', e && e.message); }
  /* m45a: (3) a finished surgery whose cost is far from the plan leaves a line in the patient's history */
  try { if (r && r.ok && req && req.finish) { const o = await getRow(db, req.id), sg = o && parse(o.surg, null);
    if (sg && sg.finished) { const p = Number(sg.planned) || 0, a = Number(sg.actual) || 0;
      if (p > 0 && Math.abs(a - p) > Math.max(0.3 * p, 5e6)) await fx7Ev(db, o.id, 'surgAmt', 'اختلاف زیاد هزینه‌ی جراحی با طرح', 'طرح ' + p + ' تومان · انجام‌شده ' + a + ' تومان · اختلاف ' + (a - p), tcut(req.by || (req.session || {}).by, 60), req._role || 'surgery').run(); } } } catch (e) { console.error('m45a post', e && e.message); }
  /* m53a: the impression task waits while the surgery is not finished, and comes back when it is */
  try { if (r && r.ok && req && req.id) { if (r.finished === false) await m53Hold(db, String(req.id)); else if (r.finished === true) await m53Release(db, String(req.id)); } } catch (e) { console.error('m53a impr', e && e.message); }
  return r;
}
/* surgSave without the later layers: fix7b (A9 fixture check, A3 prosthesis stash, follow-ups) around the pa5 base */
async function surgSaveCore(db, req) {
  /* fix7b A9: brand, diameter and length of every fixture */
  const ses = req.session && typeof req.session === 'object' ? req.session : {}, imp = ses.imp && typeof ses.imp === 'object' ? ses.imp : {};
  const bad = Object.keys(imp).filter(k => { const m = imp[k] || {}; return !String(m.b == null ? '' : m.b).trim() || !String(m.d == null ? '' : m.d).trim() || !String(m.l == null ? '' : m.l).trim(); });
  if (bad.length) return { ok: false, error: 'برند، قطر و طول فیکسچر این دندان‌ها ثبت نشده: ' + bad.slice(0, 12).map(k => tcut(k, 4)).join('، ') };
  const id = String(req.id || ''), o = await getRow(db, id);
  const stash = o && o.queue === 'surgery' && req.finish ? await fx7bStash(db, o) : null;
  const before = o ? (await db.prepare("SELECT id, kind, due, info, created FROM tasks WHERE plan=? AND done=0 AND kind IN ('uncover','impr')").bind(id).all()).results : [];
  let r; try {
    /* pa5: assistant per tooth (ses.st) */
    if (req.session && typeof req.session === 'object') { req.session.st = p5CleanSt(req.session.st); if (!Object.keys(req.session.st).length) delete req.session.st; }
    r = await surgSave0(db, req);
    if (r && r.ok !== false) await p5AfterSurg(db, req).catch(e => console.error('p5AfterSurg', e && e.message));
  } catch (e) { if (stash) await fx7bUnstash(db, id, stash, false); throw e; }
  /* fix7b: after a saved session — Friday shift, no months-long delay of merged dates, no duplicate calls, «تعیین انکاوری» */
  if (stash) await fx7bUnstash(db, id, stash, !!(r && r.ok !== false));
  if (r && r.ok !== false && o) await fx7bAfterSurg(db, o, req, before).catch(e => console.error('fix7b surg', e && e.message));
  return r;
}
/* p5AfterSurg: fix7c around p5AfterSurgCore = the pa5 base. A3: re-implant after a partial failure — the tooth is back on the chart; a delivered case reopens at «ترمیم و جوش خوردن» */
async function p5AfterSurg(db, req) {
  const o0 = await getRow(db, req.id), p0 = o0 ? parse(o0.pros, null) : null;
  await p5AfterSurgCore(db, req);
  if (!p0 || !Array.isArray(p0.fails)) return;
  const o = await getRow(db, req.id), pr = parse(o.pros, null); if (!pr || !Array.isArray(pr.fails)) return;
  const ended = pr.fails.filter((f, i) => f.res === 'reimp' && f.end && !(p0.fails[i] && p0.fails[i].end)); if (!ended.length) return;
  pr.map = pr.map || {}; const teeth = [];
  ended.forEach(f => { (f.teeth || []).forEach(k => { teeth.push(k); if (!pr.map[k]) pr.map[k] = (f.map && f.map[k]) || 'a'; }); });
  const now = nowIso();
  if (pr.stage === 'done') { pr.stage = 'heal'; pr.at = now; delete pr.after; delete pr.wait; pr.reimp = teeth; const tk = await db.prepare(`SELECT due FROM tasks WHERE plan=? AND done=0 AND kind IN ('uncover','impr') ORDER BY due LIMIT 1`).bind(o.id).first(); pr.ready = tk ? tk.due : addMonths(4); }
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by: tcut((req.session || {}).by, 60), note: 'کاشت دوباره — دندان ' + teeth.join('، ') + (pr.stage === 'heal' ? '؛ پروتز این دندان‌ها از اول' : '؛ این دندان‌ها دوباره در «پایه و پونتیک»') }]).slice(-80);
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
}
/* a new surgery session re-places failed abutments: close the pending partial failure and its re-implant task */
async function p5AfterSurgCore(db, req) {
  const o = await getRow(db, req.id); if (!o || !o.pros) return;
  const pr = parse(o.pros, null); if (!pr || !Array.isArray(pr.fails)) return;
  const placed = new Set(Object.keys((req.session || {}).imp || {})); if (!placed.size) return;
  let ch = false; const now = nowIso();
  pr.fails.forEach(f => { if (f.cont && !f.end && (f.teeth || []).some(k => placed.has(k))) { f.end = now; f.res = 'reimp'; ch = true; } });
  if (!ch) return;
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind='book' AND info='reimp'`).bind(now, 'کاشت دوباره انجام شد', o.id), bump(db)]);
}
const p5Months = v => { const n = parseInt(toEnD(v), 10); return n >= 1 && n <= 24 ? n : 3; };
/* prosAct0: fix7c around prosAct0Core = the pa5 base. R6 clinical decision by reception / consultant needs the doctor's name; W9 an in-flight case off its path; B2 the piece made meanwhile */
async function prosAct0(db, req) {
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
  const r = await prosAct0Core(db, req);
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
}
/* failure of some abutments while the rest of the prosthesis goes on (cont), and the re-implant date months ahead */
async function prosAct0Core(db, req) {
  const op = String(req.op || '');
  if (op === 'fail' && req.cont) return p5FailCont(db, req);
  if (op === 'reimp') { const o = await getRow(db, req.id); const pr = o ? parse(o.pros, null) : null; if (pr && pr.stage !== 'fail' && Array.isArray(pr.fails) && pr.fails.some(f => f.cont && !f.end && !f.removed)) return p5ReimpCont(db, o, pr, req); }
  if (op === 'fail') { const r = await prosAct00(db, Object.assign({}, req)); if (r && r.ok && req.months) { const o = await getRow(db, req.id), pr = o ? parse(o.pros, null) : null; if (pr && pr.fail) { pr.fail.months = p5Months(req.months); await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]); } }
    if (r && r.ok && req.removed) { const r2 = await prosAct00(db, { id: req.id, op: 'reimp', by: req.by, note: 'ایمپلنت همان روز برداشته شد' }); if (r2 && r2.ok === false) return r2; } return r; }
  return prosAct00(db, req);
}
function p5ReimpOps(db, o, pr, months, by, teeth) {
  const due = addMonths(months), id = uuid(), ops = [];
  ops.push(db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',?,?,?,?)').bind(id, o.id, o.name || '', tcut((parse(o.data, {}).h || {}).phone, 30), 'book', due, 'کاشت دوباره' + (teeth && teeth.length ? ' — دندان ' + teeth.join('، ') : '') + ' · ' + pr2N(months) + ' ماه بعد از برداشتن', tcut(by, 60), nowIso(), 'reimp'));
  return { ops, due };
}
async function p5FailCont(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const pr = parse(o.pros, null); if (!pr || !pr.stage) return { ok: false, error: 'مرحله‌ی پروتز این بیمار هنوز شروع نشده است.' };
  if (pr.stage === 'fail') return { ok: false, error: 'شکست ایمپلنت قبلاً ثبت شده است.' };
  const sg = parse(o.surg, null) || {}, all = new Set(); (sg.sessions || []).forEach(s => Object.keys(s.imp || {}).forEach(k => all.add(k)));
  const teeth = (Array.isArray(req.teeth) ? req.teeth : []).slice(0, 32).map(v => tcut(v, 4)).filter(v => all.has(v));
  if (!teeth.length) return { ok: false, error: 'ایمپلنت(های) شکست‌خورده را انتخاب کنید.' };
  const pend = (pr.fails || []).filter(f => f.cont && !f.end).flatMap(f => f.teeth || []);
  if (teeth.some(k => pend.includes(k))) return { ok: false, error: 'برای این پایه قبلاً شکست ثبت شده است.' };
  if (teeth.length >= all.size - pend.length) return { ok: false, error: 'همه‌ی پایه‌ها انتخاب شده؛ برای شکست همه‌ی ایمپلنت‌ها گزینه‌ی «توقف تا کاشت دوباره» را بزنید.' };
  const now = nowIso(), by = tcut(req.by, 60), note = tcut(req.note, 300), months = p5Months(req.months), ops = [];
  const f = { at: now, by, teeth, note, months, cont: 1, stage: pr.stage };
  if (req.removed) { f.removed = now; const r = p5ReimpOps(db, o, pr, months, by, teeth); ops.push(...r.ops); f.due = r.due; }
  else ops.push(taskIns(db, o, 'pfail', tehranDay(), teeth.join(',')));
  if (pr.map) teeth.forEach(k => { if (pr.map[k]) { f.map = f.map || {}; f.map[k] = pr.map[k]; delete pr.map[k]; } });
  pr.fails = (pr.fails || []).concat([f]).slice(-10);
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'شکست ایمپلنت — دندان ' + teeth.join('، ') + (f.removed ? '؛ برداشته شد؛ کاشت دوباره ' + pr2N(months) + ' ماه بعد' : '؛ منتظر برداشتن') + (note ? ' — ' + note : '') }]).slice(-80);
  ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db));
  await db.batch(ops);
  return { ok: true, pros: pr, evt: ['شکست ایمپلنت ثبت شد (بقیه‌ی پایه‌ها ادامه می‌دهند)', ['دندان ' + teeth.join('، '), f.removed ? 'ایمپلنت برداشته شد؛ نوبت کاشت دوباره ' + pr2N(months) + ' ماه بعد (' + f.due + ')' : 'منتظر برداشتن ایمپلنت', note, 'ایمپلنت شکست‌خورده به انبار برنمی‌گردد', 'تسویه‌ی مالی خودکار نیست؛ تصمیم با مدیر'].filter(Boolean).join(' · ')] };
}
async function p5ReimpCont(db, o, pr, req) {
  const now = nowIso(), by = tcut(req.by, 60), ops = [];
  const f = pr.fails.find(x => x.cont && !x.end && !x.removed); f.removed = now;
  const r = p5ReimpOps(db, o, pr, f.months || 3, by, f.teeth); ops.push(...r.ops); f.due = r.due;
  ops.push(closeTasks(db, o.id, ['pfail'], tcut(req.note, 300) || 'ایمپلنت برداشته شد'));
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'ایمپلنت برداشته شد؛ نوبت کاشت دوباره ' + pr2N(f.months || 3) + ' ماه بعد' }]).slice(-80);
  ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db));
  await db.batch(ops);
  return { ok: true, pros: pr, evt: ['ایمپلنت برداشته شد؛ نوبت کاشت دوباره ' + pr2N(f.months || 3) + ' ماه بعد', 'دندان ' + (f.teeth || []).join('، ') + ' · ' + f.due] };
}
/* the legacy full failure: re-implant task lands months ahead instead of today */
async function p5FixReimpDue(db, id) {
  const o = await getRow(db, id); if (!o) return; const pr = parse(o.pros, null); if (!pr || pr.stage !== 'fail' || !pr.fail || !pr.fail.removed || pr.fail.due) return;
  const m = pr.fail.months || 3, due = addMonths(m, tehranDay(pr.fail.removed)); pr.fail.due = due;
  await db.batch([db.prepare(`UPDATE tasks SET due=?, note=? WHERE plan=? AND done=0 AND kind='book' AND info='reimp'`).bind(due, 'کاشت دوباره · ' + pr2N(m) + ' ماه بعد از برداشتن', o.id), db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
}
/* prosAct: prosthesis actions. Layers folded in run order, outer first: lb1, m23 (1), m22 (5) resume, m22 (3) doc, ex1 stop, pl11; then the pa5 base
   (prosAct1, then the re-implant due date). */
async function prosAct(db, req) {
  let r;
  if (req && req.op === 'doc') {
    /* m22, owner 2026-11-13: (3) hand the prosthesis over to another doctor */
    const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
    const pr = parse(o.pros, null); if (!pr || !pr.stage) return { ok: false, error: 'برای این بیمار پرونده‌ی پروتز باز نشده است.' };
    const doc = tcut(String(req.doc || '').trim(), 80), why = tcut(String(req.note || '').trim(), 200), by = tcut(req.by, 60) || '';
    if (doc.length < 2) return { ok: false, error: 'پزشک تازه را انتخاب کنید.' };
    const h = (parse(o.data, {}) || {}).h || {}, from = (pr.pdoc && pr.pdoc.name) || h.doc || '';
    if (from === doc) return { ok: false, error: 'پروتز این بیمار همین حالا با «' + doc + '» است.' };
    if (why.length < 3) return { ok: false, error: 'دلیل واگذاری را بنویسید.' };
    const now = nowIso(); pr.pdoc = { name: doc, from, at: now, by, note: why };
    pr.pdocs = (Array.isArray(pr.pdocs) ? pr.pdocs : []).concat([pr.pdoc]).slice(-20);
    pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'واگذاری ادامه‌ی پروتز' + (from ? ' از «' + from + '»' : '') + ' به «' + doc + '» — ' + why }]).slice(-80);
    await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
    r = { ok: true, pros: pr, evt: ['واگذاری پروتز به پزشک دیگر', (from ? from + ' ← ' : '') + doc + ' · ' + why] };
  } else {
    /* ex1, owner decisions of 16 Aban 1405: «ادامه نمی‌دهد» (op stop) with money still owed asks first (EX1|…); the owed amount is waived or a collect task is made after */
    const stop = String(req.op || '') === 'stop'; let o;
    if (stop) {
      o = await getRow(db, req.id);
      if (o) { const pr = parse(o.pros, null); if (pr && pr.stage === 'pause' && !(pr.pause && pr.pause.stop)) { const owe = await ex1Owe(db, o); if (owe > 0) { if (!ex1Valid(req.ex1)) return { ok: false, error: 'EX1|' + owe + '|' + (o.name || '') }; req._ex1owe = owe; } } }
    }
    /* pl11, owner 2026-11-05: a patient «فقط ایمپلنت» has no prosthesis here */
    try { const o = await getRow(db, String((req && req.id) || '')); if (o && pl11IO(o)) return { ok: false, error: 'این بیمار «فقط ایمپلنت» است؛ پروتز در جای دیگر انجام می‌شود.' }; } catch (e) { }
    /* pa5: the legacy full failure — the re-implant task lands months ahead */
    r = await prosAct1(db, req); if (r && r.ok && (req.op === 'reimp' || (req.op === 'fail' && req.removed))) await p5FixReimpDue(db, String(req.id || '')).catch(e => console.error('p5 due', e && e.message));
    if (stop && r && r.ok && req._ex1owe) await ex1Apply(db, o, req, 'ادامه ندادن درمان پروتز').catch(e => console.error('ex1 apply', e && e.message));
  }
  /* m22, owner 2026-11-13: (5) lab ↔ prosthesis — resumed at a test / delivery with a ready lab order → the «کار لابراتوار آماده» task */
  try { if (r && r.ok && req && req.op === 'resume') { const o = await getRow(db, String(req.id || '')), pr = o ? parse(o.pros, null) : null;
    if (o && pr && (PR2_TEST.includes(pr.stage) || pr.stage === 'deliv') && (await m22OpenLabs(db, o.id)).some(l => l.st === 'ready') && !(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0").bind(o.id).first()))
      await db.batch([taskIns(db, o, 'labready', tehranDay(), 'کار لابراتوار آماده است|' + (PR2_AK[pr.stage] || 'tryin') + '|' + pr.stage), bump(db)]); } } catch (e) { console.error('m22 resume', e && e.message); }
  /* m23, owner 2026-11-13: (1) pause / resume / stop of the prosthesis is noted on the open lab orders */
  try { const op = req && req.op; if (r && r.ok && (op === 'pause' || op === 'resume' || op === 'stop')) { const plan = String(req.id || ''), now = nowIso(), by = tcut(req.by, 60) || '', ops = [];
    const o = await getRow(db, plan), ps = o ? ((parse(o.pros, null) || {}).pause || {}) : {};
    const txt = op === 'pause' ? 'پروتز بیمار متوقف شد' + (ps.until ? '؛ تماس دوباره ' + pr2J(ps.until) : '') + (ps.note ? ' — ' + ps.note : '') + ' (ساخت به تشخیص لابراتوار)' : op === 'stop' ? 'بیمار درمان پروتز را ادامه نمی‌دهد' : 'درمان پروتز بیمار ادامه پیدا کرد';
    for (const l of (await db.prepare("SELECT id, st, log FROM labs WHERE plan=?").bind(plan).all()).results) { if (!M23_OPEN.includes(l.st)) continue; const log = parse(l.log, []) || []; log.push({ st: '', at: now, by, note: txt, lab: 0 }); ops.push(db.prepare('UPDATE labs SET log=? WHERE id=?').bind(JSON.stringify(log.slice(-80)), l.id)); }
    ops.push(lbump(db)); await db.batch(ops); } } catch (e) { console.error('m23 pause', e && e.message); }
  /* lb1, owner 2026-11-23: the step put the case at the lab and nothing is open there → an automatic lab item */
  try { if (r && r.ok && req && req.id) await lbEnsure(db, req.id, tcut(req.by, 60) || 'پزشک', req.op === 'redo'); } catch (e) { }
  return r;
}
/* apptSet — folded (step2 batch 6): fix7e pre-check → apptSet2 → p5 → fix7b → fix7c → fix7e → pl11 (every post step runs on the same result) */
async function apptSet(db, req) {
  /* fix7e: a cancelled / missed surgery appointment of a patient who left (lost / undecided) is not set back by hand */
  if (req && req.st === 'set' && !req.sms) { const a = await db.prepare('SELECT plan, kind, st FROM appts WHERE id=?').bind(String(req.aid || '')).first();
    if (a && a.plan && a.st !== 'set' && FX7E_BK.includes(a.kind)) { const o = await getRow(db, a.plan); if (o && ['lost', 'undecided'].includes(o.queue || '')) return { ok: false, error: o.queue === 'lost' ? 'بیمار انصراف داده است؛ اول انصراف را برگردانید یا او را دوباره به پزشک بفرستید.' : 'بیمار هنوز تصمیم نگرفته است؛ اول نتیجه‌ی مشاوره را ثبت کنید.' }; } }
  /* p5 (base): implant removal / uncovering visit done */
  const r = await apptSet2(db, req); if (r && r.ok !== false && req.st === 'done' && req.aid) { try { const a = await db.prepare('SELECT plan, kind, doc FROM appts WHERE id=?').bind(String(req.aid)).first(); if (a && a.kind === 'rmv' && a.plan) { const o2 = await getRow(db, a.plan), pr2 = o2 ? parse(o2.pros, null) : null; if (pr2 && pr2.stage !== 'fail' && Array.isArray(pr2.fails) && pr2.fails.some(f => f.cont && !f.end && !f.removed)) await p5ReimpCont(db, o2, pr2, { by: a.doc || req.doc, note: 'نوبت برداشتن ایمپلنت انجام شد' }); else await p5FixReimpDue(db, a.plan); } if (a && a.kind === 'uncover' && a.plan && Array.isArray(req.unc)) await p5Unc(db, a.plan, req.unc, a.doc || req.doc); } catch (e) { console.error('p5 appt', e && e.message); } }
  /* fix7b: an appointment set back to «تعیین‌شده» reopens its follow-up task; another open task of the same kind is merged, not doubled */
  try { if (r && r.ok !== false && req && req.st === 'set' && req.aid) { const a = await db.prepare('SELECT plan, task FROM appts WHERE id=?').bind(String(req.aid)).first();
    const t = a && a.task ? await db.prepare('SELECT id, plan, kind, done FROM tasks WHERE id=?').bind(a.task).first() : null;
    if (t && !Number(t.done) && ['suture', 'uncover', 'impr'].includes(t.kind)) {
      const others = (await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?').bind(t.plan, t.kind, t.id).all()).results, now = nowIso(), ops = [];
      for (const x of others) { const booked = await db.prepare("SELECT id FROM appts WHERE task=? AND st='set' AND COALESCE(time,'')<>''").bind(x.id).first();
        if (booked) { ops.push(db.prepare("UPDATE tasks SET done=1, doneAt=?, note='نوبت دیگری برای همین کار تعیین شده' WHERE id=?").bind(now, t.id)); break; }
        ops.push(db.prepare("UPDATE tasks SET done=1, doneAt=?, note='ادغام با نوبت برگردانده‌شده' WHERE id=?").bind(now, x.id), db.prepare("UPDATE appts SET st='cancel' WHERE task=? AND st='set'").bind(x.id)); }
      if (ops.length) { ops.push(bump(db)); await db.batch(ops); } } } } catch (e) { console.error('fix7b apptSet', e && e.message); }
  /* fix7c A7: the next checkup is planned when this one is done */
  try {
    if (r && r.ok !== false && req.st === 'done' && req.aid) {
      const a = await db.prepare('SELECT plan, name, phone, day, task FROM appts WHERE id=?').bind(String(req.aid)).first();
      const t = a && a.task ? await db.prepare('SELECT kind FROM tasks WHERE id=?').bind(a.task).first() : null;
      if (t && t.kind === 'recall' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(a.plan).first()))
        await db.batch([db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(uuid(), a.plan, a.name || '', a.phone || '', 'recall', addMonths(12, isDay(a.day) ? a.day : undefined), nowIso(), 'چکاپ سالانه'), bump(db)]);
    }
  } catch (e) { console.error('fix7c recall', e && e.message); }
  /* fix7e: an appointment that reopens its own task (noshow / back to set) never leaves two open tasks of the same kind */
  if (r && r.ok !== false && req && req.aid && !req.sms) { try { const a = await db.prepare('SELECT task FROM appts WHERE id=?').bind(String(req.aid)).first(); const t = a && a.task ? await db.prepare('SELECT id, plan, kind, done FROM tasks WHERE id=?').bind(a.task).first() : null;
    if (t && t.plan && !Number(t.done) && await db.prepare('SELECT id FROM tasks WHERE plan=? AND kind=? AND done=0 AND id<>?').bind(t.plan, t.kind, t.id).first()) await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=?").bind(nowIso(), 'همین کار باز است', t.id), bump(db)]); } catch (e) { console.error('fix7e appt task', e && e.message); } }
  /* pl11: «فقط ایمپلنت» — no prosthesis stage / tasks */
  try { if (r && r.ok !== false && req.aid) { const a = await db.prepare('SELECT plan FROM appts WHERE id=?').bind(String(req.aid)).first(); if (a && a.plan) await pl11Clean(db, a.plan); } } catch (e) { console.error('pl11 appt', e && e.message); }
  return r;
}
/* which abutments were uncovered, and by whom */
async function p5Unc(db, id, teeth, by) {
  const o = await getRow(db, id); if (!o) return; const pr = parse(o.pros, null) || { log: [] }; const sg = parse(o.surg, null) || {}, all = new Set(); (sg.sessions || []).forEach(s => Object.keys(s.imp || {}).forEach(k => all.add(k)));
  const T = teeth.slice(0, 32).map(v => tcut(v, 4)).filter(v => all.has(v)); if (!T.length) return; const now = nowIso(); pr.unc = pr.unc || {}; T.forEach(k => { pr.unc[k] = { at: now, by: tcut(by, 60) }; });
  pr.log = (pr.log || []).concat([{ k: pr.stage || 'heal', at: now, by: tcut(by, 60), note: 'آنکاوری — دندان ' + T.join('، ') }]).slice(-80);
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
}
/* reception: the re-implant appointment one week ahead shows in «صف من» (book task with a future due is listed from 7 days before) */
/* accounting suggestions: assistants' extractions per assistant; sedation only when recorded as a name */
async function finSuggest(db, req) {
  const r = await finSuggest0(db, req); if (!r || r.ok === false) return r;
  try {
    const o = await getRow(db, req.id), day = isDay(req.day) ? req.day : tehranDay(), sg = o ? parse(o.surg, {}) || {} : {};
    const pe = (await db.prepare('SELECT * FROM fin_payee WHERE active=1').all()).results, sv = (await db.prepare('SELECT * FROM fin_svc WHERE active=1').all()).results;
    const payee = n => { const k = normN(n); return k ? pe.find(p => normN(p.name) === k || (k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name))))) : null; };
    const byName = n => sv.find(x => normN(x.name) === normN(n));
    r.lines = (r.lines || []).filter(l => !(/^سدیشن/.test(l.name) && l.why === 'سدیشن' && !l.payee));
    await xl3Init(db); const W = (await db.prepare('SELECT w.*, s.name sname FROM xl_work w LEFT JOIN fin_svc s ON s.id=w.svc WHERE w.plan=? AND w.day=? AND w.del=0 ORDER BY w.at').bind(String(req.id), day).all()).results;
    W.forEach(w => { if (!w.sname) return; r.lines.push({ svc: w.svc, name: w.sname, qty: Number(w.qty) || 1, payee: w.doc || '', init: w.init || '', why: 'کار امروز' + (w.note ? ' · ' + w.note : '') }); });
    const ext = byName('EXT IMPLANT');
    for (const ses of (sg.sessions || [])) {
      if (tehranDay(ses.at) !== day) continue;
      if (typeof ses.sa === 'string' && ses.sa) { const x = byName('سدیشن 1'), p = payee(ses.sa); if (x && !r.lines.some(l => l.svc === x.id)) r.lines.push({ svc: x.id, name: x.name, qty: 1, payee: p ? p.id : '', why: 'سدیشن' }); }
      const w = p5Who(ses, 'ext'); if (!w || !ext) continue;
      Object.entries(w).forEach(([name, keys]) => { if (!keys.length) return; const p = pe.find(x => x.name === 'کلینیک') || null; /* dm3: to the clinic */ const e = r.lines.find(l => l.svc === ext.id && l.payee === (p ? p.id : '')); if (e) e.qty += keys.length; else r.lines.push({ svc: ext.id, name: ext.name, qty: keys.length, payee: p ? p.id : '', why: 'کشیدن دندان (' + name + ')' }); });
    }
  } catch (e) { console.error('p5 finSuggest', e && e.message); }
  /* pk1: the surgical guide: one line on the day of the first surgery session (qty = jaws, price per jaw as typed by the consultant) */
  pk1: try { const o = await getRow(db, req.id); if (!o) break pk1; const d = parse(o.data, {}) || {}, sg = parse(o.surg, {}) || {}, g = pk1Sgd(d);
    if (!g) break pk1; const day = isDay(req.day) ? req.day : tehranDay(), first = (sg.sessions || [])[0]; if (!first || tehranDay(first.at) !== day) break pk1;
    const id = await pk1SgdSvc(db); if ((r.lines || []).some(l => l.svc === id)) break pk1;
    const s = await settings(db), pe = (await db.prepare('SELECT id, name FROM fin_payee WHERE active=1').all()).results, nm = normN(first.by || s.surgeon || (d.h || {}).doc || ''), who = pe.find(p => normN(p.name) === nm) || pe.find(p => nm && nm.length > 3 && (normN(p.name).includes(nm) || nm.includes(normN(p.name)))) || null;
    r.lines = (r.lines || []).concat([{ svc: id, name: PK1_SVC, qty: g.n, price: g.a, payee: who ? who.id : '', why: 'گاید جراحی — ' + ({ U: 'فک بالا', L: 'فک پایین', B: 'هر دو فک' })[g.j] + ' (مبلغ مشاور)' }]);
  } catch (e) { console.error('pk1 finSuggest', e && e.message); }
  /* pk2: accounting line of a re-implant = service «کاشت مجدد» at the tariff typed on the surgery day (first / second), doctor fee 0 */
  pk2: try { const o = await getRow(db, req.id); if (!o) break pk2; const sg = parse(o.surg, {}) || {}, day = isDay(req.day) ? req.day : tehranDay(), R = pk2Redo(sg, day), keys = Object.keys(R); if (!keys.length) break pk2;
    const id = await pk2Svc(db), base = (r.lines || []).filter(l => !(l && /^کاشت مجدد \|/.test(String(l.why || ''))));
    const sur = (r.lines || []).find(l => l && /^کاشت مجدد \|/.test(String(l.why || ''))), payee = sur ? sur.payee : ((r.lines || []).find(l => l && l.payee) || {}).payee || '';
    keys.forEach(k => { const x = R[k]; base.push({ svc: id, name: PK2_SVC, qty: 1, price: x.rp, payee, fee0: 1, why: PK2_RI[x.ri] + ' | ' + [x.m.b, x.m.sys].filter(Boolean).join(' ') + ' | ' + xlSize(x.m) + ' | دندان ' + k + ' | #pk2:' + k }); });
    r.lines = base;
  } catch (e) { console.error('pk2 finSuggest', e && e.message); }
  /* pk4: accounting: one line per typed prosthesis session of the day (replaces the old impression / delivery / try-in lines of that day) */
  pk4: try { const o = await getRow(db, req.id); if (!o) break pk4; const pr = parse(o.pros, null); const day = isDay(req.day) ? req.day : tehranDay();
    const S = (pr && Array.isArray(pr.sess) ? pr.sess : []).filter(s => s && s.ty && PK4_TY[s.ty] && tehranDay(s.at) === day); if (!S.length) break pk4;
    const old = new Set(['قالبگیری پایه', 'قالبگیری پوینتیک', 'قالبگیری مجدد پایه', 'قالبگیری مجدد پوینتیک', 'تحویل پایه', 'تحویل پوینتیک', 'تحویل مجدد پایه', 'تحویل مجدد پوینتیک', 'امتحان رزین', 'امتحان رزین اباتمنت']);
    const lines = (r.lines || []).filter(l => !old.has(l.name) && !/#pk4/.test(String(l.why || '')));
    const pe = (await db.prepare('SELECT id, name, kind FROM fin_payee WHERE active=1').all()).results, s0 = await settings(db), h = (parse(o.data, {}) || {}).h || {};
    const payee = n => { const k = normN(n); return k ? pe.find(p => normN(p.name) === k || (k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name))))) : null; };
    const clinic = pe.find(p => p.kind === 'clinic'), docDef = payee(s0.prosDoc) || payee(h.doc) || null;
    for (const s of S) { const who = payee(s.by) || docDef, pt = s.pt || {}, na = Object.values(pt).filter(v => v === 'a').length, np = Object.values(pt).filter(v => v === 'p').length, N = PK4_SVC[s.ty] || [], tag = '#pk4:' + (s.amt ? 'amt=' + s.amt : s.redo ? 'amt=0' : 'cat');
      const why = PK4_TY[s.ty] + (Object.keys(pt).length ? ' | ' + pk4Roles(pt) : '') + (s.redo ? ' | مجدد' : '') + (s.cem ? ' | چسب ' + (PK4_CEM[s.cem] || s.cem) : '') + ' | ' + tag;
      const first = (pr.sess || []).find(z => z && z.ty === s.ty && !z.redo), init = first ? (payee(first.by) || docDef) : null;
      const push = async (name, qty, rule) => { if (!qty) return; const sv = await pk4Svc(db, name, 'p', rule); const l = { svc: sv.id, name: sv.name, qty, payee: who ? who.id : '', why }; if (rule === 'clinic') l.init = (init || who || clinic || {}).id || ''; if (s.amt) { l.price = Math.round(s.amt / qty); l.amtFix = s.amt; } if (s.redo && !(s.re2 && s.amt)) { l.price = 0; l.amtFix = 0; l.fee0 = 1; } lines.push(l); };
      if (s.ty === 'impr' || s.ty === 'deliv' || s.ty === 'deliv2') { if (s.amt) await push(N[0], Math.max(1, na) , 'doctor'); else { await push(s.redo ? N[2] : N[0], Math.max(1, na), s.redo ? 'clinic' : 'doctor'); await push(s.redo ? N[3] : N[1], np, s.redo ? 'clinic' : 'doctor'); } }
      else await push(N[0], 1, 'doctor'); }
    r.lines = lines;
  } catch (e) { console.error('pk4 finSuggest', e && e.message); }
  return r;
}
/* manager report: work per assistant per section (units), and the failures with their re-implant dates */
MR_KINDS.push('asst');
MR.asst = async (db, q) => {
  const a = tehStart(q.from), b = tehStart(addDays(1, q.to));
  const rows = (await db.prepare(`SELECT id, surg, pros FROM plans WHERE surg IS NOT NULL OR pros IS NOT NULL`).all()).results, A = {}, F = { open: 0, due: 0, re: 0, wait: 0 };
  rows.forEach(o => { const sg = parse(o.surg, null) || {}, pr = parse(o.pros, null);
    (sg.sessions || []).forEach(ses => { const at = ses.savedAt || ses.at || ''; if (!(at >= a && at < b)) return; const S = ses.s || {};
      Object.keys(S).forEach(id => { if (P5_SOLO.includes(id)) return; const w = p5Who(ses, id); if (!w) return; Object.entries(w).forEach(([name, keys]) => { if (!keys.length) return; const k = name + '|' + id, x = A[k] || (A[k] = { by: name, sec: id, n: 0, ses: 0, pl: new Set() }); x.n += keys.length; x.ses++; x.pl.add(o.id); }); }); });
    ((pr && pr.fails) || []).forEach(f => { if (!f.cont) return; if (f.end) F.re++; else if (f.removed) F.due++; else F.wait++; });
    if (pr && pr.stage === 'fail') F.open++; });
  return { rows: Object.values(A).map(x => ({ by: x.by, sec: x.sec, n: x.n, ses: x.ses, pl: x.pl.size })), fails: F };
};