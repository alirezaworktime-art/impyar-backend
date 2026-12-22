/* ---------- pa5: assistant per tooth in surgery sessions; implant failure per abutment at uncovering or any prosthesis stage, with a future re-implant appointment ---------- */
const P5_SOLO = ['imp', 'ovd', 'aox', 'sub', 'pon']; /* pon: m11, pontics on the surgery day are the surgeon's */
/* units of a section = the selected keys (teeth, items, quadrants); ses.st[sec][key] = the assistant who did that unit */
const p5Units = s => { if (!s || typeof s !== 'object') return []; const on = v => Array.isArray(v) ? v : Object.keys(v || {}).filter(k => v[k]); return [...on(s.sel), ...on(s.isel)]; };
const p5CleanSt = st => { const out = {}; if (!st || typeof st !== 'object') return out; Object.keys(st).slice(0, 30).forEach(id => { const m = st[id]; if (!m || typeof m !== 'object' || P5_SOLO.includes(id)) return; const o = {}; Object.keys(m).slice(0, 64).forEach(k => { const v = tcut(m[k], 60); if (v) o[tcut(k, 12)] = v; }); if (Object.keys(o).length) out[id] = o; }); return out; };
/* who did each unit of a section: {name: [keys]} */
function groupSurgeryUnitsByAssistant(ses, id) {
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
  if (r && r.ok) { try { const n = await netRefundAgainstExtraCost(db, req.id, req.by || 'سیستم', 'surgery'); if (n.used) { r.settle = n.settle; r.fx7net = n.used; } } catch (e) { console.error('fix7d net', e && e.message); } }
  /* pl11: «فقط ایمپلنت» — no prosthesis stage, impression or lab tasks */
  try { if (r && r.ok !== false) await clearImplantOnlyProsthesis(db, req.id); } catch (e) { console.error('pl11 surg', e && e.message); }
  /* m45a: (3) a finished surgery whose cost is far from the plan leaves a line in the patient's history */
  try { if (r && r.ok && req && req.finish) { const o = await getRow(db, req.id), sg = o && parse(o.surg, null);
    if (sg && sg.finished) { const p = Number(sg.planned) || 0, a = Number(sg.actual) || 0;
      if (p > 0 && Math.abs(a - p) > Math.max(0.3 * p, 5e6)) await fx7Ev(db, o.id, 'surgAmt', 'اختلاف زیاد هزینه‌ی جراحی با طرح', 'طرح ' + p + ' تومان · انجام‌شده ' + a + ' تومان · اختلاف ' + (a - p), tcut(req.by || (req.session || {}).by, 60), req._role || 'surgery').run(); } } } catch (e) { console.error('m45a post', e && e.message); }
  /* m53a: the impression task waits while the surgery is not finished, and comes back when it is */
  try { if (r && r.ok && req && req.id) { if (r.finished === false) await holdImpressionTask(db, String(req.id)); else if (r.finished === true) await releaseImpressionTask(db, String(req.id)); } } catch (e) { console.error('m53a impr', e && e.message); }
  return r;
}
/* surgSave without the later layers: fix7b (A9 fixture check, A3 prosthesis stash, follow-ups) around the pa5 base */
async function surgSaveCore(db, req) {
  /* fix7b A9: brand, diameter and length of every fixture */
  const ses = req.session && typeof req.session === 'object' ? req.session : {}, imp = ses.imp && typeof ses.imp === 'object' ? ses.imp : {};
  const bad = Object.keys(imp).filter(k => { const m = imp[k] || {}; return !String(m.b == null ? '' : m.b).trim() || !String(m.d == null ? '' : m.d).trim() || !String(m.l == null ? '' : m.l).trim(); });
  if (bad.length) return { ok: false, error: 'برند، قطر و طول فیکسچر این دندان‌ها ثبت نشده: ' + bad.slice(0, 12).map(k => tcut(k, 4)).join('، ') };
  const id = String(req.id || ''), o = await getRow(db, id);
  const stash = o && o.queue === 'surgery' && req.finish ? await stashUnstagedProsthesis(db, o) : null;
  const before = o ? (await db.prepare("SELECT id, kind, due, info, created FROM tasks WHERE plan=? AND done=0 AND kind IN ('uncover','impr')").bind(id).all()).results : [];
  let r; try {
    /* pa5: assistant per tooth (ses.st) */
    if (req.session && typeof req.session === 'object') { req.session.st = p5CleanSt(req.session.st); if (!Object.keys(req.session.st).length) delete req.session.st; }
    r = await storeSurgerySession(db, req);
    if (r && r.ok !== false) await closeReimplantedFailures(db, req).catch(e => console.error('p5AfterSurg', e && e.message));
  } catch (e) { if (stash) await restoreStashedProsthesis(db, id, stash, false); throw e; }
  /* fix7b: after a saved session — Friday shift, no months-long delay of merged dates, no duplicate calls, «تعیین انکاوری» */
  if (stash) await restoreStashedProsthesis(db, id, stash, !!(r && r.ok !== false));
  if (r && r.ok !== false && o) await updateSurgeryFollowUps(db, o, req, before).catch(e => console.error('fix7b surg', e && e.message));
  return r;
}
/* closeReimplantedFailures: fix7c around closeReimplantedFailuresCore = the pa5 base. A3: re-implant after a partial failure — the tooth is back on the chart; a delivered case reopens at «ترمیم و جوش خوردن» */
async function closeReimplantedFailures(db, req) {
  const o0 = await getRow(db, req.id), p0 = o0 ? parse(o0.pros, null) : null;
  await closeReimplantedFailuresCore(db, req);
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
async function closeReimplantedFailuresCore(db, req) {
  const o = await getRow(db, req.id); if (!o || !o.pros) return;
  const pr = parse(o.pros, null); if (!pr || !Array.isArray(pr.fails)) return;
  const placed = new Set(Object.keys((req.session || {}).imp || {})); if (!placed.size) return;
  let ch = false; const now = nowIso();
  pr.fails.forEach(f => { if (f.cont && !f.end && (f.teeth || []).some(k => placed.has(k))) { f.end = now; f.res = 'reimp'; ch = true; } });
  if (!ch) return;
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind='book' AND info='reimp'`).bind(now, 'کاشت دوباره انجام شد', o.id), bump(db)]);
}