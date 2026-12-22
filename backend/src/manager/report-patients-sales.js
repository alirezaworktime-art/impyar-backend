/* ---------- mgr2: management reports (manager only; counts and sums, no patient names) ---------- */
const MR_KINDS = ['funnel', 'conv', 'lost', 'times', 'monthly', 'svc', 'rev', 'paym', 'ar', 'chq', 'refund', 'settle', 'pl', 'svcrev', 'disc', 'imp', 'fail', 'prost', 'prosnow', 'lab', 'rpr', 'appt', 'heat', 'task', 'perf', 'att', 'asst']; /* asst: pa5 */
const MR_NONE = ['ar', 'prosnow'];
const MR_HM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hour12: false });
const mrDay = iso => (iso ? tehranDay(iso) : '');
const mrIn = (d, q) => !!d && d >= q.from && d <= q.to;
const mrDays = (a, b) => { const x = Date.parse(a), y = Date.parse(b); return Number.isFinite(x) && Number.isFinite(y) && y >= x ? (y - x) / 864e5 : null; };
const mrStat = a => { const v = a.filter(x => x !== null && Number.isFinite(x)).sort((x, y) => x - y), n = v.length; if (!n) return { n: 0, avg: null, med: null, min: null, max: null };
  const r = x => Math.round(x * 10) / 10; return { n, avg: r(v.reduce((s, x) => s + x, 0) / n), med: r(n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2), min: r(v[0]), max: r(v[n - 1]) }; };
const mrSelN = v => { if (!v || !v.sel) return 0; const s = v.sel; return Array.isArray(s) ? s.filter(Boolean).length : Object.values(s).filter(Boolean).length; };
const mrAge = a => { const n = Number(String(a || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))); if (!n || n < 1 || n > 120) return 'نامشخص'; if (n < 30) return 'زیر ۳۰'; if (n >= 70) return '۷۰ و بالاتر'; const b = Math.floor(n / 10) * 10; return String(b).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]) + ' تا ' + String(b + 9).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]); };
const MR_BR = { ir: 'ایرانی', ko: 'کره‌ای', it: 'ایتالیایی', sw: 'سوئیسی', rt: 'Root' };
/* one pass over the plans: the fields the reports need (patient names, phones and national ids are not carried) */
async function loadReportPlans(db) {
  const [pl, ev] = await db.batch([
    db.prepare('SELECT id, status, createdAt, doneAt, consultAt, total, queue, surgN, settle, data, surg, pros, lost FROM plans'),
    db.prepare(`SELECT plan, kind, MIN(at) at, user FROM events WHERE kind IN ('confirm','toConsult') AND undone=0 GROUP BY plan, kind`)]);
  const EV = {}; for (const e of ev.results) { const x = EV[e.plan] || (EV[e.plan] = {}); x[e.kind] = e.at; if (e.kind === 'confirm') x.cby = e.user || ''; }
  return pl.results.map((o, i) => {
    const d = parse(o.data, {}) || {}, h = d.h || {}, sg = parse(o.surg, null) || {}, pr = parse(o.pros, null), lost = parse(o.lost, null), e = EV[o.id] || {};
    const conf = (o.status === 'confirmed' || o.status === 'modified') && !(String(o.id).startsWith('arc-') && !d.fx4c); /* fix6b A6 */
    const ses = (sg.sessions || []).map(s => ({ at: s.savedAt || '', by: s.by || '', imp: Object.values(s.imp || {}).filter(m => m && m.b).map(m => ({ b: m.b, sys: m.sys || '', d: m.d || '', l: m.l || '' })) }));
    const plog = pr && Array.isArray(pr.log) ? pr.log : [], pdone = (plog.filter(x => x && x.k === 'done')[0] || {}).at || (pr && pr.stage === 'done' ? pr.at : '');
    const secs = {}; Object.entries(d.s || {}).forEach(([k, v]) => { const n = mrSelN(v); if (n || (v && v.on)) secs[k] = n; });
    return { i, id: o.id, st: o.status || '', c: o.createdAt || '', cd: mrDay(o.createdAt), conf, ca: conf ? (e.confirm || o.doneAt || '') : '', cons: o.consultAt || e.toConsult || '', cby: e.cby || '',
      doc: String(h.doc || '').trim(), asst: String(h.asst || '').trim(), city: String(h.city || '').trim(), ref: String(h.ref || '').trim(), age: mrAge(h.age), brand: d.brand || '',
      t: Number(o.total) || 0, diff: Number(sg.diff) || 0, sn: Number(o.surgN) || 0, s1: (ses[0] || {}).at || '', sf: sg.finishedAt || '', ses, settle: o.settle || '', q: o.queue || '',
      pr, pdone, lost, secs, impPlan: secs.imp || 0 };
  });
}
function filterReportPlans(P, f) { const doc = String((f && f.doc) || '').trim(), br = String((f && f.brand) || ''); return P.filter(p => (!doc || p.doc === doc) && (!br || p.brand === br)); }
const mrAdd = (A, k, o) => { const x = A[k] || (A[k] = { k }); Object.keys(o).forEach(f => { x[f] = (x[f] || 0) + (Number(o[f]) || 0); }); return x; };
const MR = {};
/* ---- patients and sales ---- */
MR.funnel = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f).filter(p => mrIn(p.cd, q));
  const S = [['recv', 'پذیرش', () => true], ['plan', 'طرح پزشک', p => p.st !== 'queued'], ['conf', 'تأیید بیمار', p => p.conf], ['surg', 'جراحی (جلسه‌ی اول)', p => p.sn > 0], ['sfin', 'پایان جراحی', p => !!p.sf], ['pros', 'شروع پروتز', p => !!(p.pr && p.pr.stage)], ['pdone', 'تحویل پروتز', p => !!p.pdone]];
  const rows = S.map(([k, l, fn]) => ({ k, l, n: P.filter(fn).length }));
  const D = {}; P.forEach(p => { const x = D[p.doc] || (D[p.doc] = { doc: p.doc }); S.forEach(([k, , fn]) => { x[k] = (x[k] || 0) + (fn(p) ? 1 : 0); }); });
  return { rows, byDoc: Object.values(D), steps: S.map(([k, l]) => [k, l]) };
};
MR.conv = async (db, q) => {
  const g = ['doc', 'ref', 'city', 'brand', 'age', 'cby', 'asst'].includes(q.p.g) ? q.p.g : 'doc';
  const P = filterReportPlans(await loadReportPlans(db), q.f).filter(p => mrIn(p.cd, q)), A = {};
  P.forEach(p => { const k = g === 'brand' ? (MR_BR[p.brand] || 'بدون برند / ارجاع') : (p[g] || 'نامشخص'); mrAdd(A, k, { recv: 1, plan: p.st !== 'queued' ? 1 : 0, conf: p.conf ? 1 : 0, val: p.conf ? p.t : 0, imp: p.conf ? p.impPlan : 0, surg: p.sn > 0 ? 1 : 0 }); });
  return { g, rows: Object.values(A) };
};
MR.lost = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f), A = {}, N = {};
  P.filter(p => p.lost && mrIn(mrDay(p.lost.at || p.lost.closed), q)).forEach(p => { const L = p.lost, k = L.cr || L.r || 'نامشخص', back = !['lost', 'undecided'].includes(p.q); mrAdd(A, k, { n: 1, val: p.t, back: back ? 1 : 0, closed: p.q === 'lost' ? 1 : 0, wait: p.q === 'undecided' ? 1 : 0, bval: back ? p.t : 0 }); });
  P.filter(p => p.q === 'undecided').forEach(p => { const k = (p.lost && p.lost.r) || 'نامشخص'; mrAdd(N, k, { n: 1, val: p.t }); });
  return { rows: Object.values(A), now: Object.values(N) };
};
MR.times = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f).filter(p => mrIn(p.cd, q));
  const M = [['c_cons', 'پذیرش تا طرح پزشک', p => [p.c, p.cons]], ['cons_ca', 'طرح پزشک تا تأیید بیمار', p => [p.cons, p.ca]], ['c_ca', 'پذیرش تا تأیید بیمار', p => [p.c, p.ca]], ['ca_s1', 'تأیید تا جراحی اول', p => [p.ca, p.s1]],
    ['s1_sf', 'جراحی اول تا پایان جراحی', p => [p.s1, p.sf]], ['sf_pd', 'پایان جراحی تا تحویل پروتز', p => [p.sf, p.pdone]], ['c_pd', 'پذیرش تا تحویل پروتز', p => [p.c, p.pdone]]];
  const val = (p, fn) => { const [a, b] = fn(p); return a && b ? mrDays(a, b) : null; };
  const rows = M.map(([k, l, fn]) => Object.assign({ k, l }, mrStat(P.map(p => val(p, fn)))));
  const D = {}; P.forEach(p => { (D[p.doc] || (D[p.doc] = [])).push(p); });
  const byDoc = Object.entries(D).map(([doc, L]) => { const x = { doc, n: L.length }; M.forEach(([k, , fn]) => { x[k] = mrStat(L.map(p => val(p, fn))).avg; }); return x; });
  return { rows, byDoc, metrics: M.map(([k, l]) => [k, l]) };
};
MR.monthly = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f), A = {}, ids = new Set(P.map(p => p.id)), all = !q.f || (!q.f.doc && !q.f.brand);
  P.forEach(p => { if (mrIn(p.cd, q)) mrAdd(A, p.cd, { recv: 1 }); const cd = mrDay(p.ca); if (p.conf && mrIn(cd, q)) mrAdd(A, cd, { conf: 1, val: p.t });
    p.ses.forEach((s, j) => { const d = mrDay(s.at); if (mrIn(d, q)) mrAdd(A, d, { ses: 1, first: j ? 0 : 1, imp: s.imp.length }); }); if (mrIn(mrDay(p.pdone), q)) mrAdd(A, mrDay(p.pdone), { pdone: 1 }); });
  const py = await db.prepare(`SELECT plan, kind, amount, due, at FROM pays WHERE st='ok' AND kind<>'arc' AND ((kind<>'chq' AND at>=? AND at<?) OR (kind='chq' AND due>=? AND due<=?))`).bind(tehStart(q.from), tehStart(addDays(1, q.to)), q.from, q.to).all();
  py.results.forEach(x => { if (!all && !ids.has(x.plan)) return; mrAdd(A, x.kind === 'chq' ? x.due : mrDay(x.at), { got: Number(x.amount) || 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })) };
};
MR.svc = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f).filter(p => p.conf && mrIn(mrDay(p.ca), q)), A = {};
  P.forEach(p => Object.entries(p.secs).forEach(([k, n]) => mrAdd(A, k, { plans: 1, teeth: n })));
  return { rows: Object.values(A).map(x => Object.assign(x, { l: EV_SEC[x.k] || x.k })), plans: P.length };
};