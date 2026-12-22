/* ---------- lab5 (owner, 2026-10-30): Hani sections in the lab cartable — definitions (accounts, boxes, staff, price lists), order lists + edit,
   «دفتر معین فاکتورها», comprehensive reports, general settings, file management (+ count-change notices) ---------- */
const L5_SEED = {"acc":[],"pl":[],"box":["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25","26","27","28","29","30","31","32","33","34","35","36","37","38","39","40","41","42","43","44","45","46","47","48","49","50"]};
const L5_SET0 = { lab_name: 'لابراتوار تخصصی حانی', phone1: '', phone2: '', address: '', national_id: '', economic_code: '', work_start: '08:00', work_end: '17:00', currency: 'ریال', vat: 0, auto_invoice: 1, color_required: 0, box_required: 0, def_acct: '', invoice_for: 'acct', bank: '' };
let L5_OK = false;
async function initLabAccountTables(db) {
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
async function loadLabSettings(db) { return Object.assign({}, L5_SET0, parse(await kvGet(db, 'l5set'), {}) || {}); }
const parseLabAmount = v => Math.max(0, Math.round(Number(String(v ?? '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[,،٬\s]/g, '')) || 0));
const getTehranDayOfTime = iso => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); } catch (e) { return String(iso || '').slice(0, 10); } };
const countLabBillingUnits = (d, u) => { const t = Array.isArray(d.teeth) ? d.teeth : []; if (u === 'item') return 1; if (u === 'jaw') return Math.max(1, new Set(t.map(k => /^[UL]/.test(k) ? k[0] : (Number(String(k)[0]) <= 2 ? 'U' : 'L'))).size); return Math.max(1, t.length); };
/* the account named by the order itself, its doctor, its clinic or the default account of the settings */
async function matchLabAccount(db, l, d, S, A) {
  if (d.acct && A.some(a => a.id === d.acct)) return d.acct;
  const doc = String(d.doc || '').replace(/^(دکتر|د\.)\s*/, '').trim();
  if (doc) { const m = A.find(a => a.active && a.name.replace(/^(دکتر|د\.)\s*/, '').trim() === doc); if (m) return m.id; }
  if (d.clinic) { const m = A.find(a => a.active && (a.name === d.clinic || a.name === 'کلینیک ' + d.clinic)); if (m) return m.id; }
  return l.plan ? (S.def_acct || '') : '';
}
/* the account that is billed for an order */
async function resolveLabAccount(db, l, d, S, A) {
  const id = await matchLabAccount(db, l, d, S, A);
  /* billing goes to the center when the doctor name matches a doctor under a center */
  if (d && d.acct && (A || []).some(a => a.id === d.acct)) return id;
  const a = (A || []).find(x => x.id === id); if (a && a.parent) { const p = A.find(x => x.id === a.parent && x.active); if (p) return p.id; } return id;
}
async function listLabAccounts(db) { return (await db.prepare('SELECT * FROM lab_acct ORDER BY active DESC, name').all()).results; }
async function priceLabOrder(db, l, d, acct, A) {
  const a = A.find(x => x.id === acct); if (!a || !a.plist) return { lines: [], note: a ? 'لیست قیمت ندارد' : 'طرف حساب ندارد' };
  const pl = await db.prepare('SELECT * FROM lab_plist WHERE id=?').bind(a.plist).first(); if (!pl) return { lines: [], note: 'لیست قیمت پیدا نشد' };
  const items = parse(pl.items, []) || [], wt = Number(d.wtid) || 0;
  const it = items.find(i => wt && (i.w || []).includes(wt));
  if (!it) return { lines: [], note: 'در لیست «' + pl.name + '» قیمتی برای این نوع کار نیست', plist: pl.name };
  const q = countLabBillingUnits(d, it.u), amt = Math.round(Number(it.p) * q + Number(it.b || 0));
  return { lines: [{ t: it.n + (it.v ? ' (' + it.v + ')' : ''), q, u: it.u, p: Number(it.p), b: Number(it.b || 0), amt }], plist: pl.name };
}
/* lab6, owner 2026-11-03: the invoice rows of the moein are made by makeLabInvoiceRows, one per order or per part; a deleted order gets none */
async function makeLabInvoice(db, lid, by, force) {
  await initLabInvoiceTables(db);
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const d = parse(l.data, {}) || {}; if (d.del) return { ok: false, error: 'این سفارش حذف شده است.' };
  return makeLabInvoiceRows(db, l, d, by, force);
}
function buildLabOrderRow(r, steps) {
  const h = (parse(r.pdata, {}) || {}).h || {}, d = parse(r.data, {}) || {}, S = steps || [];
  const cur = S.filter(s => s.st === 'pend' || s.st === 'acc').sort((a, b) => a.idx - b.idx)[0];
  return { id: r.id, plan: r.plan, name: r.name, st: r.st, due: r.due, created: r.created, upd: r.upd, data: d, no: r.no || null, age: h.age || '', doc: d.doc || h.doc || '', nf: r.nf || 0,
    cur: r.st === 'making' ? (cur ? cur.dname + (cur.st === 'acc' ? ' (پذیرفته‌شده' + (cur.acc_name ? ' · ' + cur.acc_name : '') + ')' : '') : 'همه‌ی مراحل انجام شد') : '', nsteps: S.length, ndone: S.filter(s => s.st === 'done' || s.st === 'skip').length,
    inv: r.inv_id ? { id: r.inv_id, no: r.inv_no, total: r.inv_total } : null, acct: r.acct_id || d.acct || '', acctName: r.acct_name || '' };
}
async function backfillLabAccounts(db) {
  const rows = (await db.prepare(`SELECT id, plan, data FROM labs WHERE json_extract(data,'$.acct') IS NULL LIMIT 400`).all()).results; if (!rows.length) return;
  const S = await loadLabSettings(db), A = await listLabAccounts(db), an = Object.fromEntries(A.map(a => [a.id, a.name])), ops = [];
  for (const r of rows) { const d = parse(r.data, {}) || {}; d.acct = await resolveLabAccount(db, r, d, S, A); if (d.acct) d.acctName = an[d.acct]; ops.push(db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), r.id)); }
  for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
}