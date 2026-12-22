/* ---- m35 (owner, 2026-11-16): manager «گزارش پزشکان» — one list of every service done in the period, from
   (a) paper files (arc v6 lines, the doctor of each line) and (b) the visit bills (fin_inv: surgery sheet, prosthesis stages and «کار امروز» go there
   automatically; the accountant's own bills too). Each row: amount, discounts, doctor share from «تعرفه‌ی پزشکان», deduction and payable.
   Owner's rules: total discount → doctor share −50% of it; clinic-share discount → no effect; doctor-share discount → −100%.
   File-wide discounts are spread over the lines by amount (doctor-share part by doctor share). Op «drRep» / «drMap» / «drMapSave» of action m1Rep. ---- */
const M35_MAPK = 'm35:map';
const M35_KEYS = Object.keys(M1_ARC).concat(Object.keys(M1_ARC_NM));
async function loadDoctorServiceMap(db) { const m = parse(await kvGet(db, M35_MAPK), {}) || {}; const out = {}; for (const k of M35_KEYS) out[k] = typeof m[k] === 'string' && m[k] ? m[k] : (M1_ARC[k] || M1_ARC_NM[k]); return out; }
function doctorReportLineServices(l, MAP) { if (M1_ARC[l.k] || M1_ARC_NM[l.k]) { const n = Math.max(1, Number(l.n) || (Array.isArray(l.teeth) ? l.teeth.length : 0) || 1); return MAP[l.k] ? [[MAP[l.k], n]] : []; } return archiveLineServices(l); }
const parseDecimalOrZero = v => { const n = Number(String(v == null ? '' : v).replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; };
const calcPercentOrFixedShare = (p, base) => { if (!p || p.v === '' || p.v == null) return 0; const v = parseDecimalOrZero(normalizeDigitsAndTrim(String(p.v))); return p.m === 'p' ? Math.round(base * Math.min(100, v) / 100) : Math.round(v); };
/* spread an amount over parts by weight, exact to the toman */
function splitAmountByWeight(total, w) { const s = w.reduce((a, x) => a + x, 0); if (!total || !s) return w.map(() => 0); let left = total; return w.map((x, i) => { if (i === w.length - 1) return left; const v = Math.round(total * x / s); left -= v; return v; }); }
async function buildDoctorServiceRows(db, from, to) {
  const [sv, pe, fe, iv] = await db.batch([db.prepare('SELECT id, name, rule, cat, price FROM fin_svc'), db.prepare('SELECT id, name, kind FROM fin_payee'), db.prepare('SELECT svc, payee, amount FROM fin_fee'),
    db.prepare(`SELECT id, no, day, plan, pname, pfile, lines, total, discC, discD, note, by FROM fin_inv WHERE st='ok' AND day>=? AND day<=? ORDER BY day, no`).bind(from, to)]);
  const S = {}, SN = {}, P = {}, PN = {}, F = {}; sv.results.forEach(s => { S[s.id] = s; SN[normN(s.name)] = s; }); pe.results.forEach(p => { P[p.id] = p; if (p.kind !== 'clinic') PN[normN(p.name)] = p; }); fe.results.forEach(f => F[f.svc + '|' + f.payee] = Number(f.amount) || 0);
  const payeeLoose = n => { const k = normN(n); if (!k) return null; return PN[k] || Object.values(PN).find(p => k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name)))) || null; };
  const rows = [], skip = {}, MAP = await loadDoctorServiceMap(db);
  /* (a) paper files */
  const ar = await db.prepare(`SELECT id, name, data FROM plans WHERE id LIKE 'arc-%' AND data LIKE '%"v6":1%'`).all();
  for (const o of ar.results) { const d = parse(o.data, {}) || {}, a2 = d.arc || {}; if (!a2.v6 || !Array.isArray(a2.lines)) continue; const h = d.h || {};
    const all = a2.lines.filter(l => l && l.k !== 'ifail' && !(M2_AX[l.k] && a2.only === 'i'));
    const amtOf = l => Math.max(0, Number(l.amt) || 0), cost = all.reduce((a, l) => a + amtOf(l), 0);
    const anyDs = all.some(l => l.ds && ['c', 'd', 't'].some(k => calcPercentOrFixedShare(l.ds[k], amtOf(l))));
    /* file-wide: «تخفیف کلی سهم کلینیک» (gd) on what is left; old files: disc.c / disc.d of the whole file */
    const lineD = all.map(l => { const b = amtOf(l), ds = l.ds || {}; const D = Math.min(b, calcPercentOrFixedShare(ds.d, b)); let T = calcPercentOrFixedShare(ds.t, b), C; if (T) { T = Math.min(b, T); C = 0; } else { C = Math.min(b - D, calcPercentOrFixedShare(ds.c, b)); }
      /* the owner's split: «کل» counts half for the doctor; when «کل» and «سهم پزشک» are both typed, «کل» already holds the doctor part */
      const tOnly = T ? Math.max(0, T - D) : 0; return { b, c: C, d: D, t: tOnly, net: b - (T ? T : C + D) }; });
    if (!anyDs && a2.disc) { const dc = calcPercentOrFixedShare(a2.disc.c, cost), dd = calcPercentOrFixedShare(a2.disc.d, cost); const sc = splitAmountByWeight(Math.min(cost, dc), all.map(amtOf)); sc.forEach((v, i) => { lineD[i].c += v; lineD[i].net -= v; }); lineD.__dd = dd; }
    const gdAmt = a2.gd ? calcPercentOrFixedShare(a2.gd, lineD.reduce((a, x) => a + x.net, 0)) : 0;
    if (gdAmt) { const sg = splitAmountByWeight(Math.min(gdAmt, lineD.reduce((a, x) => a + x.net, 0)), lineD.map(x => x.net)); sg.forEach((v, i) => { lineD[i].c += v; lineD[i].net -= v; }); }
    const fileRows = [];
    all.forEach((l, li) => { if (!isDay(l.day) || l.day < from || l.day > to) return; const SV = doctorReportLineServices(l, MAP); if (!SV.length) { const kk = l.k + (l.ty ? ':' + l.ty : ''); skip[kk] = (skip[kk] || 0) + 1; return; }
      const qs = SV.map(x => Number(x[1]) || 0), LD = lineD[li], amts = splitAmountByWeight(LD.b, qs), cs = splitAmountByWeight(LD.c, qs), ts = splitAmountByWeight(LD.t, qs), ns = splitAmountByWeight(LD.net, qs);
      const p = payeeLoose(l.doc), dName = p ? p.name : (tcut(l.doc, 80) || '');
      SV.forEach(([name, q], j) => { const svc = SN[normN(name)]; if (!svc) { skip[name] = (skip[name] || 0) + 1; return; }
        const clinic = svc.rule === 'clinic' && name !== 'بستن هیلینگ';
        let fee = 0, note = ''; if (!clinic) { if (!p) note = /پزشک کلینیک/.test(dName) ? 'پزشک کلینیک (بدون سهم)' : 'پزشک در جدول پزشکان پیدا نشد'; else { const f = name === 'بستن هیلینگ' ? 160000 : (F[svc.id + '|' + p.id] || 0); if (f) fee = Math.round(f * q); else note = 'تعرفه‌ی سهم این پزشک ثبت نشده'; } }
        const r = { src: 'arc', day: l.day, plan: o.id, pat: o.name || h.name || '', file: h.pfile || h.file || '', svc: svc.name, qty: q, doc: dName, clinic: clinic ? 1 : 0, amt: amts[j], dC: cs[j], dD: 0, dT: ts[j], net: ns[j], fee, note, _dd: j === 0 ? LD.d : 0 };
        rows.push(r); fileRows.push(r); }); });
    /* doctor-share discounts: the line's own goes to that line's doctor; an old file-wide one is spread by doctor share */
    fileRows.forEach(r => { if (r._dd) { r.dD = r._dd; } delete r._dd; });
    if (lineD.__dd) { const sp = splitAmountByWeight(lineD.__dd, fileRows.map(r => r.fee)); fileRows.forEach((r, i) => { r.dD += sp[i]; r.net -= sp[i]; }); }
  }
  /* (b) visit bills */
  const plans = {}; for (const v of iv.results) { if (v.plan && !plans[v.plan]) plans[v.plan] = 1; }
  const gdOf = {}; for (const id of Object.keys(plans)) { try { const o = await getRow(db, id); if (o) { const g = getGlobalDiscount(parse(o.data, {}) || {}); if (g) gdOf[id] = g.w; } } catch (e) { } }
  for (const v of iv.results) { const L = (parse(v.lines, []) || []).filter(l => l && Number(l.qty) > 0); if (!L.length) continue;
    const tot = (typeof PK1_TAG !== 'undefined' && v.by === 'خودکار' && String(v.note || '').includes(PK1_TAG) && gdOf[v.plan] === 't');
    const discC = Number(v.discC) || 0, discD = Number(v.discD) || 0;
    const amts = L.map(l => Number(l.amt) || 0), fees = L.map(l => Number(l.fee) || 0);
    const tS = tot ? splitAmountByWeight(discC + discD, amts) : amts.map(() => 0), cS = tot ? amts.map(() => 0) : splitAmountByWeight(discC, amts), dS = tot ? amts.map(() => 0) : splitAmountByWeight(discD, fees);
    L.forEach((l, i) => { const s = S[l.svc] || {}, p = P[l.payee] || null, clinic = s.rule === 'clinic' || !p || p.kind === 'clinic';
      const dName = clinic ? (l.initName || (p && p.kind !== 'clinic' ? p.name : '') || '') : p.name;
      rows.push({ src: 'inv', day: v.day, plan: v.plan || '', no: v.no, pat: v.pname || '', file: v.pfile || '', svc: l.name || s.name || l.svc, qty: Number(l.qty) || 0, doc: dName, clinic: clinic ? 1 : 0,
        amt: amts[i], dC: cS[i], dD: dS[i], dT: tS[i], net: amts[i] - cS[i] - dS[i] - tS[i], fee: clinic ? 0 : fees[i], note: l.fee0 ? 'بدون سهم (کاشت مجدد / فیل اولیه)' : '' }); }); }
  for (const r of rows) { r.ded = Math.min(r.fee, r.dD + Math.round(r.dT / 2)); r.pay = r.fee - r.ded; }
  rows.sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : String(a.pat).localeCompare(String(b.pat), 'fa'));
  return { rows, skip: Object.entries(skip).map(([k, n]) => ({ k, n })), svcs: sv.results.map(s => ({ name: s.name, rule: s.rule || '' })), docs: pe.results.filter(p => p.kind !== 'clinic').map(p => p.name) };
}
async function runDoctorServiceReportOp(db, req, role) {
  if (role !== 'manager') return { ok: false, error: 'این گزارش برای مدیر است.' };
  await finInit(db);
  if (req.op === 'drMap') { const m = await loadDoctorServiceMap(db); return { ok: true, map: m, keys: M35_KEYS, def: Object.assign({}, M1_ARC, M1_ARC_NM), svcs: (await db.prepare('SELECT name FROM fin_svc ORDER BY ord, name').all()).results.map(x => x.name) }; }
  if (req.op === 'drMapSave') { const m = req.map && typeof req.map === 'object' ? req.map : {}, names = new Set((await db.prepare('SELECT name FROM fin_svc').all()).results.map(x => x.name)), out = {};
    for (const k of M35_KEYS) { const v = tcut(m[k], 120); if (v && !names.has(v)) return { ok: false, error: '«' + v + '» در فهرست خدمات حسابداری نیست.' }; if (v && v !== (M1_ARC[k] || M1_ARC_NM[k])) out[k] = v; }
    await db.batch([kvSet(db, M35_MAPK, JSON.stringify(out)), bump(db)]); return { ok: true, map: await loadDoctorServiceMap(db) }; }
  const td = tehranDay(), to = isDay(req.to) ? req.to : td, from = isDay(req.from) ? req.from : to; if (from > to) return { ok: false, error: 'تاریخ «از» بعد از «تا» است.' };
  const r = await buildDoctorServiceRows(db, from, to); return Object.assign({ ok: true, from, to }, r, { rows: r.rows.slice(0, 30000), cut: r.rows.length > 30000 });
}
