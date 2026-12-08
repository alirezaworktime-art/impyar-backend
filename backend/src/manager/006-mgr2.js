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
async function mrPlans(db) {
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
function mrFilt(P, f) { const doc = String((f && f.doc) || '').trim(), br = String((f && f.brand) || ''); return P.filter(p => (!doc || p.doc === doc) && (!br || p.brand === br)); }
const mrAdd = (A, k, o) => { const x = A[k] || (A[k] = { k }); Object.keys(o).forEach(f => { x[f] = (x[f] || 0) + (Number(o[f]) || 0); }); return x; };
const MR = {};
/* ---- patients and sales ---- */
MR.funnel = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f).filter(p => mrIn(p.cd, q));
  const S = [['recv', 'پذیرش', () => true], ['plan', 'طرح پزشک', p => p.st !== 'queued'], ['conf', 'تأیید بیمار', p => p.conf], ['surg', 'جراحی (جلسه‌ی اول)', p => p.sn > 0], ['sfin', 'پایان جراحی', p => !!p.sf], ['pros', 'شروع پروتز', p => !!(p.pr && p.pr.stage)], ['pdone', 'تحویل پروتز', p => !!p.pdone]];
  const rows = S.map(([k, l, fn]) => ({ k, l, n: P.filter(fn).length }));
  const D = {}; P.forEach(p => { const x = D[p.doc] || (D[p.doc] = { doc: p.doc }); S.forEach(([k, , fn]) => { x[k] = (x[k] || 0) + (fn(p) ? 1 : 0); }); });
  return { rows, byDoc: Object.values(D), steps: S.map(([k, l]) => [k, l]) };
};
MR.conv = async (db, q) => {
  const g = ['doc', 'ref', 'city', 'brand', 'age', 'cby', 'asst'].includes(q.p.g) ? q.p.g : 'doc';
  const P = mrFilt(await mrPlans(db), q.f).filter(p => mrIn(p.cd, q)), A = {};
  P.forEach(p => { const k = g === 'brand' ? (MR_BR[p.brand] || 'بدون برند / ارجاع') : (p[g] || 'نامشخص'); mrAdd(A, k, { recv: 1, plan: p.st !== 'queued' ? 1 : 0, conf: p.conf ? 1 : 0, val: p.conf ? p.t : 0, imp: p.conf ? p.impPlan : 0, surg: p.sn > 0 ? 1 : 0 }); });
  return { g, rows: Object.values(A) };
};
MR.lost = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f), A = {}, N = {};
  P.filter(p => p.lost && mrIn(mrDay(p.lost.at || p.lost.closed), q)).forEach(p => { const L = p.lost, k = L.cr || L.r || 'نامشخص', back = !['lost', 'undecided'].includes(p.q); mrAdd(A, k, { n: 1, val: p.t, back: back ? 1 : 0, closed: p.q === 'lost' ? 1 : 0, wait: p.q === 'undecided' ? 1 : 0, bval: back ? p.t : 0 }); });
  P.filter(p => p.q === 'undecided').forEach(p => { const k = (p.lost && p.lost.r) || 'نامشخص'; mrAdd(N, k, { n: 1, val: p.t }); });
  return { rows: Object.values(A), now: Object.values(N) };
};
MR.times = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f).filter(p => mrIn(p.cd, q));
  const M = [['c_cons', 'پذیرش تا طرح پزشک', p => [p.c, p.cons]], ['cons_ca', 'طرح پزشک تا تأیید بیمار', p => [p.cons, p.ca]], ['c_ca', 'پذیرش تا تأیید بیمار', p => [p.c, p.ca]], ['ca_s1', 'تأیید تا جراحی اول', p => [p.ca, p.s1]],
    ['s1_sf', 'جراحی اول تا پایان جراحی', p => [p.s1, p.sf]], ['sf_pd', 'پایان جراحی تا تحویل پروتز', p => [p.sf, p.pdone]], ['c_pd', 'پذیرش تا تحویل پروتز', p => [p.c, p.pdone]]];
  const val = (p, fn) => { const [a, b] = fn(p); return a && b ? mrDays(a, b) : null; };
  const rows = M.map(([k, l, fn]) => Object.assign({ k, l }, mrStat(P.map(p => val(p, fn)))));
  const D = {}; P.forEach(p => { (D[p.doc] || (D[p.doc] = [])).push(p); });
  const byDoc = Object.entries(D).map(([doc, L]) => { const x = { doc, n: L.length }; M.forEach(([k, , fn]) => { x[k] = mrStat(L.map(p => val(p, fn))).avg; }); return x; });
  return { rows, byDoc, metrics: M.map(([k, l]) => [k, l]) };
};
MR.monthly = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f), A = {}, ids = new Set(P.map(p => p.id)), all = !q.f || (!q.f.doc && !q.f.brand);
  P.forEach(p => { if (mrIn(p.cd, q)) mrAdd(A, p.cd, { recv: 1 }); const cd = mrDay(p.ca); if (p.conf && mrIn(cd, q)) mrAdd(A, cd, { conf: 1, val: p.t });
    p.ses.forEach((s, j) => { const d = mrDay(s.at); if (mrIn(d, q)) mrAdd(A, d, { ses: 1, first: j ? 0 : 1, imp: s.imp.length }); }); if (mrIn(mrDay(p.pdone), q)) mrAdd(A, mrDay(p.pdone), { pdone: 1 }); });
  const py = await db.prepare(`SELECT plan, kind, amount, due, at FROM pays WHERE st='ok' AND kind<>'arc' AND ((kind<>'chq' AND at>=? AND at<?) OR (kind='chq' AND due>=? AND due<=?))`).bind(tehStart(q.from), tehStart(addDays(1, q.to)), q.from, q.to).all();
  py.results.forEach(x => { if (!all && !ids.has(x.plan)) return; mrAdd(A, x.kind === 'chq' ? x.due : mrDay(x.at), { got: Number(x.amount) || 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })) };
};
MR.svc = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f).filter(p => p.conf && mrIn(mrDay(p.ca), q)), A = {};
  P.forEach(p => Object.entries(p.secs).forEach(([k, n]) => mrAdd(A, k, { plans: 1, teeth: n })));
  return { rows: Object.values(A).map(x => Object.assign(x, { l: EV_SEC[x.k] || x.k })), plans: P.length };
};
/* ---- money ---- */
async function mrPays(db, q) {
  return (await db.prepare(`SELECT plan, kind, part, amount, due, st, at, pos FROM pays WHERE st<>'del' AND kind<>'arc' AND ((kind<>'chq' AND at>=? AND at<?) OR (kind='chq' AND due>=? AND due<=?))`).bind(tehStart(q.from), tehStart(addDays(1, q.to)), q.from, q.to).all()).results;
}
MR.rev = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f), ids = new Set(P.map(p => p.id)), all = !q.f || (!q.f.doc && !q.f.brand), A = {};
  P.forEach(p => { const d = mrDay(p.ca); if (p.conf && mrIn(d, q)) mrAdd(A, d, { val: p.t, conf: 1 }); });
  (await mrPays(db, q)).forEach(x => { if (!all && !ids.has(x.plan)) return; const v = Number(x.amount) || 0, d = x.kind === 'chq' ? x.due : mrDay(x.at);
    if (x.kind === 'chq') mrAdd(A, d, x.st === 'ok' ? { chq: v } : x.st === 'bounce' ? { bounce: v } : { chqw: v }); else if (x.st === 'ok') mrAdd(A, d, x.kind === 'card' ? { card: v } : { cash: v }); });
  const rf = await db.prepare(`SELECT plan, amount, paidAt FROM refunds WHERE st='paid' AND paidAt>=? AND paidAt<?`).bind(tehStart(q.from), tehStart(addDays(1, q.to))).all();
  rf.results.forEach(x => { if (!all && !ids.has(x.plan)) return; mrAdd(A, mrDay(x.paidAt), { ref: Number(x.amount) || 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })) };
};
MR.paym = async (db, q) => {
  await posInit(db); const T = {}; (await db.prepare(`SELECT id, name FROM fin_bank WHERE kind='pos'`).all()).results.forEach(b => { T[b.id] = b.name; });
  const L = (await mrPays(db, q)).filter(x => x.st === 'ok'), K = {}, TM = {}, PT = {};
  L.forEach(x => { const v = Number(x.amount) || 0; mrAdd(K, x.kind, { n: 1, sum: v }); if (x.kind === 'card') mrAdd(TM, x.pos ? (T[x.pos] || 'کارتخوان حذف‌شده') : 'بدون کارتخوان', { n: 1, sum: v }); mrAdd(PT, x.part === 'p' ? 'پروتز' : x.part === 's' ? 'جراحی' : 'سایر', { n: 1, sum: v }); });
  return { kinds: Object.values(K), pos: Object.values(TM), parts: Object.values(PT) };
};
MR.ar = async (db, q) => { /* fx5: same balance as debtors (fx4Lists) */
  const P = mrFilt(await mrPlans(db), q.f).filter(p => p.conf), td = tehranDay(), M = {}; P.forEach(p => { M[p.id] = p; });
  const { debt } = await fx4Lists(db, 'manager');
  const B = [['0', 'تا ۳۰ روز', 30], ['1', '۳۱ تا ۹۰ روز', 90], ['2', '۹۱ تا ۱۸۰ روز', 180], ['3', '۱۸۱ تا ۳۶۵ روز', 365], ['4', 'بیش از یک سال', 1e9]], A = {}, D = {};
  debt.forEach(x => { const p = M[x.id]; if (!p) return; const owe = x.rest, age = mrDays(p.ca || p.c, new Date().toISOString()) || 0, b = B.find(y => age <= y[2]);
    mrAdd(A, b[0], { n: 1, owe, chq: x.wait || 0, tot: x.total }); mrAdd(D, p.doc || 'نامشخص', { n: 1, owe }); });
  return { rows: B.map(([k, l]) => Object.assign({ k, l, n: 0, owe: 0, chq: 0, tot: 0 }, A[k] || {}, { l })), byDoc: Object.values(D), today: td };
};
MR.chq = async (db, q) => {
  const td = tehranDay(), L = (await mrPays(db, q)).filter(x => x.kind === 'chq'), A = {};
  L.forEach(x => { const v = Number(x.amount) || 0, s = x.st === 'ok' ? 'ok' : x.st === 'bounce' ? 'bounce' : 'wait'; mrAdd(A, x.due, { n: 1, sum: v, [s + 'n']: 1, [s]: v, latn: s === 'wait' && x.due < td ? 1 : 0, lat: s === 'wait' && x.due < td ? v : 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })), today: td };
};
MR.refund = async (db, q) => {
  const r = (await db.prepare(`SELECT amount, st, at, paidAt, method FROM refunds WHERE at>=? AND at<?`).bind(tehStart(q.from), tehStart(addDays(1, q.to))).all()).results, A = {}, M = {}, ML = { cash: 'نقد', card: 'کارت', bank: 'واریز به حساب' };
  r.forEach(x => { const v = Number(x.amount) || 0, pd = x.st === 'paid'; mrAdd(A, mrDay(x.at), { n: 1, sum: v, paid: pd ? v : 0, paidn: pd ? 1 : 0, open: x.st === 'open' ? v : 0, openn: x.st === 'open' ? 1 : 0, days: pd ? (mrDays(x.at, x.paidAt) || 0) : 0 });
    if (pd) mrAdd(M, ML[x.method] || x.method || 'نامشخص', { n: 1, sum: v }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })), methods: Object.values(M) };
};
MR.settle = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f).filter(p => p.sf && mrIn(mrDay(p.sf), q)), D = {};
  const T = { fin: P.length, up: 0, upv: 0, dn: 0, dnv: 0, pend: 0, pendv: 0, same: 0 };
  P.forEach(p => { const x = D[p.doc] || (D[p.doc] = { doc: p.doc || 'نامشخص', fin: 0, up: 0, upv: 0, dn: 0, dnv: 0, pend: 0 }); x.fin++;
    if (p.diff > 0) { T.up++; T.upv += p.diff; x.up++; x.upv += p.diff; } else if (p.diff < 0) { T.dn++; T.dnv += -p.diff; x.dn++; x.dnv += -p.diff; } else T.same++;
    if (p.settle === 'pending') { T.pend++; T.pendv += p.diff; x.pend++; } });
  return { tot: T, byDoc: Object.values(D) };
};
MR.pl = async (db, q) => {
  const A = {}, C = {};
  (await mrPays(db, q)).forEach(x => { if (x.st !== 'ok') return; mrAdd(A, x.kind === 'chq' ? x.due : mrDay(x.at), { got: Number(x.amount) || 0 }); });
  (await db.prepare(`SELECT amount, paidAt FROM refunds WHERE st='paid' AND paidAt>=? AND paidAt<?`).bind(tehStart(q.from), tehStart(addDays(1, q.to))).all()).results.forEach(x => mrAdd(A, mrDay(x.paidAt), { ref: Number(x.amount) || 0 }));
  (await db.prepare(`SELECT day, cat, amount FROM exp WHERE del=0 AND day>=? AND day<=?`).bind(q.from, q.to).all()).results.forEach(x => { const v = Number(x.amount) || 0; mrAdd(A, x.day, { exp: v, ['e_' + x.cat]: v }); mrAdd(C, x.cat, { sum: v, n: 1 }); });
  try { (await db.prepare(`SELECT day, val FROM inv_moves WHERE type='use' AND day>=? AND day<=?`).bind(q.from, q.to).all()).results.forEach(x => mrAdd(A, x.day, { mat: Math.abs(Number(x.val) || 0) })); } catch (e) { }
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })), cats: Object.values(C) };
};
async function mrInv(db, q) {
  await finInit(db); return (await db.prepare(`SELECT day, lines, total, discC, discD, parts, net, fees FROM fin_inv WHERE st<>'void' AND day>=? AND day<=?`).bind(q.from, q.to).all()).results;
}
MR.svcrev = async (db, q) => {
  const S = {}, D = {};
  (await mrInv(db, q)).forEach(x => (parse(x.lines, []) || []).forEach(l => { const amt = Number(l.amt) || 0, fee = Number(l.feeNet != null ? l.feeNet : l.fee) || 0;
    mrAdd(S, l.name || l.svc || 'نامشخص', { qty: Number(l.qty) || 0, amt, fee, n: 1 }); mrAdd(D, l.pname || 'کلینیک', { qty: Number(l.qty) || 0, amt, fee, n: 1 }); }));
  return { rows: Object.values(S), byDoc: Object.values(D) };
};
MR.disc = async (db, q) => {
  const A = {}; (await mrInv(db, q)).forEach(x => mrAdd(A, x.day, { n: 1, total: x.total, discC: x.discC, discD: x.discD, parts: x.parts, net: x.net, fees: x.fees, dn: (Number(x.discC) || 0) + (Number(x.discD) || 0) ? 1 : 0 }));
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })) };
};
/* ---- treatment and quality ---- */
MR.imp = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f), rows = [];
  P.forEach(p => p.ses.forEach(s => { const d = mrDay(s.at); if (mrIn(d, q)) rows.push({ day: d, pid: p.i, doc: s.by || p.doc || '', imp: s.imp.map(m => [m.b, m.sys, m.d, m.l]) }); }));
  return { rows };
};
MR.fail = async (db, q) => {
  const r = await invReport(db, { kind: 'fail', from: q.from, to: q.to, f: q.f && q.f.doc ? { doc: q.f.doc } : {}, p: {} }, 'manager'); if (!r || r.ok === false) return r;
  return { rows: (r.rows || []).map(x => ({ day: x.day, b: x.b, sys: x.sys, d: x.d, l: x.l, doc: x.doc, supName: x.supName || '', failed: x.failed ? 1 : 0, ttf: x.ttf == null ? null : x.ttf })), placed: r.placed, failed: r.failed, rate: r.rate };
};
MR.prost = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f).filter(p => p.pr && Array.isArray(p.pr.log)), S = {}, T = {}, R = {};
  P.forEach(p => { const L = p.pr.log.filter(x => x && x.k && x.at), ty = PR2_TYPES.includes(p.pr.type) ? p.pr.type : 'fix', runs = [];
    L.forEach(x => { if (!runs.length || runs[runs.length - 1].k !== x.k) runs.push({ k: x.k, at: x.at }); });
    let act = false; runs.forEach((r, i) => { if (!mrIn(mrDay(r.at), q)) return; act = true; const nx = runs[i + 1]; if (!nx || ['done', 'fail', 'pause'].includes(r.k)) return; const d = mrDays(r.at, nx.at); if (d !== null) (S[r.k] || (S[r.k] = [])).push(d); });
    if (act) Object.entries(p.pr.redo || {}).forEach(([k, n]) => mrAdd(R, k, { n: Number(n) || 0, pl: 1 }));
    if (p.pdone && mrIn(mrDay(p.pdone), q)) (T[ty] || (T[ty] = [])).push(runs[0] ? mrDays(runs[0].at, p.pdone) : null); });
  return { stages: Object.entries(S).map(([k, a]) => Object.assign({ k, l: EV_PR[k] || k }, mrStat(a))), types: Object.entries(T).map(([k, a]) => Object.assign({ k, l: PR2_TL[k] || k }, mrStat(a))), redo: Object.values(R).map(x => Object.assign(x, { l: EV_PR[x.k] || x.k })) };
};
MR.prosnow = async (db, q) => {
  const ALL = mrFilt(await mrPlans(db), q.f), P = ALL.filter(p => p.pr && p.pr.stage && p.pr.stage !== 'done'), A = {}, now = new Date().toISOString();
  P.forEach(p => { const d = mrDays(p.pr.at || '', now), ty = PR2_TYPES.includes(p.pr.type) ? p.pr.type : 'fix'; mrAdd(A, p.pr.stage, { n: 1, days: d || 0, d30: d > 30 ? 1 : 0, d60: d > 60 ? 1 : 0, d90: d > 90 ? 1 : 0, ['t_' + ty]: 1 }); });
  const open = ALL.filter(p => p.pr && p.pr.stage === 'done' && p.pr.repair).length;
  return { rows: Object.values(A).map(x => Object.assign(x, { l: EV_PR[x.k] || x.k, avg: x.n ? Math.round(x.days / x.n * 10) / 10 : null })), types: PR2_TL, repairOpen: open };
};
MR.lab = async (db, q) => {
  const L = (await db.prepare(`SELECT plan, st, data, due, created, upd, log FROM labs WHERE created>=? AND created<?`).bind(tehStart(q.from), tehStart(addDays(1, q.to))).all()).results, td = tehranDay(), A = {}, ta = [], K = {};
  L.forEach(l => { const lg = parse(l.log, []) || [], d = parse(l.data, {}) || {}, rd = (lg.find(x => x && (x.st === 'ready' || x.k === 'ready')) || {}).at || (l.st === 'done' ? l.upd : ''), redo = lg.filter(x => x && (x.st === 'redo' || x.k === 'redo')).length || (Number(d.redo) || 0);
    const t = rd ? mrDays(l.created, rd) : null; if (t !== null) ta.push(t); const ontime = rd && l.due ? (mrDay(rd) <= l.due ? 1 : 0) : 0, late = !['ready', 'done', 'cancel'].includes(l.st) && l.due && l.due < td ? 1 : 0;
    mrAdd(A, mrDay(l.created), { n: 1, done: l.st === 'done' ? 1 : 0, cancel: l.st === 'cancel' ? 1 : 0, open: ['done', 'cancel'].includes(l.st) ? 0 : 1, ready: rd ? 1 : 0, ontime, redo: redo ? 1 : 0, redon: redo, late, tsum: t || 0, tn: t !== null ? 1 : 0 });
    mrAdd(K, d.type || d.kind || d.mat || 'نامشخص', { n: 1, redo: redo ? 1 : 0, tsum: t || 0, tn: t !== null ? 1 : 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })), turn: mrStat(ta), kinds: Object.values(K) };
};
MR.rpr = async (db, q) => {
  const P = mrFilt(await mrPlans(db), q.f).filter(p => p.pr), A = {}, now = new Date().toISOString();
  P.forEach(p => { const L = [].concat(p.pr.repairs || [], p.pr.repair ? [p.pr.repair] : []); L.forEach(r => { if (!mrIn(mrDay(r.at), q)) return; const k = PR2_REP[r.kind] || r.kind || 'نامشخص', fixed = r.res === 'fixed', lab = !!r.lab, open = !r.end;
    mrAdd(A, k, { n: 1, fixed: fixed ? 1 : 0, lab: lab ? 1 : 0, open: open ? 1 : 0, rd: r.end ? (mrDays(r.at, r.end) || 0) : 0, rn: r.end ? 1 : 0, sd: p.pdone ? (mrDays(p.pdone, r.at) || 0) : 0, sn: p.pdone ? 1 : 0 }); void now; }); });
  const del = P.filter(p => p.pdone && mrIn(mrDay(p.pdone), q)).length;
  return { rows: Object.values(A), delivered: del };
};
/* ---- appointments and staff ---- */
MR.appt = async (db, q) => {
  const r = (await db.prepare(`SELECT day, kind, doc, st, COUNT(*) n FROM appts WHERE day>=? AND day<=? GROUP BY day, kind, doc, st`).bind(q.from, q.to).all()).results;
  const doc = String((q.f && q.f.doc) || '').trim();
  return { rows: r.filter(x => !doc || String(x.doc || '').trim() === doc).map(x => ({ day: x.day, kind: x.kind || '', doc: String(x.doc || '').trim(), st: x.st || '', n: Number(x.n) || 0 })), kinds: EV_AK };
};
MR.heat = async (db, q) => {
  const r = (await db.prepare(`SELECT day, time, doc, COUNT(*) n FROM appts WHERE day>=? AND day<=? AND st<>'cancel' GROUP BY day, time, doc`).bind(q.from, q.to).all()).results, A = {}, doc = String((q.f && q.f.doc) || '').trim();
  r.forEach(x => { if (doc && String(x.doc || '').trim() !== doc) return; const wd = (new Date(x.day + 'T12:00:00Z').getUTCDay() + 1) % 7, hh = /^\d{2}:/.test(x.time || '') ? Number(x.time.slice(0, 2)) : -1; mrAdd(A, wd, { ['h' + hh]: Number(x.n) || 0, n: Number(x.n) || 0 }); });
  return { rows: Object.values(A) };
};
MR.task = async (db, q) => {
  const r = (await db.prepare(`SELECT kind, due, done, doneAt FROM tasks WHERE due>=? AND due<=?`).bind(q.from, q.to).all()).results, td = tehranDay(), A = {};
  r.forEach(x => { const dd = x.done ? mrDay(x.doneAt) : '', on = x.done && dd && dd <= x.due ? 1 : 0, late = x.done && dd && dd > x.due ? 1 : 0, lag = late ? mrDays(x.due + 'T12:00:00Z', x.doneAt) : 0;
    mrAdd(A, x.kind || '', { n: 1, done: x.done ? 1 : 0, on, late, lag: lag || 0, over: !x.done && x.due < td ? 1 : 0, open: !x.done && x.due >= td ? 1 : 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { l: EV_TK[x.k] || ({ check: 'چکاپ', cont: 'ادامه‌ی جراحی' })[x.k] || x.k })) };
};
MR.perf = async (db, q) => {
  const a = tehStart(q.from), b = tehStart(addDays(1, q.to));
  const [au, ap] = await db.batch([db.prepare(`SELECT user, role, action, info FROM audit WHERE at>=? AND at<?`).bind(a, b), db.prepare(`SELECT by, st, COUNT(*) n FROM appts WHERE day>=? AND day<=? GROUP BY by, st`).bind(q.from, q.to)]);
  const A = {}, K = { queueAdd: 'recv', confirm: 'conf', payAdd: 'pay', apptSave: 'appt', taskDone: 'task', surgSave: 'surg', labNew: 'lab', toConsult: 'plan', save: 'save' };
  au.results.forEach(r => { const k = r.user || ('رمز مشترک ' + (ROLE_FA[r.role] || r.role)), x = A[k] || (A[k] = { k, role: ROLE_FA[r.role] || r.role, n: 0 }); x.n++; const c = K[r.action]; if (c) x[c] = (x[c] || 0) + 1;
    if (r.action === 'payAdd') { const s = parse(r.info, {}) || {}; x.paysum = (x.paysum || 0) + (Number(s.pay && s.pay.amount) || 0); } });
  ap.results.forEach(r => { const k = r.by || ''; if (!k || !A[k]) return; const x = A[k]; if (r.st === 'done') x.apd = (x.apd || 0) + Number(r.n); if (r.st === 'noshow') x.apn = (x.apn || 0) + Number(r.n); });
  return { rows: Object.values(A) };
};
MR.att = async (db, q) => {
  const r = (await db.prepare('SELECT uid, name, role, day, inAt, outAt FROM att WHERE day>=? AND day<=?').bind(q.from, q.to).all()).results, A = {};
  const mins = iso => { if (!iso) return null; const [h, m] = MR_HM.format(new Date(iso)).split(':').map(Number); return h * 60 + m; };
  r.forEach(x => { const k = x.uid || x.name, a = A[k] || (A[k] = { k, name: x.name || '', role: ROLE_FA[x.role] || x.role || '', days: 0, hrs: 0, noout: 0, ins: 0, inn: 0, outs: 0, outn: 0 }); a.days++;
    const i = mins(x.inAt), o = mins(x.outAt); if (i !== null) { a.ins += i; a.inn++; } if (o !== null) { a.outs += o; a.outn++; } else a.noout++;
    const d = x.inAt && x.outAt ? mrDays(x.inAt, x.outAt) : null; if (d !== null) a.hrs += d * 24; });
  return { rows: Object.values(A).map(a => ({ name: a.name, role: a.role, days: a.days, hrs: Math.round(a.hrs * 10) / 10, avg: a.days - a.noout ? Math.round(a.hrs / (a.days - a.noout) * 10) / 10 : null, noout: a.noout, inm: a.inn ? Math.round(a.ins / a.inn) : null, outm: a.outn ? Math.round(a.outs / a.outn) : null })) };
};
/* manager report: work per assistant per section (units), and the failures with their re-implant dates (pa5; moved from surgery/007-pa5.js) */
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
async function mgrReport(db, req) {
  const kind = MR_KINDS.includes(req.kind) ? req.kind : ''; if (!kind) return { ok: false, error: 'نوع گزارش نامعتبر است.' };
  const td = tehranDay(), to = isDay(req.to) ? req.to : td, from = MR_NONE.includes(kind) ? to : (isDay(req.from) ? req.from : addDays(-29, td));
  if (from > to) return { ok: false, error: 'تاریخ «از» بعد از «تا» است.' };
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 1830) return { ok: false, error: 'بازه‌ی گزارش حداکثر پنج سال است.' };
  const f = req.f && typeof req.f === 'object' ? { doc: tcut(req.f.doc, 80), brand: ['ir', 'ko', 'it', 'sw', 'rt'].includes(req.f.brand) ? req.f.brand : '' } : {};
  const p = req.p && typeof req.p === 'object' ? { g: tcut(req.p.g, 10) } : {};
  const r = await MR[kind](db, { from, to, f, p }); if (r && r.ok === false) return r;
  const docs = [...new Set((await db.prepare(`SELECT DISTINCT json_extract(data,'$.h.doc') d FROM plans WHERE status<>'queued'`).all()).results.map(x => String(x.d || '').trim()).filter(Boolean))].sort();
  return Object.assign({ ok: true, kind, from, to, today: td, docs }, r);
}