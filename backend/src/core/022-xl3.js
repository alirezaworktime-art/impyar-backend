/* ---------- xl3: «دفتر اکسل» — file numbers, day works, auto form after a session, the Excel sheets ---------- */
const XL3_LITE = { finInvSave: 1, finSuggest: 1, finInvList: 1, finCatalog: 1, finXlForm: 1, finXlWork: 1 };
let XL3_INIT = false;
async function xl3Init(db) {
  if (XL3_INIT) return; XL3_INIT = true;
  await db.batch([db.prepare(`CREATE TABLE IF NOT EXISTS xl_work (id TEXT PRIMARY KEY, plan TEXT, day TEXT, svc TEXT, qty REAL, doc TEXT, init TEXT, note TEXT, by TEXT, at TEXT, del INTEGER DEFAULT 0)`),
    db.prepare('CREATE INDEX IF NOT EXISTS xl_work_pd ON xl_work (plan, day)')]);
}
const xlNum = v => { const n = Number(String(v || '').replace(/[^\d]/g, '')); return Number.isFinite(n) ? n : 0; };
/* the Excel's «شماره پرونده»: kept in data.h.file; new files get the next number after the biggest one in use */
async function xlFileNo(db, o) {
  if (!o) return '';
  const d = parse(o.data, {}) || {}; d.h = d.h || {};
  if (d.h.file) return String(d.h.file);
  if (!o.fxMake) return ''; /* fx1 */
  let n = xlNum(await kvGet(db, 'xl:fileno'));
  if (!n) { const { results } = await db.prepare('SELECT data FROM plans').all(); results.forEach(r => { const x = parse(r.data, {}) || {}; const f = xlNum(x.h && x.h.file); if (f > n && f < 10000000) n = f; }); if (n < 1000) n = 1000; }
  n++; d.h.file = String(n);
  await db.batch([kvSet(db, 'xl:fileno', String(n)), db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(d), o.id)]);
  return d.h.file;
}
/* «کار امروز»: a service done today that no session records (exam, suture, gel, GBR 2 …) — it flows into the day's form like the Excel's E2:E60 rows */
async function finXlWork(db, req, role) {
  await xl3Init(db);
  const op = String(req.op || 'list'), plan = tcut(req.plan, 60);
  if (!plan) return { ok: false, error: 'پرونده مشخص نیست.' };
  const o = await getRow(db, plan); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const day = role === 'accountant' && isDay(req.day) ? req.day : tehranDay(); /* sec8 X8 */
  const lk8 = (await finSet(db)).lockDay || ''; /* sec8 AR2 */
  if (op === 'add') {
    if (lk8 && day <= lk8) return { ok: false, error: 'دوره‌ی حسابداری این روز بسته شده است.' };
    if (role === 'manager') return { ok: false, error: 'ورود مدیر فقط برای دیدن است.' };
    const s = await db.prepare('SELECT id, name FROM fin_svc WHERE id=? AND active=1').bind(String(req.svc || '')).first(); if (!s) return { ok: false, error: 'خدمت را انتخاب کنید.' };
    const qty = Math.max(0, Math.min(99, Number(toEnD(req.qty)) || 0)); if (!qty) return { ok: false, error: 'تعداد را بنویسید.' };
    const id = uuid();
    await db.prepare('INSERT INTO xl_work (id,plan,day,svc,qty,doc,init,note,by,at,del) VALUES (?,?,?,?,?,?,?,?,?,?,0)').bind(id, plan, day, s.id, qty, tcut(req.doc, 40), tcut(req.init, 40), tcut(req.note, 200), tcut(req.by, 60), nowIso()).run();
    await xlAuto(db, plan, day, req.by);
  } else if (op === 'del') {
    if (role === 'manager') return { ok: false, error: 'ورود مدیر فقط برای دیدن است.' };
    const w = await db.prepare('SELECT * FROM xl_work WHERE id=? AND plan=?').bind(String(req.id || ''), plan).first(); if (!w) return { ok: false, error: 'پیدا نشد.' };
    if (lk8 && w.day <= lk8) return { ok: false, error: 'دوره‌ی حسابداری این روز بسته شده است.' }; /* sec8 AR2 */
    await db.prepare('UPDATE xl_work SET del=1 WHERE id=?').bind(w.id).run();
    await xlAuto(db, plan, w.day, req.by);
  }
  const { results } = await db.prepare(`SELECT w.*, s.name sname FROM xl_work w LEFT JOIN fin_svc s ON s.id=w.svc WHERE w.plan=? AND w.del=0 ${req.all ? '' : 'AND w.day=?'} ORDER BY w.at`).bind(...(req.all ? [plan] : [plan, day])).all();
  return { ok: true, day, works: results };
}
/* the day's form is written automatically after a surgery / prosthesis session or a day work; the accountant's own form for that day is never overwritten */
async function xlAuto(db, plan, day, by) {
  try {
    await finInit(db); await xl3Init(db);
    if (!isDay(day)) day = tehranDay();
    const o = await getRow(db, plan); if (!o) return; await xlFileNo(db, o);
    const sug = await finSuggest(db, { id: plan, day }); if (!sug || !sug.ok) return;
    const pe = (await db.prepare('SELECT * FROM fin_payee WHERE active=1').all()).results, clinic = pe.find(p => p.kind === 'clinic');
    const lines = (sug.lines || []).filter(l => l.qty > 0).map(l => ({ svc: l.svc, payee: l.payee || (clinic ? clinic.id : ''), qty: l.qty, price: '', init: l.init || l.payee || (clinic ? clinic.id : ''), fee0: l.fee0, why: (l.why || '') + (l.payee ? '' : ' · پزشک مشخص نشد') }));
    const ex = (await db.prepare(`SELECT id, by, discC, discD, parts, note, pfile FROM fin_inv WHERE plan=? AND day=? AND st='ok' ORDER BY no`).bind(plan, day).all()).results;
    const auto = ex.find(v => v.by === 'خودکار'), human = ex.find(v => v.by !== 'خودکار');
    if (human) return;
    if (!lines.length) { if (auto) await db.batch([db.prepare(`UPDATE fin_inv SET st='void', note=COALESCE(note,'')||' — باطل: کارهای روز حذف شد' WHERE id=?`).bind(auto.id), ...((await db.prepare('SELECT doc FROM fin_inv WHERE id=?').bind(auto.id).first()).doc ? finVoidOps(db, (await db.prepare('SELECT doc FROM fin_inv WHERE id=?').bind(auto.id).first()).doc, 'خودکار', 'کارهای روز حذف شد') : [])]); return; }
    const d = parse(o.data, {}) || {}, h = d.h || {};
    const r = await finInvSave(db, { by: 'خودکار', inv: { id: auto ? auto.id : '', day, plan, lines, discC: auto ? auto.discC : 0, discD: auto ? auto.discD : 0, parts: auto ? auto.parts : 0, pays: [], note: auto ? auto.note : 'ثبت خودکار از کارهای روز', pfile: auto ? auto.pfile : (h.file || ''), nid: o.nid || h.nid || '', phone: h.phone || '' } }, 'accountant');
    if (!r.ok) console.error('xlAuto', plan, day, r.error);
  } catch (e) { console.error('xlAuto', e && e.message); }
}
/* the Excel form «1» for one file and one day */
async function finXlForm(db, req, role) {
  await xl3Init(db);
  const plan = tcut(req.id, 60), day = isDay(req.day) ? req.day : tehranDay();
  const o = await getRow(db, plan); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const file = role === 'manager' ? (((parse(o.data, {}) || {}).h || {}).file || '') : await xlFileNo(db, o), d = parse(o.data, {}) || {}, h = d.h || {}, sg = parse(o.surg, {}) || {}; /* sec8 XL1 */
  const bal = await db.prepare('SELECT COALESCE(SUM(dr-cr),0) b FROM fin_line WHERE live=1 AND acc=? AND party=? AND day<?').bind('1106', partyOfPlan(o.id), day).first();
  const inv = (await db.prepare(`SELECT * FROM fin_inv WHERE plan=? AND day=? AND st='ok' ORDER BY no`).bind(plan, day).all()).results.map(v => { v.lines = parse(v.lines, []); if (role !== 'accountant' && role !== 'manager') { delete v.fees; v.lines.forEach(l => { delete l.fee; delete l.feeNet; delete l.xfee; }); } return v; }); /* sec8 X5 */
  const pays = (await db.prepare(`SELECT kind, amount, st, due, no, bank FROM pays WHERE plan=? AND st<>'del' AND at>=? AND at<?`).bind(plan, tehStart(day), tehStart(addDays(1, day))).all()).results; /* sec8 X6 */
  const imps = []; (sg.sessions || []).forEach(ses => { if (tehranDay(ses.at || ses.savedAt) !== day) return; const S = ses.s || {}, aox = S.aox && S.aox.sel ? S.aox.sel : {};
    Object.entries(ses.imp || {}).forEach(([k, m]) => { if (!m) return; imps.push({ tooth: k, kind: aox[k] ? 'All on X' : 'ایمپلنت', rs: XL_RS[m.rs] || XL_RS.new, brand: [m.b, m.sys].filter(Boolean).join(' '), size: xlSize(m), note: m.ht ? (m.ht === 'heal' ? 'هیلینگ اباتمنت' : 'کاور اسکرو') : '' }); }); });
  const works = (await db.prepare(`SELECT w.*, s.name sname FROM xl_work w LEFT JOIN fin_svc s ON s.id=w.svc WHERE w.plan=? AND w.day=? AND w.del=0 ORDER BY w.at`).bind(plan, day).all()).results;
  const sug = await finSuggest(db, { id: plan, day });
  return { ok: true, day, patient: { plan: o.id, name: o.name || h.name || '', nid: o.nid || h.nid || '', phone: h.phone || '', file, doc: h.doc || '', graphy: h.graphy || '' }, prev: bal.b, inv, pays, imps, works, sug: sug && sug.ok ? sug.lines : [] };
}
/* the other sheets: «2», «محاسبات پزشکان», «محاسبات بیماران», BANK, «اطلاعات ايمپلنت» */
async function finXlSheet(db, req) {
  await xl3Init(db);
  const kind = String(req.kind || ''), from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  if (kind === 'bank') {
    const { results } = await db.prepare('SELECT id, name, nid, data, createdAt FROM plans ORDER BY createdAt').all();
    const rows = results.map(r => { const d = parse(r.data, {}) || {}, h = d.h || {}; return { plan: r.id, name: r.name || h.name || '', file: h.file || '', nid: r.nid || h.nid || '', graphy: h.graphy || '', phone: h.phone || '', since: r.createdAt }; });
    rows.sort((a, b) => (xlNum(a.file) || 1e12) - (xlNum(b.file) || 1e12));
    return { ok: true, rows };
  }
  if (kind === 'info') { const s = await settings(db); return { ok: true, catalog: s.catalog || [] }; }
  const inv = (await db.prepare(`SELECT * FROM fin_inv WHERE st='ok' AND day>=? AND day<=? ORDER BY day, no`).bind(from, to).all()).results;
  const plans = {}; for (const v of inv) { if (v.plan && !plans[v.plan] && !v.plan.startsWith('x:')) { const o = await getRow(db, v.plan); if (o) { const d = parse(o.data, {}) || {}; plans[v.plan] = { h: d.h || {}, nid: o.nid || '' }; } } }
  const hdr = v => { const p = plans[v.plan] || { h: {} }; return { file: v.pfile || p.h.file || '', nid: v.nid || p.nid || p.h.nid || '', name: v.pname || p.h.name || '', phone: v.phone || p.h.phone || '' }; };
  if (kind === 'docs' || kind === 'pats') {
    const rows = []; inv.forEach(v => parse(v.lines, []).forEach(l => { const H = hdr(v), fee = Number(l.xfee !== undefined ? l.xfee : l.fee) || 0;
      rows.push({ day: v.day, no: v.no, inv: v.id, name: H.name, file: H.file, nid: H.nid, doc: l.pname || 'کلینیک', svc: l.name, qty: l.qty, tariff: l.qty ? Math.round(fee / l.qty) : 0, fee, init: l.initName || '', discD: fee - (l.xfee === undefined && l.feeNet !== undefined && l.feeNet !== null ? Number(l.feeNet) || 0 : fee), final: (l.xfee === undefined && l.feeNet !== undefined && l.feeNet !== null ? Number(l.feeNet) || 0 : fee), bill: l.amt, note: l.why || '', phone: H.phone, by: v.by }); }));
    return { ok: true, from, to, rows };
  }
  if (kind === 's2') {
    const svcs = (await db.prepare('SELECT id, name FROM fin_svc ORDER BY ord, name').all()).results.map(s => s.name);
    const pays = (await db.prepare(`SELECT plan, kind, amount, at FROM pays WHERE st<>'del' AND at>=? AND at<?`).bind(tehStart(from), tehStart(addDays(1, to))).all()).results; /* sec8 X6 */
    const rows = [];
    const PD8 = new Set(); /* sec8 X7 */
    for (const v of inv) { const H = hdr(v), L = parse(v.lines, []), byDoc = {};
      L.forEach(l => { const dn = l.pname || 'کلینیک'; const m = byDoc[dn] = byDoc[dn] || {}; m[l.name] = (m[l.name] || 0) + (Number(l.qty) || 0); });
      const pd8 = v.plan + '|' + v.day, P = PD8.has(pd8) ? [] : pays.filter(p => p.plan === v.plan && tehranDay(p.at) === v.day); PD8.add(pd8); const cash = P.filter(p => p.kind !== 'chq').reduce((a, p) => a + (Number(p.amount) || 0), 0), chq = P.filter(p => p.kind === 'chq').reduce((a, p) => a + (Number(p.amount) || 0), 0);
      const bal = v.plan ? await db.prepare('SELECT COALESCE(SUM(dr-cr),0) b FROM fin_line WHERE live=1 AND acc=? AND party=? AND day<?').bind('1106', v.party, v.day).first() : { b: 0 };
      const prevD = bal.b > 0 ? bal.b : 0, prevC = bal.b < 0 ? -bal.b : 0;
      let first = true;
      Object.entries(byDoc).forEach(([dn, m]) => { const r = { day: v.day, no: v.no, inv: v.id, plan: v.plan, file: H.file, nid: H.nid, name: H.name, phone: H.phone, doc: dn, c: m, by: v.by };
        if (first) Object.assign(r, { total: v.total, discC: v.discC, discD: v.discD, remC: 0, parts: v.parts, prevD, prevC, cash, chq, rem: v.total - v.discC - 0 - v.discD + v.parts + prevD - prevC - cash - chq }); first = false; rows.push(r); }); }
    return { ok: true, from, to, svcs, rows };
  }
  return { ok: false, error: 'نوع شیت ناشناخته' };
}
/* who may do what in the accounting panel */
const FIN_READ = { finCatalog: 1, finInvList: 1, finSuggest: 1, finJournal: 1, finTrial: 1, finLedger: 1, finParties: 1, finPayee: 1, finStatements: 1, finDash: 1, finProfit: 1, finXl: 1, finXlForm: 1, finXlSheet: 1, finBudget: 1, finTax: 1, finPayroll: 1, finChqoList: 1 };
const FIN_WRITE = { finCatSave: 1, finInvSave: 1, finInvVoid: 1, finMove: 1, finChqo: 1, finDocVoid: 1, finRec: 1, finPayrollSave: 1, finSync: 1 };
async function finHandle(db, req, role) {
  /* m35: the manager edits every tariff — the accounting services and doctor tariffs too (finCatSave; other accounting writes stay with the accountant) */
  if (role === 'manager' && req && req.action === 'finCatSave' && (req.t === 'svc' || req.t === 'fees')) { await finInit(db); return finCatSave(db, req); }
  await finInit(db);
  const a = req.action;
  if ((role === 'staff' || role === 'consultant') && !XL3_LITE[a]) return { ok: false, error: 'این کار فقط با ورود حسابدار ممکن است.' };
  if (role === 'surgery' && a !== 'finXlWork' && a !== 'finCatalog') return { ok: false, error: 'این کار فقط با ورود حسابدار ممکن است.' };
  if (!['staff', 'consultant', 'surgery', 'accountant', 'manager'].includes(role)) return { ok: false, error: 'این کار فقط با ورود حسابدار ممکن است.' };
  if (role === 'manager' && FIN_WRITE[a]) return { ok: false, error: 'ورود مدیر فقط برای دیدن گزارش‌هاست.' };
  if (FIN_READ[a] && a !== 'finCatalog' && a !== 'finSuggest') await finSync(db, false);
  switch (a) {
    case 'finSync': await finSync(db, true); return { ok: true };
    case 'finCatalog': { const r = await finCatalog(db); if (role !== 'accountant' && role !== 'manager') { r.fees = []; r.emps = []; r.accs = []; r.costs = []; r.users = []; } return r; }
    case 'finCatSave': return finCatSave(db, req);
    case 'finSuggest': { const r = await finSuggest(db, req); if (role === 'manager' && r && r.ok && r.patient) { r.patient.phone = ''; r.patient.nid = ''; } return r; }
    case 'finInvSave': return finInvSave(db, req, role);
    case 'finInvVoid': return fx4InvVoid(db, req);
    case 'finInvList': return finInvList(db, req, role);
    case 'finMove': return once(db, req.sendId, () => finMove(db, req), 'finMove');
    case 'finChqo': return finChqo(db, req);
    case 'finChqoList': { const r = await db.prepare(`SELECT c.*, b.name bname FROM fin_chqo c LEFT JOIN fin_bank b ON b.id=c.bank ORDER BY c.due DESC LIMIT 3000`).all(); const p = await db.prepare(`SELECT * FROM pays WHERE kind='chq' AND st<>'del' ORDER BY due DESC LIMIT 5000`).all(); return { ok: true, out: r.results, in: p.results }; }
    case 'finDocVoid': return finDocVoid(db, req);
    case 'finRec': return finRec(db, req);
    case 'finJournal': return finJournal(db, req);
    case 'finTrial': return finTrial(db, req);
    case 'finLedger': return finLedger(db, req);
    case 'finParties': return finParties(db, req);
    case 'finPayee': return finPayee(db, req);
    case 'finStatements': return finStatements(db, req);
    case 'finDash': return finDash(db, req);
    case 'finProfit': return finProfit(db, req);
    case 'finXl': return finXl(db, req);
    case 'finXlForm': return finXlForm(db, req, role);
    case 'finXlWork': return finXlWork(db, req, role);
    case 'finXlSheet': if (role !== 'accountant' && role !== 'manager') return { ok: false, error: 'این کار فقط با ورود حسابدار ممکن است.' }; return finXlSheet(db, req);
    case 'finBudget': if (role === 'manager' && req.op === 'save') return { ok: false, error: 'ورود مدیر فقط برای دیدن گزارش‌هاست.' }; return finBudget(db, req);
    case 'finTax': return finTax(db, req);
    case 'finPayroll': return finPayroll(db, req);
    case 'finPayrollSave': return finPayrollSave(db, req);
  }
  return { ok: false, error: 'عملیات ناشناخته' };
}
const FIN_TB = { fin_acc: ['code', 'name', 'type', 'parent', 'sys', 'active'], fin_doc: ['id', 'no', 'day', 'desc', 'src', 'ref', 'sig', 'by', 'at', 'st', 'vby', 'vat', 'vnote'], fin_line: ['id', 'doc', 'day', 'acc', 'party', 'pname', 'dr', 'cr', 'note', 'live', 'rec'],
  fin_svc: ['id', 'name', 'cat', 'price', 'rule', 'ord', 'active'], fin_payee: ['id', 'name', 'kind', 'ord', 'active'], fin_fee: ['svc', 'payee', 'amount'], fin_inv: ['id', 'no', 'day', 'plan', 'party', 'pname', 'nid', 'phone', 'pfile', 'lines', 'total', 'discC', 'discD', 'parts', 'net', 'fees', 'note', 'by', 'at', 'st', 'doc'],
  fin_bank: ['id', 'name', 'kind', 'accno', 'acc', 'active'], fin_chqo: ['id', 'no', 'bank', 'payee', 'party', 'acc', 'amount', 'day', 'due', 'st', 'note', 'by', 'at', 'doc', 'pdoc'], fin_emp: ['id', 'name', 'uid', 'base', 'hourly', 'allow', 'insured', 'active', 'note'],
  fin_payroll: ['id', 'month', 'emp', 'data', 'gross', 'net', 'st', 'doc', 'at', 'by'], fin_budget: ['month', 'acc', 'amount'], fin_cost: ['k', 'cost'] };

async function handle(req, env) {
  /* dm5 (owner, 2026-11-24): a patient who came back from «انصراف» — no stale «paylost» task, and an open refund is not forgotten */
  const a = String(req && req.action || ''); let pid = '', was = '';
  if (env && env.DB && (a === 'bookUndo' || a === 'queueReopen' || a === 'undecidedSet' || a === 'confirm')) { pid = String((req && (req.id || (req.record && req.record.id))) || '').slice(0, 80);
    if (pid) { try { const o = await getRow(env.DB, pid); was = o ? (o.queue || '') : ''; } catch (e) { was = ''; } } }
  /* m42d (owner, 2026-11-17): a picture of the plan before a surgery session is saved or edited */
  let pre = null, id = '';
  try { if (req && (req.action === 'surgSave' || req.action === 'surgEdit') && env && env.DB && typeof req.id === 'string' && req.id && req.id.length < 80) { id = req.id; await m42dInit(env.DB); pre = await m42dSnap(env.DB, id); } } catch (e) { console.error('m42d pre', e && e.message); pre = null; }
  /* m41b: once, the paper files stored with a raised total */
  try { if (env && env.DB && req && req.password) await m41bMig(env.DB); } catch (e) { }
  /* m40: work list: only my open orders, without money */
  if (req && typeof req === 'object') delete req._m40in;
  let r = await handleCore.apply(this, arguments);
  /* fix7b A5 / W1: the payment-gate acks deferred by fx4Gate are written only after the step succeeded */
  if (req && Array.isArray(req._fx7acks) && req._fx7acks.length) { const A = req._fx7acks; req._fx7acks = [];
    if (r && typeof r === 'object' && r.ok !== false) for (const a of A) { try { await fx4AckLog(env.DB, a[0], a[1], a[2], a[3], req, a[4]); } catch (e) { console.error('fix7b ack', e && e.message); } } }
  /* fix7c: a lost / reopened plan keeps its tasks and appointments in step */
  try { if (r && r.ok !== false && req && ['bookLost', 'undecidedSet', 'undecided', 'bookUndo', 'queueReopen', 'confirm'].includes(req.action)) { const id = String(req.id || (req.record && req.record.id) || (r && r.id) || ''); if (id) await f7cLostSync(env.DB, id); } } catch (e) { console.error('fix7c lost', e && e.message); }
  /* m40 (post) */
  try { if (req && req.action === 'labList' && r && r.ok && Array.isArray(r.items) && m40Plain(r.me)) { const id = r.me.id;
    r.items = r.items.filter(x => !['done', 'cancel'].includes(x.st) && (x.steps || []).some(s => (s.st === 'pend' || s.st === 'acc') && (s.asg === id || s.acc_by === id))).map(x => Object.assign({}, x, { data: m40Data(x.data), log: m40Log(x.log) })); r.m40 = 1; } }
  catch (e) { console.error('m40 list', e && e.message); if (req && req.action === 'labList' && r && m40Plain(r.me)) r = { ok: false, error: 'فهرست کارها آماده نشد. دوباره تلاش کنید.' }; /* was the m40 layer's return value */ }
  /* m42: ping tells the page which roles this person holds */
  try { if (req && req.action === 'ping' && r && r.ok && req._user && Array.isArray(req._user.roles)) { r.roles = req._user.roles; r.uid = req._user.id; } } catch (e) { }
  /* m42d (post): the picture after the save */
  try { if (pre && r && r.ok && req._role === 'surgery') { const db = env.DB, post = await m42dSnap(db, id), now = nowIso();
    if (post && req._m42dEdit) { if (req._m42dEdit.before) await db.prepare('UPDATE surg_snap SET before=?, after=?, edits=COALESCE(edits,0)+1 WHERE pid=? AND n=?').bind(JSON.stringify(req._m42dEdit.before), JSON.stringify(post), id, req._m42dEdit.n).run(); else await db.prepare('UPDATE surg_snap SET after=?, edits=COALESCE(edits,0)+1 WHERE pid=? AND n=?').bind(JSON.stringify(post), id, req._m42dEdit.n).run(); }
    else if (post && Number(post.plan.surgN) === Number(pre.plan.surgN) + 1) await db.batch([
      db.prepare('INSERT OR REPLACE INTO surg_snap (pid,n,at,day,by,name,edits,before,after) VALUES (?,?,?,?,?,?,0,?,?)').bind(id, Number(post.plan.surgN), now, tehranDay(), tcut(req.by || (req.session && req.session.by), 60), tcut(post.plan.name, 80), JSON.stringify(pre), JSON.stringify(post)),
      db.prepare('DELETE FROM surg_snap WHERE at<?').bind(new Date(Date.now() - 7 * 864e5).toISOString())]); } }
  catch (e) { console.error('m42d snap', e && e.message); }
  /* dm5 (post) */
  if (pid && was === 'lost' && r && r.ok !== false) { try { await dm5Unlost(env.DB, pid); } catch (e) { console.error('dm5 unlost', e && e.message); } }
  if (a === 'fx4RefundCancel' && r && r.ok && r.plan && env && env.DB) { try { const db = env.DB; if (!(await db.prepare("SELECT id FROM refunds WHERE plan=? AND st='open'").bind(String(r.plan)).first()))
    await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='استرداد لغو شد' WHERE plan=? AND kind='collect' AND done=0 AND info LIKE 'بیمار برگشته ولی استرداد باز%'").bind(nowIso(), String(r.plan)), bump(db)]); } catch (e) { console.error('dm5 rfc', e && e.message); } }
  /* dm6: closing the cash day opens a hand-over that a second person must confirm */
  try { if (req && req.action === 'cashClose' && r && r.ok && env && env.DB) { const db = env.DB; await dm6Init(db); const day = isDay(req.day) ? req.day : tehranDay(), c = await db.prepare('SELECT * FROM cash WHERE day=?').bind(day).first();
      if (c) await db.batch([db.prepare("INSERT INTO dm6_hand (day,counted,expected,diff,by,role,at,note,st,okBy,okRole,okAt,okNote) VALUES (?,?,?,?,?,?,?,?,'wait','','','','') ON CONFLICT(day) DO UPDATE SET counted=excluded.counted, expected=excluded.expected, diff=excluded.diff, by=excluded.by, role=excluded.role, at=excluded.at, note=excluded.note, st='wait', okBy='', okRole='', okAt='', okNote=''")
        .bind(day, Number(c.counted) || 0, (Number(c.counted) || 0) - (Number(c.diff) || 0), Number(c.diff) || 0, tcut((req._user && req._user.name) || c.by || '', 60), String(req._role || ''), nowIso(), tcut(c.note, 300)), bump(db)]); } } catch (e) { console.error('dm6 hand', e && e.message); }
  /* dm8: the automations also run, at most every ten minutes, whenever somebody is working */
  try { if (env && env.DB && req && req._role && r && r.ok !== false && req.action !== 'dm6') await dm8Tick(env.DB, false); } catch (e) { console.error('dm8 tick', e && e.message); }
  return r;
}
/* the base (xl3) router; called only by handle */
async function handleCore(req, env) {
  const db = env.DB;
  await init(db);
  if (req.action === 'backup') {
    const bip = tcut(req._ip, 60) || 'x'; if (await bkChk(db, bip)) return { ok: false, error: 'auth' }; if (typeof BACKUP_HASH === 'undefined' || !BACKUP_HASH || (await sha('ipk-bk|' + String(req.key || ''))) !== BACKUP_HASH) { await bkAdd(db, bip); await new Promise(r => setTimeout(r, 600)); return { ok: false, error: 'auth' }; }
    return req.part === 'files' ? fx5BackupFiles(db, req) : backupAll(db);
  }
  if (req.action === 'patient') return patientView(db, req);
  if (req.action === 'intakeGet') return intakeGet(db, req);
  if (req.action === 'intakeSubmit') return intakeSubmit(db, req);
  if (req.action === 'import') { const iip = tcut(req._ip, 60) || 'x'; if (!IMPORT_KEY || await bkChk(db, iip)) return { ok: false, error: 'auth' };
    if ((await sha('imp|' + String(req.key || ''))) !== (await sha('imp|' + IMPORT_KEY))) { await bkAdd(db, iip); await new Promise(r => setTimeout(r, 600)); return { ok: false, error: 'auth' }; }
    await arc6Init(db); return importAll(db, req); }
  const ip = tcut(req._ip, 60) || 'x', ik = ipKey(ip), pw0 = String(req.password || '');
  const pc = pw0 ? PW_CACHE.get(pw0) : null; let role = pc ? pc.role : '', user = pc ? pc.user : null;
  if (!role) {
    if (!pw0) return { ok: false, error: 'auth' };
    if ((AUTH_PEND.get(ik) || 0) >= 20 || await failChk(db, ip)) return { ok: false, error: 'تلاش ناموفق زیاد بود؛ ۱۵ دقیقه بعد دوباره امتحان کنید.' };
    AUTH_PEND.set(ik, (AUTH_PEND.get(ik) || 0) + 1);
    try {
      const g8 = PW_GEN; /* sec8 AR3 */
      { const L7 = await p7Login(db, pw0); role = L7.role; user = L7.user; }
      if (!role) { const gl = await failGlob(db, ip); await failAdd(db, ip); await new Promise(r => setTimeout(r, gl ? 2000 : 600)); return { ok: false, error: 'auth' }; }
      if (PW_GEN === g8) { if (PW_CACHE.size > 50) PW_CACHE.clear(); PW_CACHE.set(pw0, { role, user }); }
    } finally { const n = (AUTH_PEND.get(ik) || 1) - 1; if (n > 0) AUTH_PEND.set(ik, n); else AUTH_PEND.delete(ik); }
  }
  if (user && Array.isArray(user.roles) && typeof req.as === 'string' && req.as !== role && user.roles.includes(req.as)) role = req.as; /* m42: the cartable this person chose */ req._role = role; req._user = user; if (user) { req.by = user.name; for (const k of ['pay', 'order', 'appt']) if (req[k] && typeof req[k] === 'object') req[k].by = user.name; }
  const has = (m, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(m, k);
  if (req.id !== undefined && req.id !== null && typeof req.id === 'object') return { ok: false, error: 'درخواست نامعتبر' };
  if (['save', 'confirm', 'toConsult', 'undecided'].includes(req.action) && req.record && req.record.id) { try { const p = await getRow(db, String(req.record.id)); if (p) { const pd = parse(p.data, {}) || {}; req._prev = { total: Number(p.total) || 0, status: p.status, brand: pd.brand, pay: pd.pay || {}, s: pd.s || {} }; if (pd.h && pd.h.pOnly && req.record.data && typeof req.record.data === 'object') { req.record.data.h = Object.assign({}, req.record.data.h || {}, { pOnly: 1 }); } } } catch (e) { } }
  if (role === 'doctor' && !has(DOC_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود پزشک طرح درمان ممکن نیست.' };
  if (role === 'doctor' && (req.action === 'save' || req.action === 'toConsult') && req.record && req.record.data && typeof req.record.data === 'object' && req._prev && req._prev.pay && Object.keys(req._prev.pay).length) req.record.data.pay = req._prev.pay;
  if (role === 'doctor' && (req.action === 'save' || req.action === 'toConsult') && req.record && req._prev && (req._prev.status === 'confirmed' || req._prev.status === 'modified')) req.record.total = req._prev.total; /* fx4: the doctor does not see the payment terms (discount) */
  if (role === 'staff' && !has(STAFF_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود منشی ممکن نیست.' };
  if (role === 'surgery' && !has(SURG_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود پزشک ممکن نیست.' };
  if (role === 'inventory' && !has(INV_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود انباردار ممکن نیست.' };
  if (role === 'lab' && !has(LAB_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود لابراتوار ممکن نیست.' };
  if (role === 'accountant' && !has(ACC_ACTIONS, req.action) && !/^fin[A-Z]/.test(String(req.action))) return { ok: false, error: 'این کار با ورود حسابدار ممکن نیست.' };
  if (role === 'manager' && !has(MGR_ACTIONS, req.action) && !/^fin[A-Z]/.test(String(req.action))) return { ok: false, error: 'ورود مدیر فقط برای دیدن گزارش‌هاست.' };
  if (role === 'oclin' && !has(OC_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود سایر کلینیک‌ها ممکن نیست.' }; /* oc1 */
  if (role === 'lfdoc' || role === 'lflab' || role === 'lfnazer' || role === 'oclin') return { ok: false, error: 'این کارتابل در این نسخه نیست.' }; if (req.action === 'lf' || req.action === 'lfPw' || req.action === 'oc') return { ok: false, error: 'این بخش در این نسخه نیست.' }; /* dm3 */ /* lf1 + m20 */
  if (req.action === 'lfPw') return role === 'manager' ? lfPw(db, req) : { ok: false, error: 'فقط مدیر رمز را عوض می‌کند.' }; /* lf1 */
  if (req.action === 'lf') return role === 'manager' ? lf(db, req, role) : { ok: false, error: 'این بخش فقط برای ورود تعامل لابراتوار و پزشک است.' }; /* lf1 */
  const ONLY = { lab5: ['lab', 'manager'], lab4New: ['lab'], lab4Pats: ['lab'], lab4Find: ['lab'], mgrReport: ['manager'], invReport: ['inventory', 'manager', 'accountant'], inv3: ['inventory', 'manager', 'accountant'], invPo: ['inventory', 'manager', 'accountant'], invBudget: ['inventory', 'manager', 'accountant'], invRecv: ['inventory'], invCount: ['inventory'], invSup: ['inventory'], settings: ['consultant', 'doctor', 'manager'], patLink: ['consultant', 'staff'], intakeNew: ['staff', 'consultant'], intakeDel: ['staff', 'consultant'], posList: ['consultant', 'staff', 'manager', 'accountant'], posSave: ['manager', 'accountant'], surgStop: ['staff'], rxGet: ['doctor', 'consultant', 'surgery', 'staff'], rxSave: ['doctor', 'consultant'], rxGive: ['surgery', 'doctor', 'staff'], discharge: ['staff'], bookLost: ['staff'], bookUndo: ['staff'], winback: ['staff', 'consultant'], wbSnooze: ['staff', 'consultant'], attIps: ['manager'], attReport: ['manager'], perf: ['manager'], expAdd: ['consultant', 'manager', 'accountant'], expDel: ['consultant', 'manager', 'accountant'], cashDay: ['manager', 'accountant'], cashClose: ['accountant'], accReport: ['consultant', 'manager', 'accountant'], attReport: ['manager', 'accountant'], surgSave: ['surgery'], settleDone: ['consultant', 'staff'], refundPay: ['consultant', 'accountant'], refundList: ['consultant', 'accountant', 'manager', 'staff'], fileAdd: ['consultant', 'staff'], fileDel: ['consultant', 'staff'], userList: ['manager'], userSave: ['manager'], auditList: ['manager'], prosMap: ['doctor', 'surgery', 'staff', 'consultant'], prosAct: ['doctor', 'surgery', 'staff', 'consultant'], payAdd: ['consultant', 'accountant', 'staff'], paySet: ['consultant', 'accountant', 'staff'], undecided: ['consultant'], undecidedSet: ['consultant', 'staff'], stats: ['manager'], labNew: ['doctor', 'surgery'], prosRef: ['staff', 'surgery'], prosSess: ['surgery', 'doctor'], labStart: ['lab'], labStep: ['lab'], labRet: ['lab', 'manager'], labOrder: ['lab', 'manager', 'staff', 'surgery', 'doctor', 'consultant'], labFile: ['lab', 'manager', 'staff', 'surgery', 'doctor', 'consultant'], labDefs: ['lab', 'manager', 'staff', 'surgery', 'doctor', 'consultant'] };
  if (req.action === 'apptSave' && role !== 'staff') return { ok: false, error: 'نوبت را منشی ثبت می‌کند.' }; /* bk1 */ if (has(ONLY, req.action) && !ONLY[req.action].includes(role)) return { ok: false, error: 'این کار با این ورود ممکن نیست.' };
  if ((req.action === 'invGet') && !INV_READ[role]) return { ok: false, error: 'دسترسی به انبار ندارید.' };
  if ((req.action === 'invMove' || req.action === 'invItem') && role !== 'inventory') return { ok: false, error: 'ثبت ورود و خروج انبار فقط با ورود انباردار ممکن است.' };
  { const a6 = await arc6Route(db, req, role); if (a6) return a6; } /* arc6 */
  req._r5 = role; if (FX3_G[req.action]) { const g = await fx4Gate(db, req, role); if (g) return g; } /* fx4 */
  switch (req.action) {
    case 'ping': { const noQ = role === 'inventory' || role === 'lab' || role === 'accountant' || role === 'oclin';
      const [s, q] = await Promise.all([settings(db), noQ ? { ok: true, ver: '0', items: [] } : queue(db, '', role)]);
      if (role === 'inventory' || role === 'surgery' || role === 'lab' || role === 'oclin') { s.prices = {}; } if (role === 'lab' || role === 'inventory' || role === 'oclin') { s.recep = []; s.consent = ''; s.recipient = ''; s.docs = []; s.assts = []; s.surgeon = ''; if (role === 'lab') s.catalog = []; } return { ok: true, role, user: req._user ? req._user.name : '', settings: s, sender: (role === 'doctor' || role === 'consultant' || role === 'staff') ? SENDER : '', queue: q }; }
    case 'invGet': return invGet(db, req.ver, role);
    case 'invFin': return invFin(db, req, role);
    case 'invCat': return fx6bInvCat(db, req, role); /* fix6b A7 */
    case 'invReport': return invReport(db, req, role);
    case 'mgrReport': return mgrReport(db, req);
    case 'invRecv': return once(db, req.sendId, () => invRecv(db, req), 'invRecv');
    case 'invCount': return once(db, req.sendId, () => invCount(db, req), 'invCount');
    case 'invSup': return invSup(db, req);
    case 'invBudget': return invBudget(db, req);
    case 'invPo': return req.op === 'new' ? once(db, req.sendId, () => invPo(db, req, role), 'invPo') : invPo(db, req, role);
    case 'invMove': return once(db, req.sendId, () => invMove(db, req), 'invMove');
    case 'inv3': return inv3(db, req, role);
    case 'invItem': return invItem(db, req);
    case 'list': { if (['staff', 'consultant', 'manager', 'accountant'].includes(role)) { try { await a17Tick(db, req.by); } catch (e) { console.error('a17 tick', e && e.message); } } return list(db, role); }
    case 'get': return fx4Post(db, await get(db, req.id, role), 'get', role);
    case 'pdfFull': return fx4Post(db, await pdfFull(db, req.id, role), 'pdfFull', role);
    case 'queue': return fx4Post(db, await queue(db, req.ver, role, typeof req.qh === 'string' ? req.qh.slice(0, 40) : ''), 'queue', role);
    case 'queueAdd': { const r = await queueAdd(db, req.patient, req.id); if (r.ok && req.intake) await intakeUse(db, req.intake, r.id, req.by); if (r.ok) { try { await xlFileNo(db, await getRow(db, r.id)); } catch (e) { } } return r; }
    case 'queueUpdate': return queueUpdate(db, req.id, req.patient);
    case 'queueReopen': return queueReopen(db, req.id, req.patient);
    case 'queueDelete': return queueDelete(db, req.id);
    case 'queueOpen': return fx4Post(db, await queueOpen(db, req.id, role), 'get', role);
    case 'toConsult': return once(db, req.sendId, () => toConsult(db, req.record), 'toConsult');
    case 'save': return save(db, req.record);
    case 'confirm': return once(db, req.sendId, () => confirm(db, req), 'confirm');
    case 'setFile': return setFile(db, req);
    case 'fxFile': return fxFile(db, req, role);
    case 'fxNote': return req.op === 'add' ? once(db, req.sendId, () => fxNote(db, req, role), 'fxNote') : fxNote(db, req, role);
    case 'fx5SurgCancel': return once(db, req.sendId, () => fx5SurgCancel(db, req, role), 'fx5SurgCancel');
    case 'fxArc': { if (req.id) { const c = await fx4ArcCheck(db, req, role); if (c && c.error) return { ok: false, error: c.error }; req._arcSame = !!(c && !c.changed); const r = await fxArc(db, req, role); if (r && r.ok && c && c.changed) r.money = c.txt; return r; } return once(db, req.sendId, () => fxArc(db, req, role), 'fxArc'); }
    case 'settings': return req.settings && typeof req.settings === 'object' && role !== 'doctor' ? setSettings(db, req.settings, role) /* fx3: the manager edits the settings too */ : { ok: true, settings: await settings(db) };
    case 'toSurgery': return toSurgery(db, req.id);
    case 'taskDone': if (role === 'surgery' || role === 'doctor') { /* fix6b A5 */ const tk = await db.prepare('SELECT kind FROM tasks WHERE id=?').bind(String(req.id || '')).first(); if (!tk || !['numb', 'week', 'suture', 'uncover'].includes(tk.kind)) return { ok: false, error: role === 'doctor' ? 'این کار با پذیرش یا مشاور است؛ با ورود پزشک طرح درمان بسته نمی‌شود.' : 'این کار با ورود دستیار جراحی ممکن نیست.' }; } return taskDone(db, req);
    case 'setPhoto': if (role !== 'consultant' && role !== 'doctor') return { ok: false, error: 'فقط مشاور عکس بیمار را ثبت می‌کند.' }; return setPhoto(db, req);
    case 'surgSave': { const r = await once(db, req.sendId, () => surgSave(db, req), 'surgSave'); if (r && r.ok) await xlAuto(db, String(req.id || ''), tehranDay(req.session && req.session.at), req.by); return r; }
    case 'refundList': return refundList(db);
    case 'refundPay': return refundPay(db, req);
    case 'q9Allow': return once(db, req.sendId, () => q9Allow(db, req, role), 'q9Allow'); case 'm14Cat': return m14Cat(db, req, role); case 'm14Save': return m14Save(db, req, role); case 'q7Plan': return q7Plan(db, req, role); case 'pl10Brand': return pl10Brand(db, req, role); case 'fx4Allow': return once(db, req.sendId, () => fx4Allow(db, req, role), 'fx4Allow');
    case 'fx4Refund': return once(db, req.sendId, () => fx4Refund(db, req, role), 'fx4Refund');
    case 'fx4RefundCancel': return fx4RefundCancel(db, req, role);
    case 'bookUndo': return bookUndo(db, req);
    case 'posList': return posList(db);
    case 'posSave': return posSave(db, req);
    case 'events': return events(db, req, role);
    case 'evUndo': return evUndo(db, req);
    case 'surgStop': return surgStop(db, req);
    case 'settleDone': req._role = role; return once(db, req.sendId, () => settleDone(db, req), 'settleDone');
    case 'payAdd': return once(db, req.sendId, () => payAdd(db, req), 'payAdd');
    case 'paySet': return fx4PaySet(db, req, role);
    case 'prosSet': return prosSet(db, req);
    case 'prosMap': return prosMap(db, req);
    case 'prosAct': return prosAct(db, req);
    case 'fileAdd': return once(db, req.sendId, () => fileAdd(db, req), 'fileAdd');
    case 'fileGet': return fileGet(db, req);
    case 'fileDel': return fileDel(db, req);
    case 'userList': return userList(db);
    case 'userSave': return userSave(db, req);
    case 'auditList': return auditList(db, req);
    case 'prosList': { const r = await prosList(db); if (role === 'manager') r.items.forEach(x => { x.phone = ''; }); return r; }
    case 'labNew': return once(db, req.sendId, () => labNew(db, req), 'labNew');
    case 'labSet': { const r5 = await labSet(db, req, role); if (r5 && r5.ok && req.st === 'ready') { try { await l5AutoInv(db, req.lid); } catch (e) { } } return r5; }
    case 'lab4New': return once(db, req.sendId || req.lid, () => lab4New(db, req), 'lab4New');
    case 'lab4Pats': return lab4Pats(db, req);
    case 'lab4Find': return lab4Find(db, req);
    case 'lab5': return lab5(db, req, role);
    case 'labList': { try { await lab4Init(db); } catch (e) { } if (role === 'lab') { try { await l6Init(db); } catch (e) { } } const r = await labList(db, req.ver, role); if (role === 'lab' && r.ok) { r.me = await l2Me(db, req); r.dv = (await kvGet(db, 'l2ver')) || '0'; } return r; }
    case 'prosRef': return prosRef(db, req, role);
    case 'apptRef': return apptRef(db, req, role);
    case 'sendDoc': return sendDoc(db, req, role);
    case 'prosSess': { const r = await once(db, req.sendId || req.lid, () => prosSess(db, req), 'prosSess'); if (r && r.ok) await xlAuto(db, String(req.id || ''), tehranDay(), req.by); return r; }
    case 'labStart': return lab4Start(db, req);
    case 'labStep': return labStep(db, req);
    case 'labOrder': return labOrder(db, req, role);
    case 'labFile': return labFile(db, req, role);
    case 'labDefs': try { await lab4Init(db); } catch (e) { } return labDefs(db, req, role);
    case 'labRet': return labRet(db, req);
    case 'apptSave': return once(db, req.sendId, () => apptSave(db, req), 'apptSave');
    case 'oc': if (role !== 'oclin' && role !== 'accountant') return { ok: false, error: 'این بخش فقط برای ورود سایر کلینیک‌ها و حسابدار است.' }; return oc(db, req); /* oc1 */
    case 'apptSet': if (role === 'surgery') { const ap = await db.prepare('SELECT kind FROM appts WHERE id=?').bind(String(req.aid || '')).first(); if (!ap || (!req.sms && (ap.kind === 'visit' || ap.kind === 'other' || !['done', 'noshow', 'set'].includes(req.st) || (req.doc !== undefined && req.st !== 'done')))) return { ok: false, error: 'این کار با ورود پزشک ممکن نیست.' }; } { const r3 = await apptSet(db, req); if (r3 && r3.ok !== false && ['done', 'noshow', 'cancel'].includes(req.st)) await l3ClearAppt(db, req.aid); return r3; }
    case 'discharge': return discharge(db, req);
    case 'bookLost': { const r = await bookLost(db, req); if (r && r.ok !== false) { try { await fx3LostPay(db, req.id); } catch (e) { } } return r; }
    case 'apptList': { const r = await apptList(db, req); if (role === 'manager') r.items.forEach(x => { x.phone = ''; }); return r; }
    case 'undecided': { const u = await fx4UndCheck(db, req); if (u) return u; return once(db, req.sendId, () => undecided(db, req), 'undecided'); }
    case 'undecidedSet': { const r = await undecidedSet(db, req); if (r && r.ok !== false) { try { await fx3LostPay(db, req.id); } catch (e) { } } return r; }
    case 'patLink': return patLink(db, req);
    case 'stats': { if (S_CACHE.r && Date.now() - S_CACHE.t < 60000) return S_CACHE.r; const r = await stats(db); S_CACHE.t = Date.now(); S_CACHE.r = r; return r; }
    case 'intakeNew': return intakeNew(db, req);
    case 'intakeDel': return intakeDel(db, req);
    case 'rxGet': return rxGet(db);
    case 'rxSave': return rxSave(db, req, role);
    case 'rxGive': return rxGive(db, req);
    case 'winback': return winback(db);
    case 'wbSnooze': return wbSnooze(db, req);
    case 'attMe': return attMe(db, req);
    case 'attMark': return attMark(db, req);
    case 'attIps': return attIps(db, req);
    case 'attReport': return attReport(db, req);
    case 'perf': return perf(db, req);
    case 'expAdd': return once(db, req.sendId, () => expAdd(db, req, role), 'expAdd');
    case 'expDel': return expDel(db, req, role);
    case 'cashDay': return cashDay(db, req);
    case 'cashClose': return cashClose(db, req, role);
    case 'm1Rep': return m1Rep(db, req, role);
    case 'accReport': return accReport(db, req, role);
    default: if (/^fin[A-Z]/.test(String(req.action))) return finHandle(db, req, role); return { ok: false, error: 'عملیات ناشناخته' };
  }
}
