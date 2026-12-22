/* ---- m1 (owner 2026-11-10): one «مالی» page for the manager and the accountant — four reports for a period: receipts, patient debts, doctors' shares, expenses & profit (profit = receipts − doctors' shares − expenses − cost of consumed implants/material). */
function dayOrDefault(v, d) { return isDay(v) ? v : d; }
/* paper-file (archive) treatment lines → service names of the fee table; the doctor of each line is the performer */
const M1_ARC = { gbr1: 'GBR 1', gbr2: 'GBR 2', gbr3: 'GBR 2', sino1: 'سینوس باز 1', sino2: 'سینوس باز 2', sinc1: 'سینوس بسته', sinc2: 'سینوس بسته', alv1: 'آلوئولوپلاستی', alv2: 'آلوئولوپلاستی2', alv3: 'آلوئولوپلاستی2', hard1: 'نسج سخت 1', hard2: 'نسج سخت 2', hard3: 'نسج سخت 2', tn1: 'دندان نهفته', tn2: 'دندان نهفته', tn3: 'دندان نهفته', pon: 'پوینتیک', unc: 'آنکاوری', fgg: 'FGG', heal: 'بستن هیلینگ', crw: 'هزینه روکش', vip: 'GBR 1', sub: 'هزینه جراحی کره ای', heal2: 'بستن هیلینگ' /* m22 */ };
const M1_ARC_NM = { ext: 'EXT IMPLANT', aox: 'All on X', ovd: 'اوردنچر', ram: 'پیوند استخوان بلاک راموس', cbct: 'CT scan', anes: 'زمان بیهوشی', tmp: 'روکش موقت', sgd: 'سرجیکال گاید', esx: 'روکش موقت Essix', dnt: 'روکش موقت دنچر' /* m43d */ };
const M1_BR = { ko: 'هزینه جراحی کره ای', ir: 'هزینه جراحی ایرانی' /* m43c */, it: 'هزینه جراحی ایتالیایی', sw: 'هزینه جراحی سویسی', rt: 'هزینه جراحی رووت' /* m22 */ };
function archiveLineServices(l) { // → [[service name, qty], …]
  /* m22, owner 2026-11-13: (2) «تحویل مجدد روکش نهایی» (deliv2) counts as a delivery «مجدد» */
  if (l && l.k === 'pros' && l.ty === 'deliv2') l = Object.assign({}, l, { ty: 'deliv', redo: 1 });
  const n = Math.max(1, Number(l.n) || (Array.isArray(l.teeth) ? l.teeth.length : 0) || 1);
  if (l.k === 'imp') { if (+l.ri > 0) return [['کاشت مجدد', n]]; const g = {}; (Array.isArray(l.teeth) ? l.teeth : []).forEach(t => { const m = (l.imp || {})[t] || {}; const k = M1_BR[getImplantBrandGroup(m.b)] || M1_BR.ko; g[k] = (g[k] || 0) + 1; }); return Object.keys(g).length ? Object.entries(g) : [[M1_BR.ko, n]]; }
  if (l.k === 'reimp') return [['کاشت مجدد', n]];
  if (l.k === 'pros') { const pt = l.pt || {}, T = Array.isArray(l.teeth) ? l.teeth : [], a = T.filter(t => pt[t] !== 'p').length, p = T.filter(t => pt[t] === 'p').length, re = l.redo ? 'مجدد ' : '';
    if (l.ty === 'impr') return [['قالبگیری ' + re + 'پایه', a || 1], ['قالبگیری ' + re + 'پوینتیک', p]].filter(x => x[1] > 0);
    if (l.ty === 'deliv') return [['تحویل ' + re + 'پایه', a || 1], ['تحویل ' + re + 'پوینتیک', p]].filter(x => x[1] > 0);
    if (l.ty === 'rscr' || l.ty === 'rabt') return [['امتحان رزین', 1]]; if (l.ty === 'cem') return [['چسب مجدد', 1]]; if (l.ty === 'fix') return [['اصلاحیه', 1]];
    if (l.ty === 'pmma' || l.ty === 'pmmail' || l.ty === 'essix') return [['قالبگیری پایه ESSIX- PMMA', 1]]; return []; }
  if (M1_ARC[l.k]) return [[M1_ARC[l.k], n]];
  if (M1_ARC_NM[l.k]) return [[M1_ARC_NM[l.k], n]];
  return l.k === 'oth' && l.txt ? [[String(l.txt), n]] : [];
}
/* the period report itself: receipts, debts, doctors' shares, expenses, material and profit (getFinanceReport adds the implant list) */
async function buildFinancePeriodReport(db, req, role) {
  if (role !== 'manager' && role !== 'accountant') return { ok: false, error: 'این گزارش برای مدیر و حسابدار است.' };
  await finInit(db);
  const td = tehranDay(), to = dayOrDefault(req.to, td), from = dayOrDefault(req.from, addDays(-29, to)); if (from > to) return { ok: false, error: 'تاریخ «از» بعد از «تا» است.' };
  const a = tehStart(from), b = tehStart(addDays(1, to));
  const [py, iv, ex, rf, mv, sv, pe, fe] = await db.batch([
    db.prepare(`SELECT p.* FROM pays p WHERE p.st<>'del' AND ((p.kind<>'chq' AND p.at>=? AND p.at<?) OR (p.kind='chq' AND p.due>=? AND p.due<=?)) ORDER BY p.at`).bind(a, b, from, to),
    db.prepare(`SELECT id, no, day, plan, pname, pfile, lines, total, net, fees, doc, by FROM fin_inv WHERE st='ok' AND day>=? AND day<=? ORDER BY day, no`).bind(from, to),
    db.prepare(`SELECT id, day, cat, amount, pay, note, by FROM exp WHERE del=0 AND day>=? AND day<=? ORDER BY day`).bind(from, to),
    db.prepare(`SELECT name, amount, paidAt, method FROM refunds WHERE st='paid' AND paidAt>=? AND paidAt<?`).bind(a, b),
    db.prepare(`SELECT m.day, m.delta, m.val, m.cost, m.refName, i.kind, i.b, i.sys, i.d, i.l, i.name FROM inv_moves m JOIN inv_items i ON i.id=m.item WHERE m.type='use' AND m.day>=? AND m.day<=?`).bind(from, to),
    db.prepare('SELECT id, name, rule FROM fin_svc'), db.prepare('SELECT id, name, kind FROM fin_payee'), db.prepare('SELECT svc, payee, amount FROM fin_fee')]);
  const ar = await db.prepare(`SELECT id, name, data FROM plans WHERE id LIKE 'arc-%' AND data LIKE '%"v6":1%'`).all();
  // 1) receipts
  const rcv = { total: 0, by: { cash: 0, card: 0, chq: 0, arc: 0 }, wait: 0, bounce: 0, rows: [] };
  for (const p of py.results) { const v = Number(p.amount) || 0; if (!v) continue;
    if (p.kind === 'chq') { if (p.st === 'ok') { rcv.by.chq += v; rcv.total += v; } else if (p.st === 'bounce') { rcv.bounce += v; } else { rcv.wait += v; } }
    else if (p.st === 'ok') { const k = p.kind === 'card' ? 'card' : p.kind === 'arc' ? 'arc' : 'cash'; rcv.by[k] += v; rcv.total += v; }
    else continue;
    if (rcv.rows.length < 3000) rcv.rows.push({ day: p.kind === 'chq' ? p.due : tehranDay(p.at), name: role === 'manager' ? p.name : p.name, kind: p.kind, st: p.st, amount: v, no: p.no || '', bank: p.bank || p.payee || '', by: p.by || '' }); }
  // 2) debts (today, not period-bound)
  const { debt } = await listDebtorsAndCreditors(db, role); const dsum = debt.reduce((s, d) => s + d.rest, 0);
  // 3) doctors' shares — invoice lines; a line without a doctor falls back to the file's doctor × the tariff
  const S = {}, P = {}, PN = {}, F = {}; sv.results.forEach(s => S[s.id] = s); pe.results.forEach(p => { P[p.id] = p; if (p.kind !== 'clinic') PN[normN(p.name)] = p; }); fe.results.forEach(f => F[f.svc + '|' + f.payee] = Number(f.amount) || 0);
  const docs = { total: 0, by: {}, rows: [], unmatched: 0, zero: 0 };
  for (const v of iv.results) { const L = parse(v.lines, []) || [];
    for (const l of L) { const s = S[l.svc] || {}, q = Number(l.qty) || 0; let fee = Number(l.feeNet) || 0, who = l.pname || '', note = '';
      const clin = !l.payee || !P[l.payee] || P[l.payee].kind === 'clinic';
      if (!fee && !l.fee0 && s.rule !== 'clinic' && clin) { const p = PN[normN(v.doc || l.initName || '')]; if (p) { const f = F[l.svc + '|' + p.id] || 0; if (f) { fee = Math.round(f * q); who = p.name; note = 'از تعرفه (پزشک پرونده)'; } else { docs.zero++; note = 'تعرفه‌ای برای این پزشک ثبت نشده'; } } else { docs.unmatched++; note = 'پزشک مشخص نشد'; } }
      if (!fee && !note) continue;
      docs.total += fee; const k = who || '—'; docs.by[k] = docs.by[k] || { name: k, fee: 0, n: 0 }; docs.by[k].fee += fee; docs.by[k].n += 1;
      if (docs.rows.length < 4000) docs.rows.push({ day: v.day, no: v.no, pat: v.pname, file: v.pfile || '', svc: l.name || s.name || l.svc, qty: q, amt: Number(l.amt) || 0, doc: who, fee, note }); } }
  // 3b) paper files: every treatment line in the period, by the doctor written on that line
  const SN = {}; sv.results.forEach(x => SN[normN(x.name)] = x); const svByName = n => SN[normN(n)] || null;
  const payeeLoose = n => { const k = normN(n); if (!k) return null; return PN[k] || Object.values(PN).find(p => k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name)))) || null; };
  const skip = {}; const SKIP = {};
  for (const o of ar.results) { const d = parse(o.data, {}) || {}, a2 = d.arc || {}; if (!a2.v6 || !Array.isArray(a2.lines)) continue;
    for (const l of a2.lines) { if (!l || !isDay(l.day) || l.day < from || l.day > to) continue; const kk = l.k + (l.ty ? ':' + l.ty : '');
      if (SKIP[l.k]) { skip[kk] = (skip[kk] || 0) + 1; continue; }
      if (M2_AX[l.k] && a2.only === 'i') continue; const SV = archiveLineServices(l); if (!SV.length) { skip[kk] = (skip[kk] || 0) + 1; continue; }
      for (const [name, q] of SV) { const svc = svByName(name); if (!svc) { skip[name] = (skip[name] || 0) + 1; continue; }
        let fee = 0, who = tcut(l.doc, 80), note = 'پرونده‌ی کاغذی'; const p = payeeLoose(l.doc);
        if (svc.rule === 'clinic' && name !== 'بستن هیلینگ') note += ' — خدمت کلینیک';
        else if (!p) { if (/پزشک کلینیک/.test(who)) note += ' — پزشک کلینیک (بدون سهم)'; else { docs.unmatched++; note += ' — پزشک مشخص نشد'; } }
        else { const f = name === 'بستن هیلینگ' ? 160000 : (F[svc.id + '|' + p.id] || 0); who = p.name; if (f) fee = Math.round(f * q); else { docs.zero++; note += ' — تعرفه‌ای برای این پزشک ثبت نشده'; } }
        docs.total += fee; const k = who || '—'; docs.by[k] = docs.by[k] || { name: k, fee: 0, n: 0 }; docs.by[k].fee += fee; docs.by[k].n += 1;
        if (docs.rows.length < 4000) docs.rows.push({ day: l.day, no: '', pat: o.name, file: ((d.h || {}).pfile) || '', svc: svc.name, qty: q, amt: Number(l.amt) || 0, doc: who, fee, note }); } } }
  docs.arcSkip = Object.entries(skip).map(([k, n]) => ({ k, n }));
  // 4) expenses, material, profit
  const exp = { total: 0, by: {}, rows: [] };
  for (const e of ex.results) { const v = Number(e.amount) || 0; exp.total += v; exp.by[e.cat] = (exp.by[e.cat] || 0) + v; if (exp.rows.length < 3000) exp.rows.push({ day: e.day, cat: e.cat, amount: v, pay: e.pay || '', note: e.note || '', by: e.by || '' }); }
  for (const r of rf.results) { const v = Number(r.amount) || 0; exp.total += v; exp.by['استرداد به بیمار'] = (exp.by['استرداد به بیمار'] || 0) + v; if (exp.rows.length < 3000) exp.rows.push({ day: tehranDay(r.paidAt), cat: 'استرداد به بیمار', amount: v, pay: r.method || '', note: r.name || '', by: '' }); }
  const mat = { total: 0, n: 0, noCost: 0, rows: [] };
  for (const m of mv.results) { const n = -(Number(m.delta) || 0); if (n <= 0) continue; mat.n += n; const val = m.val === null || m.val === undefined ? null : -Number(m.val); if (val === null) mat.noCost += n; else mat.total += Math.round(val);
    if (mat.rows.length < 3000) mat.rows.push({ day: m.day, item: m.kind === 'other' ? (m.name || '') : [m.b, m.sys, m.d && (m.d + (m.l ? '×' + m.l : ''))].filter(Boolean).join(' '), kind: m.kind, n, cost: val === null ? null : Math.round(val), pat: m.refName || '' }); }
  const profit = rcv.total - docs.total - exp.total - mat.total;
  return { ok: true, from, to, rcv, debt: { total: dsum, n: debt.length, rows: debt.slice(0, 500) }, docs: Object.assign(docs, { by: Object.values(docs.by).sort((x, y) => y.fee - x.fee) }), exp: Object.assign(exp, { by: Object.entries(exp.by).map(([cat, amount]) => ({ cat, amount })).sort((x, y) => y.amount - x.amount) }), mat, profit };
}
