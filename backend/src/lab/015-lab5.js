/* ---------- lab5 (owner, 2026-10-30): Hani sections in the lab cartable — definitions (accounts, boxes, staff, price lists), order lists + edit,
   «دفتر معین فاکتورها», comprehensive reports, general settings, file management (+ count-change notices) ---------- */
const L5_SEED = {"acc":[],"pl":[],"box":["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25","26","27","28","29","30","31","32","33","34","35","36","37","38","39","40","41","42","43","44","45","46","47","48","49","50"]};
const L5_SET0 = { lab_name: 'لابراتوار تخصصی حانی', phone1: '', phone2: '', address: '', national_id: '', economic_code: '', work_start: '08:00', work_end: '17:00', currency: 'ریال', vat: 0, auto_invoice: 1, color_required: 0, box_required: 0, def_acct: '', invoice_for: 'acct', bank: '' };
let L5_OK = false;
async function l5Init(db) {
  if (L5_OK) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS lab_acct (id TEXT PRIMARY KEY, name TEXT, kind TEXT, clinic TEXT, phone TEXT, code TEXT, plist INTEGER, note TEXT, active INTEGER, created TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS lab_plist (id INTEGER PRIMARY KEY, name TEXT, cur TEXT, items TEXT, active INTEGER, upd TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS lab_box (no TEXT PRIMARY KEY, note TEXT, active INTEGER, sort INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS lab_inv (id TEXT PRIMARY KEY, no INTEGER, lab TEXT, acct TEXT, at TEXT, day TEXT, lines TEXT, sum INTEGER, disc INTEGER, vat INTEGER, total INTEGER, st TEXT, note TEXT, by TEXT, upd TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS lab_pay (id TEXT PRIMARY KEY, acct TEXT, day TEXT, amount INTEGER, method TEXT, note TEXT, by TEXT, created TEXT, del INTEGER DEFAULT 0)'),
    db.prepare('CREATE INDEX IF NOT EXISTS lab_inv_acct ON lab_inv (acct, day)'), db.prepare('CREATE INDEX IF NOT EXISTS lab_inv_lab ON lab_inv (lab)'), db.prepare('CREATE INDEX IF NOT EXISTS lab_pay_acct ON lab_pay (acct, day)')]);
  if (!(await kvGet(db, 'l5seed'))) {
    const now = nowIso(), ops = [];
    for (const l of L5_SEED.pl) ops.push(db.prepare('INSERT OR IGNORE INTO lab_plist (id,name,cur,items,active,upd) VALUES (?,?,?,?,1,?)').bind(l.id, l.n, l.cur || 'ریال', JSON.stringify(l.it.map((i, k) => ({ n: i.n, v: i.v || '', u: i.u, p: i.p, b: i.b || 0, w: i.w || [], s: k }))), now));
    for (const a of L5_SEED.acc) ops.push(db.prepare('INSERT OR IGNORE INTO lab_acct (id,name,kind,clinic,phone,code,plist,note,active,created) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(a.id, a.n, /کلینیک|دانشگاه|خانه کارگر|لابراتوار/.test(a.n) ? 'clinic' : 'doctor', a.cl || '', a.ph || '', a.c || '', a.pl || null, 'از هانی', a.a ? 1 : 0, now));
    L5_SEED.box.forEach((n, i) => ops.push(db.prepare('INSERT OR IGNORE INTO lab_box (no,note,active,sort) VALUES (?,?,1,?)').bind(String(n), '', i)));
    ops.push(kvSet(db, 'l5seed', now));
    for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
  }
  L5_OK = true;
}
async function l5Set(db) { return Object.assign({}, L5_SET0, parse(await kvGet(db, 'l5set'), {}) || {}); }
const l5Num = v => Math.max(0, Math.round(Number(String(v ?? '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[,،٬\s]/g, '')) || 0));
const l5Day = iso => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); } catch (e) { return String(iso || '').slice(0, 10); } };
const l5Units = (d, u) => { const t = Array.isArray(d.teeth) ? d.teeth : []; if (u === 'item') return 1; if (u === 'jaw') return Math.max(1, new Set(t.map(k => /^[UL]/.test(k) ? k[0] : (Number(String(k)[0]) <= 2 ? 'U' : 'L'))).size); return Math.max(1, t.length); };
/* the account by the order's own choice, the doctor, the clinic or the default; used only by l5AcctOf */
async function l5AcctOfCore(db, l, d, S, A) {
  if (d.acct && A.some(a => a.id === d.acct)) return d.acct;
  const doc = String(d.doc || '').replace(/^(دکتر|د\.)\s*/, '').trim();
  if (doc) { const m = A.find(a => a.active && a.name.replace(/^(دکتر|د\.)\s*/, '').trim() === doc); if (m) return m.id; }
  if (d.clinic) { const m = A.find(a => a.active && (a.name === d.clinic || a.name === 'کلینیک ' + d.clinic)); if (m) return m.id; }
  return l.plan ? (S.def_acct || '') : '';
}
async function l5AcctOf(db, l, d, S, A) {
  const id = await l5AcctOfCore(db, l, d, S, A);
  /* lab8: billing goes to the center when the doctor name matches a doctor under a center */
  if (d && d.acct && (A || []).some(a => a.id === d.acct)) return id;
  const a = (A || []).find(x => x.id === id); if (a && a.parent) { const p = A.find(x => x.id === a.parent && x.active); if (p) return p.id; } return id;
}
async function l5Accts(db) { return (await db.prepare('SELECT * FROM lab_acct ORDER BY active DESC, name').all()).results; }
async function l5Price(db, l, d, acct, A) {
  const a = A.find(x => x.id === acct); if (!a || !a.plist) return { lines: [], note: a ? 'لیست قیمت ندارد' : 'طرف حساب ندارد' };
  const pl = await db.prepare('SELECT * FROM lab_plist WHERE id=?').bind(a.plist).first(); if (!pl) return { lines: [], note: 'لیست قیمت پیدا نشد' };
  const items = parse(pl.items, []) || [], wt = Number(d.wtid) || 0;
  const it = items.find(i => wt && (i.w || []).includes(wt));
  if (!it) return { lines: [], note: 'در لیست «' + pl.name + '» قیمتی برای این نوع کار نیست', plist: pl.name };
  const q = l5Units(d, it.u), amt = Math.round(Number(it.p) * q + Number(it.b || 0));
  return { lines: [{ t: it.n + (it.v ? ' (' + it.v + ')' : ''), q, u: it.u, p: Number(it.p), b: Number(it.b || 0), amt }], plist: pl.name };
}
/* lab6, owner 2026-11-03: the invoice rows of the moein are made by l6Make, one per order or per part; a deleted order gets none */
async function l5InvMake(db, lid, by, force) {
  await l6Init(db);
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const d = parse(l.data, {}) || {}; if (d.del) return { ok: false, error: 'این سفارش حذف شده است.' };
  return l6Make(db, l, d, by, force);
}
function l5Row(r, steps) {
  const h = (parse(r.pdata, {}) || {}).h || {}, d = parse(r.data, {}) || {}, S = steps || [];
  const cur = S.filter(s => s.st === 'pend' || s.st === 'acc').sort((a, b) => a.idx - b.idx)[0];
  return { id: r.id, plan: r.plan, name: r.name, st: r.st, due: r.due, created: r.created, upd: r.upd, data: d, no: r.no || null, age: h.age || '', doc: d.doc || h.doc || '', nf: r.nf || 0,
    cur: r.st === 'making' ? (cur ? cur.dname + (cur.st === 'acc' ? ' (پذیرفته‌شده' + (cur.acc_name ? ' · ' + cur.acc_name : '') + ')' : '') : 'همه‌ی مراحل انجام شد') : '', nsteps: S.length, ndone: S.filter(s => s.st === 'done' || s.st === 'skip').length,
    inv: r.inv_id ? { id: r.inv_id, no: r.inv_no, total: r.inv_total } : null, acct: r.acct_id || d.acct || '', acctName: r.acct_name || '' };
}
async function l5Backfill(db) {
  const rows = (await db.prepare(`SELECT id, plan, data FROM labs WHERE json_extract(data,'$.acct') IS NULL LIMIT 400`).all()).results; if (!rows.length) return;
  const S = await l5Set(db), A = await l5Accts(db), an = Object.fromEntries(A.map(a => [a.id, a.name])), ops = [];
  for (const r of rows) { const d = parse(r.data, {}) || {}; d.acct = await l5AcctOf(db, r, d, S, A); if (d.acct) d.acctName = an[d.acct]; ops.push(db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), r.id)); }
  for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
}
async function l5List(db, req) {
  await l5Backfill(db);
  const v = String(req.view || 'all'), W = ['1=1'], B = [];
  const V = { all: '', active: "l.st IN ('recv','making')", renewed: "(l.st='redo' OR COALESCE(json_extract(l.data,'$.redo'),0)>0 OR COALESCE(json_extract(l.data,'$.renew'),0)>0 OR EXISTS (SELECT 1 FROM lab_ret r WHERE r.lab=l.id))", done: "l.st IN ('ready','done')", edited: "COALESCE(json_extract(l.data,'$.edits'),0)>0", fresh: "l.st IN ('new','redo')", cancel: "l.st='cancel'" };
  if (V[v]) W.push(V[v]);
  const q = tcut(String(req.q || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/^#/, '').trim(), 60);
  if (q) { if (/^\d+$/.test(q)) { W.push('(l.no=? OR l.name LIKE ?)'); B.push(Number(q), '%' + q + '%'); } else { W.push("(l.name LIKE ? OR json_extract(l.data,'$.doc') LIKE ? OR json_extract(l.data,'$.clinic') LIKE ?)"); B.push('%' + q + '%', '%' + q + '%', '%' + q + '%'); } }
  if (isDay(req.from)) { W.push('l.created>=?'); B.push(req.from + 'T00:00:00'); }
  if (isDay(req.to)) { W.push('l.created<?'); B.push(addDaysTo(req.to, 1) + 'T00:00:00'); }
  if (req.acct) { W.push("json_extract(l.data,'$.acct')=?"); B.push(String(req.acct)); }
  if (req.wt) { W.push("CAST(json_extract(l.data,'$.wtid') AS INTEGER)=?"); B.push(Number(req.wt)); }
  if (req.st && LAB_ST.includes(req.st)) { W.push('l.st=?'); B.push(req.st); }
  const lim = Math.min(200, Number(req.limit) || 100), off = Math.max(0, Number(req.page || 0)) * lim;
  const base = `FROM labs l LEFT JOIN plans p ON p.id=l.plan LEFT JOIN lab_inv i ON i.lab=l.id AND i.st<>'void' LEFT JOIN lab_acct a ON a.id=COALESCE(json_extract(l.data,'$.acct'),i.acct) WHERE ${W.join(' AND ')}`;
  let rows = (await db.prepare(`SELECT l.*, p.data AS pdata, i.id AS inv_id, i.no AS inv_no, i.total AS inv_total, a.id AS acct_id, a.name AS acct_name, (SELECT COUNT(*) FROM lab_file f WHERE f.lab=l.id AND f.del=0 AND f.done=1) AS nf ${base} ORDER BY l.created DESC LIMIT ? OFFSET ?`).bind(...B, lim, off).all()).results;
  const total = (await db.prepare(`SELECT COUNT(*) n ${base}`).bind(...B).first()).n;
  const ids = rows.map(r => r.id), st = {};
  if (ids.length) for (const s of (await db.prepare(`SELECT * FROM lab_step WHERE lab IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results) (st[s.lab] = st[s.lab] || []).push(s);
  let items = rows.map(r => l5Row(r, st[r.id]));
  const r = { ok: true, items, total, page: Number(req.page || 0), lim };
  /* pk3: the notes addressed to the lab on the order cards */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) await pk3Attach(db, r.items); } catch (e) { console.error('pk3 l5List', e && e.message); }
  return r;
}
const addDaysTo = (day, n) => { const t = new Date(day + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
async function l5Edit(db, req, me) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const d = parse(l.data, {}) || {}, x = req.x || {}, ch = [], now = nowIso();
  const TK = v => /^([UL][RL][1-8]|[1-4][1-8])$/.test(v);
  const set = (k, v, lbl) => { if (v === undefined) return; const o = d[k] === undefined ? '' : d[k]; if (JSON.stringify(o) === JSON.stringify(v)) return; ch.push({ k, l: lbl, o: Array.isArray(o) ? o.join(' ') : String(o), n: Array.isArray(v) ? v.join(' ') : String(v) }); d[k] = v; };
  let name = l.name, due = l.due;
  if (x.name !== undefined) { const n = tcut(x.name, 80); if (n.length < 2) return { ok: false, error: 'نام بیمار را بنویسید.' }; if (n !== l.name) { ch.push({ k: 'name', l: 'نام بیمار', o: l.name, n }); name = n; } }
  if (x.due !== undefined) { if (!isDay(x.due)) return { ok: false, error: 'تاریخ تحویل را درست بنویسید.' }; if (x.due !== l.due) { ch.push({ k: 'due', l: 'تحویل', o: l.due, n: x.due }); due = x.due; } }
  if (x.acct !== undefined) { const a = x.acct ? await db.prepare('SELECT id,name FROM lab_acct WHERE id=?').bind(String(x.acct)).first() : null; if (x.acct && !a) return { ok: false, error: 'طرف حساب پیدا نشد.' }; set('acct', a ? a.id : '', 'طرف حساب'); if (a) d.acctName = a.name; }
  if (x.teeth !== undefined) { let t = (Array.isArray(x.teeth) ? x.teeth : []).map(v => tcut(v, 4)).filter(TK).slice(0, 32); const o = (d.teeth || []).length; if (t.slice().sort().join() === (d.teeth || []).slice().sort().join()) t = (d.teeth || []).slice(); set('teeth', t, 'دندان‌ها'); if (t.length !== o) d.cntChange = { from: o, to: t.length, at: now, by: tcut(me.name, 60), seen: 0 }; if (Array.isArray(d.pon)) d.pon = d.pon.filter(k => t.includes(k)); if (Array.isArray(d.parts) && d.parts.length) { d.parts.forEach(p => { p.teeth = (p.teeth || []).filter(k => t.includes(k)); }); t.filter(k => !d.parts.some(p => p.teeth.includes(k))).forEach(k => { const p = d.parts.find(q => q.teeth.some(z => z[0] === k[0])) || d.parts[d.parts.length - 1]; p.teeth.push(k); }); } }
  if (x.shade !== undefined) set('shade', tcut(x.shade, 20), 'رنگ');
  if (x.box !== undefined) set('box', tcut(l5Num(x.box) ? String(l5Num(x.box)) : '', 20), 'جعبه');
  if (x.note !== undefined) set('note', tcut(x.note, 1000), 'توضیح');
  if (x.doc !== undefined) set('doc', tcut(x.doc, 80), 'پزشک');
  if (x.prio !== undefined) set('prio', x.prio === 'urgent' ? 'urgent' : '', 'اولویت');
  if (x.wtid !== undefined && Number(x.wtid)) { const w = (await l2Defs(db)).wts.find(w => w.id === Number(x.wtid)); if (w && w.id !== Number(d.wtid)) { ch.push({ k: 'wt', l: 'نوع کار', o: d.wt || '', n: w.name }); d.wtid = w.id; d.wt = w.name; } }
  if (!ch.length) return { ok: true, same: true };
  d.edits = (Number(d.edits) || 0) + 1; d.editLog = (d.editLog || []).concat([{ at: now, by: tcut(me.name, 60), ch }]).slice(-30);
  const log = parse(l.log, []) || []; log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'ویرایش سفارش: ' + ch.map(c => c.l + ' «' + (c.o || '—') + '» ← «' + (c.n || '—') + '»').join('، '), lab: 1 });
  await db.batch([db.prepare('UPDATE labs SET name=?, due=?, data=?, log=?, upd=? WHERE id=?').bind(name, due, JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db)]);
  const inv = await db.prepare(`SELECT id FROM lab_inv WHERE lab=? AND st='open'`).bind(l.id).first(); if (inv && ch.some(c => ['acct', 'teeth', 'wt'].includes(c.k))) await l5InvMake(db, l.id, me.name, (me.sup && ch.some(c => ['acct', 'wt'].includes(c.k))) ? true : 'keep');
  return { ok: true, ch };
}
async function l5Ledger(db, req) {
  const acct = String(req.acct || ''), from = isDay(req.from) ? req.from : '', to = isDay(req.to) ? req.to : '';
  const a = await db.prepare('SELECT * FROM lab_acct WHERE id=?').bind(acct).first(); if (!a) return { ok: false, error: 'طرف حساب را انتخاب کنید.' };
  const inv = (await db.prepare(`SELECT i.*, l.no AS lno, l.name AS lname, json_extract(l.data,'$.wt') AS wt FROM lab_inv i LEFT JOIN labs l ON l.id=i.lab WHERE i.acct=? AND i.st<>'void' ORDER BY i.day, i.no`).bind(acct).all()).results;
  const pay = (await db.prepare('SELECT * FROM lab_pay WHERE acct=? AND del=0 ORDER BY day, created').bind(acct).all()).results;
  const R = inv.map(i => ({ day: i.day, kind: 'inv', id: i.id, no: i.no, t: 'فاکتور ' + i.no + ' — سفارش ' + (i.lno || '') + ' · ' + (i.lname || '') + (i.wt ? ' · ' + i.wt : ''), deb: i.total, cred: 0, lines: parse(i.lines, []), note: i.note, st: i.st }))
    .concat(pay.map(p => ({ day: p.day, kind: 'pay', id: p.id, t: 'دریافتی' + (p.method ? ' (' + p.method + ')' : '') + (p.note ? ' — ' + p.note : ''), deb: 0, cred: p.amount }))).sort((x, y) => x.day < y.day ? -1 : x.day > y.day ? 1 : (x.kind === 'inv' ? -1 : 1));
  let bal = 0, open = 0; const rows = [];
  for (const r of R) { if (from && r.day < from) { open += r.deb - r.cred; bal = open; continue; } if (to && r.day > to) continue; bal += r.deb - r.cred; rows.push(Object.assign(r, { bal })); }
  const tot = rows.reduce((s, r) => ({ deb: s.deb + r.deb, cred: s.cred + r.cred }), { deb: 0, cred: 0 });
  return { ok: true, acct: a, open, rows, deb: tot.deb, cred: tot.cred, bal: open + tot.deb - tot.cred };
}
async function l5Balances(db) {
  const r = (await db.prepare(`SELECT a.id, a.name, a.clinic, a.kind, a.active, (SELECT COALESCE(SUM(total),0) FROM lab_inv i WHERE i.acct=a.id AND i.st<>'void') AS deb, (SELECT COUNT(*) FROM lab_inv i WHERE i.acct=a.id AND i.st<>'void') AS n, (SELECT COALESCE(SUM(amount),0) FROM lab_pay p WHERE p.acct=a.id AND p.del=0) AS cred FROM lab_acct a ORDER BY a.name`).all()).results;
  return r.map(x => Object.assign(x, { bal: x.deb - x.cred }));
}
async function l5Report(db, req) {
  await l5Backfill(db);
  const from = isDay(req.from) ? req.from : addDaysTo(tehranDay(), -30), to = isDay(req.to) ? req.to : tehranDay(), F = from + 'T00:00:00', T = addDaysTo(to, 1) + 'T00:00:00';
  const labs = (await db.prepare('SELECT * FROM labs WHERE created>=? AND created<?').bind(F, T).all()).results.map(l => Object.assign(l, { d: parse(l.data, {}) || {} }));
  const S = await l5Set(db), A = await l5Accts(db), an = Object.fromEntries(A.map(a => [a.id, a.name]));
  const inc = (m, k, f) => { m[k] = m[k] || { k, n: 0, units: 0, late: 0, redo: 0, amt: 0 }; f(m[k]); };
  const byWt = {}, byAc = {}, bySt = {};
  const inv = (await db.prepare(`SELECT lab, total, acct FROM lab_inv WHERE st<>'void' AND day>=? AND day<=?`).bind(from, to).all()).results, invBy = inv.reduce((m, i) => { if (i.lab) m[i.lab] = (m[i.lab] || 0) + (i.total || 0); return m; }, {});
  for (const l of labs) {
    const d = l.d, ac = await l5AcctOf(db, l, d, S, A), late = l.due && ((['ready', 'done'].includes(l.st) ? l5Day(l.upd) : tehranDay()) > l.due) ? 1 : 0, redo = Number(d.redo) || 0, units = (d.teeth || []).length, amt = invBy[l.id] || 0;
    inc(byWt, d.wt || (d.for === 'tryin' ? 'رزین پیچ‌شونده' : '—'), m => { m.n++; m.units += units; m.late += late; m.redo += redo ? 1 : 0; m.amt += amt; });
    inc(byAc, an[ac] || (d.clinic ? 'کلینیک ' + d.clinic : '— بدون طرف حساب'), m => { m.n++; m.units += units; m.late += late; m.redo += redo ? 1 : 0; m.amt += amt; });
    bySt[l.st] = (bySt[l.st] || 0) + 1;
  }
  const steps = (await db.prepare(`SELECT dname, done_name, acc_at, done_at, st FROM lab_step WHERE st='done' AND done_at>=? AND done_at<?`).bind(F, T).all()).results;
  const byDept = {}, byStaff = {};
  for (const s of steps) { const mins = s.acc_at && s.done_at ? (Date.parse(s.done_at) - Date.parse(s.acc_at)) / 60000 : null;
    for (const [m, k] of [[byDept, s.dname || '—'], [byStaff, s.done_name || '—']]) { m[k] = m[k] || { k, n: 0, mins: 0, mn: 0 }; m[k].n++; if (mins !== null && mins >= 0) { m[k].mins += mins; m[k].mn++; } } }
  const rets = (await db.prepare(`SELECT kind, dname, designer, reason, wt FROM lab_ret WHERE at>=? AND at<? AND kind<>'client_return'`).bind(F, T).all()).results, byRet = {};
  for (const r of rets) { const k = 'برگشت داخلی: ' + (r.dname || '—') + (r.designer ? ' · طراح: ' + r.designer : ''); byRet[k] = (byRet[k] || 0) + 1; }
  const FOR_FA = { tryin: 'رزین پیچ‌شونده', rabt: 'رزین اباتمنت', deliv: 'کار نهایی', abut: 'اباتمنت' };
  for (const l of (await db.prepare('SELECT data, log FROM labs WHERE upd>=?').bind(F).all()).results) { const d = parse(l.data, {}) || {}; for (const e of (parse(l.log, []) || [])) if (e && e.st === 'redo' && e.at >= F && e.at < T) { const k = 'اصلاح از کلینیک: ' + (FOR_FA[d.redoFor || d.for] || d.wt || '—'); byRet[k] = (byRet[k] || 0) + 1; rets.push(1); } }
  const pays = (await db.prepare('SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM lab_pay WHERE del=0 AND day>=? AND day<=?').bind(from, to).first());
  const nowD = tehranDay(), open = (await db.prepare(`SELECT COUNT(*) n FROM labs WHERE st IN ('new','recv','making','redo')`).first()).n, lateOpen = (await db.prepare(`SELECT COUNT(*) n FROM labs WHERE st IN ('new','recv','making','redo') AND due<>'' AND due<?`).bind(nowD).first()).n;
  const V = o => Object.values(o).sort((a, b) => b.n - a.n);
  return { ok: true, from, to, n: labs.length, bySt, byWt: V(byWt), byAc: V(byAc), byDept: V(byDept).map(x => Object.assign(x, { avg: x.mn ? Math.round(x.mins / x.mn) : null })), byStaff: V(byStaff).map(x => Object.assign(x, { avg: x.mn ? Math.round(x.mins / x.mn) : null })),
    rets: rets.length, byRet: Object.entries(byRet).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n), invSum: inv.reduce((s, i) => s + (i.total || 0), 0), invN: inv.filter(i => i.lab).length, paySum: pays.s, payN: pays.n, open, lateOpen };
}
async function l5Files(db, req) {
  const W = ['f.del=0', 'f.done=1', "f.lab<>''"], B = [] /* up2: patient-file scans are not lab files */, q = tcut(String(req.q || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/^#/, '').trim(), 60);
  if (q) { if (/^\d+$/.test(q)) { W.push('(l.no=? OR f.name LIKE ?)'); B.push(Number(q), '%' + q + '%'); } else { W.push('(f.name LIKE ? OR l.name LIKE ?)'); B.push('%' + q + '%', '%' + q + '%'); } }
  if (req.kind) { W.push('f.kind=?'); B.push(tcut(req.kind, 20)); }
  const lim = 80, off = Math.max(0, Number(req.page || 0)) * lim, base = `FROM lab_file f LEFT JOIN labs l ON l.id=f.lab WHERE ${W.join(' AND ')}`;
  const rows = (await db.prepare(`SELECT f.id, f.lab, f.kind, f.name, f.size, f.gz, f.by, f.role, f.at, l.no, l.name AS pname, l.st, l.data ${base} ORDER BY f.at DESC LIMIT ? OFFSET ?`).bind(...B, lim, off).all()).results;
  const tot = await db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(f.size),0) s ${base}`).bind(...B).first();
  const kinds = (await db.prepare(`SELECT kind, COUNT(*) n, COALESCE(SUM(size),0) s FROM lab_file WHERE del=0 AND done=1 AND lab<>'' GROUP BY kind`).all()).results;
  const ids = [...new Set(rows.map(r => r.lab))], st = {};
  if (ids.length) for (const s of (await db.prepare(`SELECT * FROM lab_step WHERE lab IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results) (st[s.lab] = st[s.lab] || []).push(s);
  return { ok: true, total: tot.n, size: tot.s, kinds, files: rows.map(r => { const x = l5Row({ id: r.lab, st: r.st, data: r.data, name: r.pname, no: r.no }, st[r.lab]); return { id: r.id, lab: r.lab, kind: r.kind, name: r.name, size: r.size, by: r.by, at: r.at, no: r.no, pname: r.pname, st: r.st, cur: x.cur || (LAB_ST_FA[r.st] || r.st || '') }; }) };
}
const LAB_ST_FA = { new: 'سفارش تازه', recv: 'دریافت‌شده', making: 'در حال ساخت', ready: 'ارسال‌شده به کلینیک', redo: 'برگشت برای اصلاح', done: 'تحویل‌شده', cancel: 'لغو' };
/* lab5: the lab operations. Layers in run order, outer first: m40 here; then lab5Assign = m36; lab5Ops = m27, m26, m25; lab5Audit = lab5 ops / lab8 audit; lab5Core = the base. */
/* m40, owner 2026-11-17: a plain lab employee reaches only the orders referred to him */
async function lab5(db, req, role) { const op = String((req && req.op) || '');
  if (role === 'lab' && op === 'm40mine') { const me = await l2Me(db, req); if (!me.id) return { ok: true, items: [], days: 0 };
    const days = Math.max(0, Math.min(3650, Number(req.days) || 0)), since = days ? new Date(Date.now() - days * 864e5).toISOString() : '';
    const { results } = await db.prepare(`SELECT s.id AS sid, s.lab, s.dname, s.done_at, s.part, l.no, l.name, l.st, l.due, l.data FROM lab_step s JOIN labs l ON l.id=s.lab WHERE s.done_by=? AND s.st='done' AND COALESCE(s.done_at,'')>=? ORDER BY s.done_at DESC LIMIT 400`).bind(me.id, since).all();
    return { ok: true, days, items: results.map(x => { const d = parse(x.data, {}) || {}, p = x.part && (d.parts || []).find(v => v.p === x.part); return { sid: x.sid, lid: x.lab, no: x.no || null, name: x.name, st: x.st, due: x.due, dname: x.dname, at: x.done_at, part: p ? p.label : '', teeth: Array.isArray(d.teeth) ? d.teeth : [], wt: d.wtName || d.type || '', del: d.del ? 1 : 0 }; }) }; }
  const me = role === 'lab' ? await m40Me(db, req) : null;
  if (me) {
    if (op === 'boot') { const r = await lab5Assign(db, req, role); if (!r || !r.ok) return r; return { ok: true, set: { lab_name: (r.set || {}).lab_name || '' }, accts: [], plists: [], boxes: [], me: r.me, m40: 1 }; }
    if (op === 'bstats') return { ok: true, today: 0, month: 0, all: 0, docs: 0, accts: 0, m40: 1 };
    if (!M40_OPS[op]) return M40_NO; if (!req.lid || !(await m40Mine(db, me, req.lid))) return M40_NOT; req._m40in = 1; }
  return lab5Assign(db, req, role); }
/* m36, owner 2026-11-16: lab flow by referral — checks before acceptFor / finishAll, the referral moves on after; used only by lab5 */
async function lab5Assign(db, req, role) {
  const op = String((req && req.op) || '');
  if (role === 'lab' && req && req.lid && !L8_RO[op]) {
    await m36Mig(db);
    if (op === 'acceptFor') {
      if (!req.uid) return { ok: false, error: 'انجام‌دهنده را انتخاب کنید.' };
      const s = await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid || '')).first(); if (s && m36Fin(s)) return { ok: false, error: 'مرحله‌ی «' + s.dname + '» پذیرش ندارد؛ سفارش خودکار به «آماده‌ی خروج» می‌رود.' };
    }
    if (op === 'finishAll') {
      const F = (await l2Defs(db)).staff.filter(x => x.active), l9 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid)).first(), na = (parse(l9 && l9.data, {}) || {}).noauto || [], one = s => !na.includes(s.id) && F.filter(x => (x.depts || []).map(Number).includes(Number(s.dept))).length === 1;
      const bad = (await l2Steps(db, String(req.lid))).filter(s => !l2Done(s) && !m36Fin(s) && !s.asg && !m36Real(s.acc_by) && !one(s));
      if (bad.length) return { ok: false, error: 'این مرحله‌ها هنوز به کسی ارجاع نشده‌اند: ' + bad.map(s => '«' + s.dname + '»').join('، '), needAsg: 1 };
    }
  }
  const r = await lab5Ops(db, req, role);
  if (role === 'lab' && r && r.ok && req && req.lid && !L8_RO[op]) {
    try { const cur = await m36After(db, req.lid, { next: op === 'perf' ? req.next : '' }); if (cur && (op === 'perf' || op === 'finishAll') && r.all !== undefined || (cur && op === 'perf')) r.all = cur.all; } catch (e) { console.error('m36 after lab5', e && e.message); }
  }
  return r; }
/* lab5Ops: the m27, m26 and m25 layers of lab5; used only by lab5Assign */
async function lab5Ops(db, req, role) {
  const op = String((req && req.op) || '');
  /* m27, owner 2026-11-13: a step handed to an outside company — out / outBack / outs */
  if (op === 'out' || op === 'outBack' || op === 'outs') {
    if (role !== 'lab' && role !== 'manager') return { ok: false, error: 'این بخش برای لابراتوار است.' };
    await l5Init(db); const me = await l2Me(db, req), sup = role === 'manager' || (role === 'lab' && me.sup);
    if (!sup && !me.recep) return { ok: false, error: 'برون‌سپاری با حساب سرپرست یا پذیرش لابراتوار است.' };
    if (op === 'outs') { const st = req.st === 'out' || req.st === 'back' ? req.st : '', items = [];
      const R = (await db.prepare("SELECT id, no, name, st, data FROM labs WHERE json_valid(data) AND json_type(data,'$.outs')='object' AND json_extract(data,'$.del') IS NULL ORDER BY upd DESC LIMIT 3000").all()).results;
      for (const l of R) { const d = parse(l.data, {}) || {}; for (const [sid, o] of Object.entries(d.outs || {})) { if (!o || (st && o.st !== st)) continue; const day = String(o.at || '').slice(0, 10); if (isDay(req.from) && day < req.from) continue; if (isDay(req.to) && day > req.to) continue;
        items.push({ lid: l.id, sid, no: l.no, name: l.name || '', lst: l.st, doc: d.doc || '', acct: d.acctName || '', co: o.co, note: o.note || '', at: o.at, by: o.by || '', dname: o.dname || '', st: o.st, back_at: o.back_at || '', back_by: o.back_by || '' }); } }
      items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
      return { ok: true, items: items.slice(0, 1000), cos: [...new Set(items.map(x => x.co))].sort() }; }
    const lid = String(req.lid || ''), sid = String(req.sid || '');
    if (op === 'outBack') { const ok = await m27Back(db, lid, sid, me.name || 'لابراتوار', 0); return ok ? { ok: true } : { ok: false, error: 'این مرحله در برون‌سپاری نیست.' }; }
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(lid).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
    const d = parse(l.data, {}) || {}, log = parse(l.log, []) || []; if (d.del) return { ok: false, error: 'این سفارش حذف شده است.' };
    if (l.st !== 'making') return { ok: false, error: 'فقط مرحله‌ی سفارشِ در حال ساخت برون‌سپاری می‌شود.' };
    const s = (await l2Steps(db, l.id)).find(x => x.id === sid); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
    if (s.st !== 'pend' && s.st !== 'acc') return { ok: false, error: 'این مرحله تمام شده است.' };
    const co = tcut(String(req.co || '').trim(), 80), note = tcut(String(req.note || '').trim(), 300); if (co.length < 2) return { ok: false, error: 'نام شرکت یا لابراتوار بیرونی را بنویسید.' };
    d.outs = d.outs && typeof d.outs === 'object' ? d.outs : {}; if (d.outs[sid] && d.outs[sid].st === 'out') return { ok: false, error: 'این مرحله همین حالا در برون‌سپاری است (' + d.outs[sid].co + ').' };
    const now = nowIso(); d.outs[sid] = { co, note, at: now, by: tcut(me.name, 60), dept: s.dept, dname: s.dname || '', st: 'out' };
    log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'برون‌سپاری دپارتمان: ' + (s.dname || '') + ' → ' + co + (note ? ' — ' + note : ''), lab: 1 });
    await db.batch([db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db)]);
    return { ok: true, out: d.outs[sid] };
  }
  /* m26, owner 2026-11-13: account extra fields on acctSave; boxDelMany deletes several empty boxes */
  if (op === 'acctSave') { const x = (req && req.x) || {}, has = M26_EXT.some(([k]) => x['e_' + k] !== undefined); let ext = null;
    if (has) { ext = {}; for (const [k, n, num] of M26_EXT) { let v = tcut(String(x['e_' + k] ?? '').trim(), n); if (num) { v = m26En(v).replace(/[^\d+\-\s]/g, '').trim(); } if (v) ext[k] = v; }
      if (ext.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ext.email)) return { ok: false, error: 'نشانی ایمیل درست نیست.' }; }
    const r = await lab5Audit(db, req, role);
    if (r && r.ok && r.id && ext) { try { await db.prepare('ALTER TABLE lab_acct ADD COLUMN ext TEXT').run(); } catch (e) { } await db.prepare('UPDATE lab_acct SET ext=? WHERE id=?').bind(Object.keys(ext).length ? JSON.stringify(ext) : null, String(r.id)).run(); }
    return r; }
  if (op === 'boxDelMany') { await l5Init(db); const me = await l2Me(db, req), sup = role === 'manager' || (role === 'lab' && me.sup); if (!sup) return { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' };
    const nos = [...new Set((Array.isArray(req.nos) ? req.nos : []).map(v => tcut(m26En(v), 12)).filter(Boolean))].slice(0, 600); if (!nos.length) return { ok: false, error: 'جعبه‌ای انتخاب نشده است.' };
    const B = (await l8Boxes(db)).boxes, del = [], busy = [];
    for (const n of nos) { const b = B.find(x => String(x.no) === n && x.active); if (!b) continue; if (b.works.length) busy.push(n); else del.push(n); }
    for (let i = 0; i < del.length; i += 80) await db.batch(del.slice(i, i + 80).map(n => db.prepare('UPDATE lab_box SET active=0 WHERE no=?').bind(n)));
    return { ok: true, n: del.length, busy }; }
  /* m25, owner 2026-11-13: an order returned by the doctor: ret / retUndo; the renewals table: renewals */
  if (op === 'ret' || op === 'retUndo' || op === 'renewals') {
    if (role !== 'lab' && role !== 'manager') return { ok: false, error: 'این بخش برای لابراتوار است.' };
    await l5Init(db); try { await l6Init(db); } catch (e) { }
    const me = await l2Me(db, req), sup = role === 'manager' || (role === 'lab' && me.sup), now = nowIso();
    if (op === 'renewals') {
      const W = ["r.kind='refresh'"], B = [];
      if (isDay(req.from)) { W.push('r.day>=?'); B.push(req.from); } if (isDay(req.to)) { W.push('r.day<=?'); B.push(req.to); }
      const by = tcut(req.by, 60); if (by) { W.push('r.by=?'); B.push(by); }
      const items = (await db.prepare(`SELECT r.id, r.lab, r.at, r.day, r.by, r.reason, r.dname, r.no, r.name, json_extract(l.data,'$.acctName') AS acct, json_extract(l.data,'$.doc') AS doc FROM lab_ret r LEFT JOIN labs l ON l.id=r.lab WHERE ${W.join(' AND ')} ORDER BY r.at DESC LIMIT 1000`).bind(...B).all()).results;
      const staff = (await db.prepare("SELECT DISTINCT by FROM lab_ret WHERE kind='refresh' AND COALESCE(by,'')<>'' ORDER BY by").all()).results.map(x => x.by);
      return { ok: true, items, staff };
    }
    if (!sup && !me.recep) return { ok: false, error: 'مرجوع سفارش با حساب سرپرست یا پذیرش لابراتوار است.' };
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
    const d = parse(l.data, {}) || {}, log = parse(l.log, []) || []; if (d.del) return { ok: false, error: 'این سفارش حذف شده است؛ اول آن را برگردانید.' };
    if (op === 'ret') {
      if (!['ready', 'done'].includes(l.st)) return { ok: false, error: 'فقط سفارشی که به کلینیک ارسال یا تحویل شده مرجوع می‌شود.' };
      if (d.mrj) return { ok: false, error: 'این سفارش قبلاً مرجوع ثبت شده است.' };
      const free = req.free === true || req.free === 1 || req.free === '1', cost = free ? 0 : l5Num(req.cost), payer = req.payer === 'lab' ? 'lab' : 'acct', note = tcut(req.note, 300);
      if (!free && !(cost > 0)) return { ok: false, error: 'هزینه‌ی بازگشت را بنویسید یا «بازگشت رایگان» را انتخاب کنید.' };
      if (!free && payer === 'acct' && !d.acct) return { ok: false, error: 'طرف حساب این سفارش مشخص نیست؛ پرداخت‌کننده را «لابراتوار» بگذارید یا اول طرف حساب سفارش را تعیین کنید.' };
      const ops = []; let inv = '';
      if (!free && payer === 'acct') { inv = uuid(); const t = 'هزینه‌ی مرجوعی سفارش ' + (l.no || '');
        ops.push(db.prepare(`INSERT INTO lab_inv (id,no,lab,acct,at,day,lines,sum,disc,vat,total,st,note,by,upd,kind,mat,dpct) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM lab_inv),?,?,?,?,?,?,0,0,?,'open',?,?,?,'manual',0,0)`).bind(inv, l.id, String(d.acct), now, tehranDay(), JSON.stringify([{ t, q: 1, u: 'item', p: cost, b: 0, amt: cost }]), cost, cost, t, tcut(me.name, 60), now)); }
      d.mrj = { at: now, by: tcut(me.name, 60), free: free ? 1 : 0, cost, payer: free ? '' : payer, note, inv };
      log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'مرجوع سفارش: ' + (free ? 'بازگشت رایگان' : 'هزینه ' + cost + ' — پرداخت‌کننده: ' + (payer === 'lab' ? 'لابراتوار' : (d.acctName || 'طرف حساب'))) + (note ? ' — ' + note : ''), lab: 1 });
      ops.push(db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db));
      await db.batch(ops); return { ok: true, mrj: d.mrj };
    }
    /* retUndo */
    if (!sup) return { ok: false, error: 'لغو مرجوعی با حساب سرپرست لابراتوار است.' };
    if (!d.mrj) return { ok: false, error: 'این سفارش مرجوع ثبت نشده است.' };
    const ops = [];
    if (d.mrj.inv) { const i = await db.prepare('SELECT id, fac, st FROM lab_inv WHERE id=?').bind(String(d.mrj.inv)).first(); if (i && i.st !== 'void') { if (i.fac) return { ok: false, error: 'هزینه‌ی این مرجوعی در فاکتور صادرشده آمده است؛ اول آن فاکتور را باطل کنید.' }; ops.push(db.prepare("UPDATE lab_inv SET st='void', upd=? WHERE id=?").bind(now, i.id)); } }
    delete d.mrj; log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'لغو مرجوعی سفارش', lab: 1 });
    ops.push(db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db));
    await db.batch(ops); return { ok: true };
  }
  return lab5Audit(db, req, role);
}
/* lab5 ops, lab8: boxes, events, account delete/use, migration; the audit events after each change; used only by lab5Ops */
async function lab5Audit(db, req, role) {
  await l8Init(db);
  const op = String(req.op || ''), me = await l2Me(db, req), sup = role === 'manager' || (role === 'lab' && me.sup);
  const need = () => sup ? null : { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' };
  if (op === 'boxes') { const x = await l8Boxes(db); return Object.assign({ ok: true }, x); }
  if (op === 'ev') { const e = need(); if (e) return e; return l8EvList(db, req); }
  if (op === 'deptChange') { const r = await l8DeptChange(db, req, me, sup); if (r.ok && r._l8) { await l8Ev(db, req, req.lid, 'dept', r._l8); delete r._l8; } return r; }
  if (op === 'procUse') { const e = need(); if (e) return e; return Object.assign({ ok: true }, await l8ProcUse(db, Number(req.id) || 0)); }
  if (op === 'procDel') { const e = need(); if (e) return e; return l8ProcDel(db, req); }
  if (op === 'acctUse') { const e = need(); if (e) return e; const u = await l8AcctUse(db, String(req.id || '')); return u ? Object.assign({ ok: true }, u) : { ok: false, error: 'طرف حساب پیدا نشد.' }; }
  if (op === 'acctDel') { const e = need(); if (e) return e; const u = await l8AcctUse(db, String(req.id || '')); if (!u) return { ok: false, error: 'طرف حساب پیدا نشد.' };
    if (!u.used) { await db.prepare('DELETE FROM lab_acct WHERE id=?').bind(u.id).run(); return { ok: true, hard: 1 }; }
    await db.prepare('UPDATE lab_acct SET active=0, hid=1 WHERE id=?').bind(u.id).run(); return { ok: true, hard: 0, use: u }; }
  if (op === 'acctShow') { const e = need(); if (e) return e; await db.prepare('UPDATE lab_acct SET hid=0, active=1 WHERE id=?').bind(String(req.id || '')).run(); return { ok: true }; }
  if (op === 'migProp') { const e = need(); if (e) return e; return l8MigProp(db); }
  if (op === 'migRun') { const e = need(); if (e) return e; return l8MigRun(db, req); }
  if (op === 'acctSave') { const e = need(); if (e) return e; const x = req.x || {};
    if (x.parent !== undefined && x.parent !== '' && x.parent !== null) { const p = await db.prepare('SELECT id, parent FROM lab_acct WHERE id=?').bind(String(x.parent)).first(); if (!p || p.parent) return { ok: false, error: 'مرکز انتخاب‌شده درست نیست.' };
      if (x.id && String(x.id) === p.id) return { ok: false, error: 'یک طرف حساب زیر خودش نمی‌رود.' }; if (x.id && (await db.prepare('SELECT 1 x FROM lab_acct WHERE parent=?').bind(String(x.id)).first())) return { ok: false, error: 'این طرف حساب خودش پزشک‌هایی دارد و زیر مرکز دیگری نمی‌رود.' };
      req = Object.assign({}, req, { x: Object.assign({}, x, { kind: 'doctor' }) }); }
    const r = await lab5Core(db, req, role);
    if (r && r.ok && x.parent !== undefined) await db.prepare('UPDATE lab_acct SET parent=? WHERE id=?').bind(x.parent ? String(x.parent) : null, r.id).run();
    return r; }
  const L0 = req.lid ? await db.prepare('SELECT st, data FROM labs WHERE id=?').bind(String(req.lid)).first() : null, d0 = L0 ? parse(L0.data, {}) || {} : {};
  const s0 = req.sid ? await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid)).first() : null;
  const r = await lab5Core(db, req, role);
  if (r && r.ok && !r.same) {
    if (op === 'boot') { const x = await l8Boxes(db); r.boxes = x.boxes; }
    else if (op === 'edit') { if (req.x && req.x.acct !== undefined) await l8FillDoc(db, req.lid);
      const ch = r.ch || [], bx = ch.find(c => c.k === 'box'), rest = ch.filter(c => c.k !== 'box');
      if (bx) await l8Ev(db, req, req.lid, 'box', { detail: 'جعبه: ' + (bx.o || '—') + ' ← ' + (bx.n || '—') });
      if (rest.length) await l8Ev(db, req, req.lid, 'edit', { detail: rest.map(c => c.l + ': ' + (c.o || '—') + ' ← ' + (c.n || '—')).join('، ') }); }
    else if (op === 'del') await l8Ev(db, req, req.lid, 'del', { detail: tcut(req.reason, 300) });
    else if (op === 'undel') await l8Ev(db, req, req.lid, 'undel', {});
    else if (op === 'renew') await l8Ev(db, req, req.lid, 'renew', { detail: tcut(req.reason, 300) });
    else if (op === 'reproc') await l8Ev(db, req, req.lid, 'reproc', { detail: 'پروسه‌ی تازه: ' + ((d0.parts || []).length ? '' : '') + tcut(String(((await l2Defs(db)).procs.find(p => p.id === Number(req.proc)) || {}).name || ''), 80) + (req.note ? ' — ' + tcut(req.note, 200) : '') });
    else if (op === 'acceptFor' && s0) { const s1 = await db.prepare('SELECT acc_name FROM lab_step WHERE id=?').bind(s0.id).first(); await l8Ev(db, req, s0.lab, 'accept', { step: s0.dname, dept: String(s0.dept), detail: 'پذیرش برای ' + ((s1 && s1.acc_name) || '') }); }
    else if (op === 'perf' && s0 && r.dc < r.tot) await l8Ev(db, req, s0.lab, 'perf', { step: s0.dname, dept: String(s0.dept), detail: 'ثبت عملکرد: ' + r.dc + ' از ' + r.tot });
    else if (op === 'finishAll') await l8Ev(db, req, req.lid, 'finishAll', { detail: 'تکمیل همه‌ی مراحل' });
    else if (op === 'onote') await l8Ev(db, req, req.lid, 'note', { detail: tcut(req.text, 300) });
    else if (op === 'test') await l8Ev(db, req, req.lid, 'test', { detail: (Array.isArray(req.items) ? req.items.join('، ') : '') });
    else if (op === 'testClear') await l8Ev(db, req, req.lid, 'test', { detail: 'پایان تست' });
    else if (op === 'fileDel') { for (const id of (Array.isArray(req.ids) ? req.ids : []).slice(0, 200)) { const f = await db.prepare('SELECT lab, name FROM lab_file WHERE id=?').bind(String(id)).first(); if (f) await l8Ev(db, req, f.lab, 'fileDel', { detail: f.name }); } }
  }
  return r; }
/* lab5Core: the base lab5; used only by lab5Audit */
async function lab5Core(db, req, role) {
  await l5Init(db);
  const op = String(req.op || ''), me = await l2Me(db, req), sup = role === 'manager' || (role === 'lab' && me.sup);
  const need = () => sup ? null : { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' };
  if (op === 'boot') {
    const S = await l5Set(db), A = await l5Accts(db), P = (await db.prepare('SELECT * FROM lab_plist ORDER BY id').all()).results.map(p => Object.assign(p, { items: parse(p.items, []) }));
    const used = {}; for (const r of (await db.prepare(`SELECT no, json_extract(data,'$.box') AS box FROM labs WHERE st IN ('new','recv','making','redo') AND COALESCE(json_extract(data,'$.box'),'')<>''`).all()).results) used[String(r.box)] = r.no;
    const boxes = (await db.prepare('SELECT * FROM lab_box ORDER BY sort, CAST(no AS INTEGER)').all()).results.map(b => Object.assign(b, { used: used[b.no] || null }));
    return { ok: true, set: S, accts: A, plists: P, boxes, me: { id: me.id, name: me.name, sup: sup ? 1 : 0 } };
  }
  { const r6 = await lab6(db, req, role, me, sup); if (r6) return r6; }
  if (op === 'list') return l5List(db, req);
  if (op === 'edit') { { const l0 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (l0 && (parse(l0.data, {}) || {}).del) return { ok: false, error: 'این سفارش حذف شده است؛ اول آن را برگردانید.' }; } if (!(sup || me.recep)) return { ok: false, error: 'ویرایش سفارش با حساب سرپرست یا پذیرش لابراتوار است.' }; return l5Edit(db, req, me); }
  if (op === 'seen') { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: true }; const d = parse(l.data, {}) || {}; if (d.cntChange && !d.cntChange.seen) { d.cntChange.seen = 1; await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } return { ok: true }; }
  if (op === 'files') return l5Files(db, req);
  if (op === 'fileDel') { const e = need(); if (e) return e; const ids = (Array.isArray(req.ids) ? req.ids : []).map(String).slice(0, 200); if (!ids.length) return { ok: false, error: 'فایلی انتخاب نشده.' }; await db.batch(ids.map(id => db.prepare('UPDATE lab_file SET del=1 WHERE id=?').bind(id)).concat([lbump(db)])); return { ok: true, n: ids.length }; }
  if (op === 'report') { const e = need(); if (e) return e; return l5Report(db, req); }
  if (op === 'ledger') { const e = need(); if (e) return e; return l5Ledger(db, req); }
  if (op === 'balances') { const e = need(); if (e) return e; return { ok: true, items: await l5Balances(db) }; }
  if (op === 'inv') { const e = need(); if (e) return e; return l5InvMake(db, req.lid, me.name, !!req.force); }
  if (op === 'invGet') { const i = await db.prepare(`SELECT i.*, l.no AS lno, l.name AS lname, l.data AS ldata, a.name AS aname, a.clinic AS aclinic FROM lab_inv i LEFT JOIN labs l ON l.id=i.lab LEFT JOIN lab_acct a ON a.id=i.acct WHERE i.id=? OR (i.lab=? AND i.st<>'void')`).bind(String(req.id || ''), String(req.lid || '')).first(); if (!i) return { ok: false, error: 'فاکتور پیدا نشد.' }; return { ok: true, inv: Object.assign(i, { lines: parse(i.lines, []), ldata: parse(i.ldata, {}) }), set: await l5Set(db) }; }
  if (op === 'invSet') { const e = need(); if (e) return e; const i = await db.prepare('SELECT * FROM lab_inv WHERE id=?').bind(String(req.id || '')).first(); if (!i) return { ok: false, error: 'فاکتور پیدا نشد.' };
    if (req.void) { await db.prepare(`UPDATE lab_inv SET st='void', upd=? WHERE id=?`).bind(nowIso(), i.id).run(); return { ok: true }; }
    const lines = (Array.isArray(req.lines) ? req.lines : []).slice(0, 30).map(x => { const q = Math.max(0, Number(l5Num(x.q)) || 0), p = l5Num(x.p); return { t: tcut(x.t, 120), q, u: tcut(x.u, 10) || 'item', p, b: 0, amt: Math.round(q * p) }; }).filter(x => x.t);
    const S = await l5Set(db), sum = lines.reduce((s, x) => s + x.amt, 0), disc = Math.min(sum, l5Num(req.disc)), vat = Math.round((sum - disc) * (Number(S.vat) || 0) / 100);
    await db.prepare('UPDATE lab_inv SET lines=?, sum=?, disc=?, vat=?, total=?, note=?, upd=? WHERE id=?').bind(JSON.stringify(lines), sum, disc, vat, sum - disc + vat, tcut(req.note, 300), nowIso(), i.id).run(); return { ok: true }; }
  if (op === 'pay') { const e = need(); if (e) return e; const a = await db.prepare('SELECT id FROM lab_acct WHERE id=?').bind(String(req.acct || '')).first(); if (!a) return { ok: false, error: 'طرف حساب را انتخاب کنید.' };
    const amt = l5Num(req.amount); if (!amt) return { ok: false, error: 'مبلغ را بنویسید.' };
    await db.prepare('INSERT INTO lab_pay (id,acct,day,amount,method,note,by,created,del) VALUES (?,?,?,?,?,?,?,?,0)').bind(uuid(), a.id, isDay(req.day) ? req.day : tehranDay(), amt, tcut(req.method, 30), tcut(req.note, 200), tcut(me.name, 60), nowIso()).run(); return { ok: true }; }
  if (op === 'payDel') { const e = need(); if (e) return e; await db.prepare('UPDATE lab_pay SET del=1 WHERE id=?').bind(String(req.id || '')).run(); return { ok: true }; }
  if (op === 'acctSave') { const e = need(); if (e) return e; const x = req.x || {}, name = tcut(String(x.name || '').trim(), 80); if (name.length < 2) return { ok: false, error: 'نام طرف حساب را بنویسید.' };
    const pl = x.plist ? Number(x.plist) : null, id = x.id ? String(x.id) : 'a' + uuid().slice(0, 8), ex = x.id ? await db.prepare('SELECT id FROM lab_acct WHERE id=?').bind(id).first() : null;
    if (x.id && !ex) return { ok: false, error: 'طرف حساب پیدا نشد.' };
    const v = [name, x.kind === 'clinic' ? 'clinic' : 'doctor', tcut(x.clinic, 80), tcut(String(x.phone || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)), 20), tcut(x.code, 20), pl || null, tcut(x.note, 300), x.active === false || x.active === 0 || x.active === '0' ? 0 : 1];
    if (ex) await db.prepare('UPDATE lab_acct SET name=?, kind=?, clinic=?, phone=?, code=?, plist=?, note=?, active=? WHERE id=?').bind(...v, id).run();
    else await db.prepare('INSERT INTO lab_acct (name,kind,clinic,phone,code,plist,note,active,id,created) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(...v, id, nowIso()).run();
    return { ok: true, id }; }
  if (op === 'plistSave') { const e = need(); if (e) return e; const x = req.x || {}, name = tcut(x.name, 80); if (name.length < 2) return { ok: false, error: 'نام لیست قیمت را بنویسید.' };
    const items = (Array.isArray(x.items) ? x.items : []).slice(0, 80).map((i, k) => ({ n: tcut(i.n, 120), v: tcut(i.v, 60), u: ['tooth', 'jaw', 'item'].includes(i.u) ? i.u : 'tooth', p: l5Num(i.p), b: l5Num(i.b), w: (Array.isArray(i.w) ? i.w : []).map(Number).filter(Boolean).slice(0, 60), s: k })).filter(i => i.n);
    let id = Number(x.id) || 0; if (id) await db.prepare('UPDATE lab_plist SET name=?, cur=?, items=?, active=?, upd=? WHERE id=?').bind(name, x.cur === 'تومان' ? 'تومان' : 'ریال', JSON.stringify(items), x.active === 0 ? 0 : 1, nowIso(), id).run();
    else { id = ((await db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM lab_plist').first()).n); await db.prepare('INSERT INTO lab_plist (id,name,cur,items,active,upd) VALUES (?,?,?,?,1,?)').bind(id, name, x.cur === 'تومان' ? 'تومان' : 'ریال', JSON.stringify(items), nowIso()).run(); }
    return { ok: true, id }; }
  if (op === 'boxSave') { const e = need(); if (e) return e; const no = String(l5Num(req.no) || ''); if (!no || no === '0') return { ok: false, error: 'شماره جعبه را بنویسید.' }; await db.prepare('INSERT INTO lab_box (no,note,active,sort) VALUES (?,?,?,?) ON CONFLICT(no) DO UPDATE SET note=excluded.note, active=excluded.active').bind(no, tcut(req.note, 100), req.active === 0 ? 0 : 1, Number(no)).run(); return { ok: true }; }
  if (op === 'boxAdd') { const e = need(); if (e) return e; const a = l5Num(req.from), b = l5Num(req.to); if (!a || !b || b < a || b - a > 500) return { ok: false, error: 'بازه‌ی شماره‌ها درست نیست (حداکثر ۵۰۰ جعبه).' }; const ops = []; for (let n = a; n <= b; n++) ops.push(db.prepare('INSERT OR IGNORE INTO lab_box (no,note,active,sort) VALUES (?,?,1,?)').bind(String(n), '', n)); for (let i = 0; i < ops.length; i += 100) await db.batch(ops.slice(i, i + 100)); return { ok: true, n: ops.length }; }
  if (op === 'boxDel') { const e = need(); if (e) return e; await db.prepare('UPDATE lab_box SET active=0 WHERE no=?').bind(String(req.no || '')).run(); return { ok: true }; }
  if (op === 'staffSave') { const e = need(); if (e) return e; const x = req.x || {};
    if (x.pw) { /* sec8 L1 */ const k8 = 'pwset:' + ipKey(tcut(req._ip, 60) || 'x') + ':' + Math.floor(Date.now() / 9e5), now8 = Date.now(); if ((Number(await kvGet(db, k8)) || 0) >= 10) return { ok: false, error: 'تعداد تعیین رمز زیاد بود؛ ۱۵ دقیقه بعد دوباره امتحان کنید.' };
      await db.batch([db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(k8, now8), db.prepare(`DELETE FROM kv WHERE k LIKE 'pwset:%' AND t < ?`).bind(now8 - 36e5)]); }
    const old = x.id ? await db.prepare(`SELECT * FROM users WHERE id=? AND role='lab'`).bind(String(x.id)).first() : null; if (x.id && !old) return { ok: false, error: 'کارمند پیدا نشد.' };
    return userSave(db, { u: { id: old ? old.id : '', name: x.name, role: 'lab', pw: x.pw || '', active: x.active === false || x.active === 0 ? 0 : 1, lab: { depts: x.depts || [], sup: x.sup ? 1 : 0, recep: x.recep ? 1 : 0, designer: x.designer ? 1 : 0 } }, by: me.name }); }
  if (op === 'setSave') { const e = need(); if (e) return e; const x = req.x || {}, S = await l5Set(db), out = {};
    for (const k of Object.keys(L5_SET0)) { if (x[k] === undefined) { out[k] = S[k]; continue; } const d0 = L5_SET0[k]; out[k] = typeof d0 === 'number' ? Math.min(k === 'vat' ? 100 : 1e9, Math.max(0, Number(x[k]) || 0)) : tcut(String(x[k]), (k === 'address' || k === 'bank') ? 300 : 80); }
    await kvSet(db, 'l5set', JSON.stringify(out)).run(); return { ok: true }; }
  return { ok: false, error: 'درخواست نامعتبر' };
}
/* l5AutoInv: the automatic invoice when an order is sent. Layers in run order, outer first: fix7c B3, lab6, then the base. */
async function l5AutoInv(db, lid) {
  /* fix7c B3: no automatic invoice of 0 when the price list has no price for the work type; the supervisor issues it by hand */
  try {
    await l5Init(db); const S = await l5Set(db); if (!Number(S.auto_invoice)) return;
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(lid || '')).first(); if (!l) return;
    const d = parse(l.data, {}) || {}, A = await l5Accts(db), acct = await l5AcctOf(db, l, d, S, A);
    if (acct && !(await db.prepare(`SELECT 1 x FROM lab_inv WHERE lab=? AND st<>'void' LIMIT 1`).bind(l.id).first())) { const pr = await l5Price(db, l, d, acct, A); if (!pr.lines.length) return; }
  } catch (e) { console.error('fix7c inv', e && e.message); }
  /* lab6, owner 2026-11-03: the order keeps the time it was sent, readyAt */
  try { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(String(lid || '')).first(); if (l) { const d = parse(l.data, {}) || {}; d.readyAt = nowIso(); await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } } catch (e) { }
  /* base, lab5 */
  await l5Init(db); const S = await l5Set(db); if (Number(S.auto_invoice)) await l5InvMake(db, lid, 'خودکار', false);
}
