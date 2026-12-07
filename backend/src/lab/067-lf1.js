/* ---- lf1 (owner, 2026-11-09): «تعامل لابراتوار و پزشک» — the lab-feedback.ir project inside the implant site. The prosthesis doctor (login user «doctor»,
   دکتر سارا رهنما) reports which work of which clinic for which patient has a problem; the lab (user «lab») answers with the root cause; back and forth until
   the doctor approves. Login = tile «تعامل لابراتوار و پزشک» + username + password; the client sends 'lf|<user>|<password>' so these short passwords never
   match another section. Roles lfdoc / lflab only reach this section; the manager sees everything (read only) and changes the two passwords. ---- */
const LF_DEF = {}; /* dm1: no built-in passwords */
P7_KV.push('lfdoc', 'lflab');
MGR_ACTIONS.lfPw = 1; MGR_ACTIONS.lf = 1;
const LF_NAME = { lfdoc: 'دکتر سارا رهنما', lflab: 'لابراتوار' };
const LF_L = {
  clinics: ['کلینیک نمونه'],
  parts: ['اباتمنت', 'کار نهایی', 'Essix', 'PMMA', 'رزین پیچ‌شونده', 'رزین اباتمنت'],
  issues: ['کوتاه بودن فینیش', 'کانتکت باز', 'اکلوژن نامناسب', 'رنگ نامناسب', 'عدم نشست', 'شکستگی / ترک', 'فرم و آناتومی', 'ایراد پیچ / اتصال', 'سایر'],
  causes: ['قالب‌گیری', 'مواد', 'تکنسین', 'ارسال / حمل', 'خطای پزشک', 'سایر'],
  outcomes: ['اصلاح شد', 'ساخت مجدد', 'بدون ایراد لابراتوار'] };
/* who may do what, from which state → to which state */
const LF_ACT = {
  toDoc: { role: 'lflab', from: ['lab'], to: 'doc', label: 'پاسخ لابراتوار — بازگرداندن به پزشک' },
  close: { role: 'lflab', from: ['lab'], to: 'closed', label: 'پیگیری شد — خاتمه‌ی پرونده' },
  toLab: { role: 'lfdoc', from: ['doc'], to: 'lab', label: 'پاسخ پزشک — ارسال دوباره به لابراتوار' },
  ok: { role: 'lfdoc', from: ['closed'], to: 'closed', label: 'تأیید نهایی پزشک (رضایت)' },
  nok: { role: 'lfdoc', from: ['closed'], to: 'lab', label: 'نارضایتی پزشک — بازگشت به لابراتوار' } };
const LF_TEETH = new Set([11, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28, 31, 32, 33, 34, 35, 36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48]);
const lfS = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
let LF_READY = false;
async function lfInit(db) {
  if (LF_READY) return;
  await db.batch([db.prepare('CREATE TABLE IF NOT EXISTS lf_case (id TEXT PRIMARY KEY, no INTEGER UNIQUE, st TEXT, at TEXT, upd TEXT, data TEXT)'),
    db.prepare('CREATE INDEX IF NOT EXISTS lf_case_upd ON lf_case (upd)'),
    db.prepare('CREATE TABLE IF NOT EXISTS lf_img (id TEXT PRIMARY KEY, cs TEXT, at TEXT, d TEXT)'),
    db.prepare('CREATE INDEX IF NOT EXISTS lf_img_cs ON lf_img (cs)')]);
  LF_READY = true;
}
const lfRow = r => { const d = parse(r.data, {}) || {}; return Object.assign(d, { id: r.id, no: r.no, st: r.st, at: r.at, upd: r.upd }); };
async function lfGet(db, id) { const r = await db.prepare('SELECT * FROM lf_case WHERE id=?').bind(lfS(id, 60)).first(); return r ? lfRow(r) : null; }
async function lfPut(db, c) { const { id, no, st, at, upd, ...d } = c; await db.prepare('UPDATE lf_case SET st=?, upd=?, data=? WHERE id=?').bind(st, upd, JSON.stringify(d), id).run(); }
/* photos: data URLs (jpeg/png/webp), up to 6 per message, ~800 KB each after the phone shrinks them */
function lfImgs(a) {
  const L = Array.isArray(a) ? a : []; if (L.length > 6) return { error: 'حداکثر ۶ عکس در هر پیام.' };
  for (const d of L) { if (typeof d !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(d)) return { error: 'فایل عکس معتبر نیست؛ فقط عکس (jpg / png / webp).' }; if (d.length > 1100000) return { error: 'حجم یکی از عکس‌ها زیاد است.' }; }
  return { list: L };
}
async function lfStore(db, cs, list, now) { const ids = []; const ops = []; for (const d of list) { const id = uuid(); ids.push(id); ops.push(db.prepare('INSERT INTO lf_img (id, cs, at, d) VALUES (?,?,?,?)').bind(id, cs, now, d)); } if (ops.length) await db.batch(ops); return ids; }
async function lfRoute(db, req, role) {
  if (req.action === 'ping') {
    const s = await settings(db); s.prices = {}; s.recep = []; s.consent = ''; s.recipient = ''; s.docs = []; s.assts = []; s.surgeon = ''; s.catalog = [];
    return { ok: true, role, user: LF_NAME[role] || '', settings: s, sender: '', queue: { ok: true, ver: '0', items: [] } };
  }
  if (req.action === 'lf') return lf(db, req, role);
  return { ok: false, error: 'این کار با ورود تعامل لابراتوار و پزشک ممکن نیست.' };
}
async function lf(db, req, role) {
  const op = String((req && req.op) || 'list');
  /* m20 (owner, 2026-11-12): the observer «ناظر» (lfnazer) only reads; the lab can also open a case (data.from = 'lab', starts at «منتظر پاسخ پزشک», issue kinds LF_L.labIssues) */
  if (role === 'lfnazer' && op !== 'list' && op !== 'img') return { ok: false, error: 'ناظر این بخش را فقط می‌بیند.' };
  if (op === 'new' && role === 'lflab') { await lfInit(db); const now = nowIso();
    const clinic = lfS(req.clinic, 60), patient = lfS(req.patient, 120), part = lfS(req.part, 60), issue = lfS(req.issue, 60), desc = lfS(req.desc, 4000);
    const teeth = [...new Set((Array.isArray(req.teeth) ? req.teeth : []).map(Number).filter(n => LF_TEETH.has(n)))].sort((a, b) => a - b);
    if (!LF_L.clinics.includes(clinic)) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
    if (!patient) return { ok: false, error: 'نام بیمار را بنویسید.' };
    if (!LF_L.parts.includes(part)) return { ok: false, error: 'نوع کار را انتخاب کنید.' };
    if (!LF_L.labIssues.includes(issue)) return { ok: false, error: 'نوع ایراد را انتخاب کنید.' };
    if (!teeth.length) return { ok: false, error: 'دست‌کم یک دندان را انتخاب کنید.' };
    if (!desc) return { ok: false, error: 'توضیح ایراد را بنویسید.' };
    const im = lfImgs(req.images); if (im.error) return { ok: false, error: im.error };
    const id = uuid(), images = await lfStore(db, id, im.list, now), P = req.pt && typeof req.pt === 'object' ? req.pt : {};
    const d = { from: 'lab', clinic, patient, part, issue, teeth, pt: Object.fromEntries(teeth.map(t => [t, P[t] === 'p' || P[String(t)] === 'p' ? 'p' : 'a'])), desc, pri: req.pri === 'urgent' ? 'urgent' : 'normal', doctor: LF_NAME.lfdoc, images, labSince: '', closedAt: '', outcome: '', verdict: '', verdictAt: '', cause: '',
      shipped: null, received: null, seen: { lflab: now }, thread: [{ role: 'lflab', by: LF_NAME.lflab, act: 'ثبت ایراد از طرف لابراتوار و ارسال به پزشک', text: desc, images, at: now }] };
    for (let i = 0; i < 5; i++) { const n = await db.prepare('SELECT COALESCE(MAX(no), 0) + 1 AS n FROM lf_case').first();
      try { await db.prepare('INSERT INTO lf_case (id, no, st, at, upd, data) VALUES (?,?,?,?,?,?)').bind(id, n.n, 'doc', now, now, JSON.stringify(d)).run(); return { ok: true, id, no: n.n }; }
      catch (e) { if (!/UNIQUE/i.test(String(e && e.message)) || i === 4) throw e; } } }
  /* lf2 (owner, 2026-11-09): each tooth of a new case is an abutment or a pontic (data.pt {tooth: 'a'|'p'}); the lab's root cause «سایر» needs the cause typed (entry.causeTxt, case.causeTxt) */
  let ctx = '';
  if (op === 'act' && role === 'lflab' && String(req.cause || '').trim() === 'سایر') { ctx = lfS(req.causeTxt, 200); if (!ctx) return { ok: false, error: 'علت «سایر» را بنویسید.' }; }
  const r = await lfCore(db, req, role);
  if (!r || !r.ok) return r;
  if (op === 'new' && r.id) { const c = await lfGet(db, r.id); if (c) { const P = req.pt && typeof req.pt === 'object' ? req.pt : {}; c.pt = Object.fromEntries((c.teeth || []).map(t => [t, P[t] === 'p' || P[String(t)] === 'p' ? 'p' : 'a'])); await lfPut(db, c); } }
  if (op === 'act' && role === 'lflab') { const c = await lfGet(db, req.id); if (c) { const e = c.thread[c.thread.length - 1]; if (e && e.role === 'lflab') { if (ctx) e.causeTxt = ctx; else delete e.causeTxt; } c.causeTxt = ctx; await lfPut(db, c); } }
  return r;
}
/* lf1 base of lf (called only by lf) */
async function lfCore(db, req, role) {
  await lfInit(db); const op = String(req.op || 'list'), now = nowIso();
  if (role === 'manager' && op !== 'list' && op !== 'img') return { ok: false, error: 'مدیر این بخش را فقط می‌بیند.' };
  if (op === 'list') { const { results } = await db.prepare('SELECT * FROM lf_case ORDER BY upd DESC LIMIT 3000').all(); return { ok: true, cases: results.map(lfRow), lists: LF_L, me: role }; }
  if (op === 'img') { const r = await db.prepare('SELECT d FROM lf_img WHERE id=?').bind(lfS(req.id, 60)).first(); return r ? { ok: true, d: r.d } : { ok: false, error: 'عکس پیدا نشد.' }; }
  if (op === 'new') {
    if (role !== 'lfdoc') return { ok: false, error: 'فقط پزشک پرونده‌ی تازه ثبت می‌کند.' };
    const clinic = lfS(req.clinic, 60), patient = lfS(req.patient, 120), part = lfS(req.part, 60), issue = lfS(req.issue, 60), desc = lfS(req.desc, 4000);
    const teeth = [...new Set((Array.isArray(req.teeth) ? req.teeth : []).map(Number).filter(n => LF_TEETH.has(n)))].sort((a, b) => a - b);
    if (!LF_L.clinics.includes(clinic)) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
    if (!patient) return { ok: false, error: 'نام بیمار را بنویسید.' };
    if (!LF_L.parts.includes(part)) return { ok: false, error: 'نوع کار را انتخاب کنید.' };
    if (!LF_L.issues.includes(issue)) return { ok: false, error: 'نوع ایراد را انتخاب کنید.' };
    if (!teeth.length) return { ok: false, error: 'دست‌کم یک دندان را انتخاب کنید.' };
    if (!desc) return { ok: false, error: 'توضیح ایراد را بنویسید.' };
    const im = lfImgs(req.images); if (im.error) return { ok: false, error: im.error };
    const id = uuid(), ship = !!req.ship, images = await lfStore(db, id, im.list, now);
    const d = { clinic, patient, part, issue, teeth, desc, pri: req.pri === 'urgent' ? 'urgent' : 'normal', doctor: LF_NAME.lfdoc, images, labSince: now, closedAt: '', outcome: '', verdict: '', verdictAt: '', cause: '',
      shipped: ship ? { at: now, by: LF_NAME.lfdoc } : null, received: null, seen: { lfdoc: now },
      thread: [{ role: 'lfdoc', by: LF_NAME.lfdoc, act: 'ثبت مشکل و ارسال به لابراتوار' + (ship ? ' (کار فیزیکی هم فرستاده شد)' : ''), text: desc, images, at: now }] };
    for (let i = 0; i < 5; i++) {
      const n = await db.prepare('SELECT COALESCE(MAX(no), 0) + 1 AS n FROM lf_case').first();
      try { await db.prepare('INSERT INTO lf_case (id, no, st, at, upd, data) VALUES (?,?,?,?,?,?)').bind(id, n.n, 'lab', now, now, JSON.stringify(d)).run(); return { ok: true, id, no: n.n }; }
      catch (e) { if (!/UNIQUE/i.test(String(e && e.message)) || i === 4) throw e; }
    }
  }
  const c = await lfGet(db, req.id); if (!c) return { ok: false, error: 'پرونده پیدا نشد.' };
  if (op === 'seen') { c.seen = Object.assign({}, c.seen || {}, { [role]: now }); await db.prepare('UPDATE lf_case SET data=? WHERE id=?').bind(JSON.stringify((({ id, no, st, at, upd, ...d }) => d)(c)), c.id).run(); return { ok: true }; }
  if (op === 'ship') {
    if (c.st === 'closed') return { ok: false, error: 'پرونده خاتمه یافته است.' };
    const f = req.field === 'received' ? 'received' : 'shipped';
    if (f === 'shipped' && role !== 'lfdoc') return { ok: false, error: 'ارسال کار فیزیکی را پزشک ثبت می‌کند.' };
    if (f === 'received' && role !== 'lflab') return { ok: false, error: 'دریافت کار فیزیکی را لابراتوار ثبت می‌کند.' };
    if (c[f]) return { ok: false, error: 'قبلاً ثبت شده است.' };
    c[f] = { at: now, by: LF_NAME[role] }; c.thread.push({ role, by: LF_NAME[role], act: f === 'shipped' ? 'کار فیزیکی به لابراتوار فرستاده شد' : 'کار فیزیکی در لابراتوار دریافت شد', text: '', images: [], at: now });
    c.upd = now; c.seen = Object.assign({}, c.seen || {}, { [role]: now }); await lfPut(db, c); return { ok: true };
  }
  if (op === 'act') {
    const k = String(req.k || ''), a = LF_ACT[k]; if (!a) return { ok: false, error: 'درخواست نامعتبر' };
    if (a.role !== role) return { ok: false, error: 'این کار با این ورود ممکن نیست.' };
    if (!a.from.includes(c.st) || ((k === 'ok' || k === 'nok') && c.verdict)) return { ok: false, error: 'پرونده در این مرحله نیست؛ صفحه را تازه کنید.' };
    const text = lfS(req.text, 4000), cause = lfS(req.cause, 60), outcome = lfS(req.outcome, 60);
    if (role === 'lflab' && !LF_L.causes.includes(cause)) return { ok: false, error: 'علت اصلی ایراد را انتخاب کنید.' };
    if (k === 'close' && !LF_L.outcomes.includes(outcome)) return { ok: false, error: 'نتیجه‌ی خاتمه را انتخاب کنید.' };
    if (!text && k !== 'close' && k !== 'ok') return { ok: false, error: k === 'nok' ? 'دلیل نارضایتی را بنویسید.' : 'متن پاسخ را بنویسید.' };
    const im = lfImgs(req.images); if (im.error) return { ok: false, error: im.error };
    const images = await lfStore(db, c.id, im.list, now);
    const e = { role, by: LF_NAME[role], act: a.label, text, images, at: now }; if (role === 'lflab') e.cause = cause; if (k === 'close') e.outcome = outcome;
    c.thread.push(e); c.st = a.to; c.upd = now; c.seen = { [role]: now };
    if (role === 'lflab') c.cause = cause;
    if (a.to === 'lab') c.labSince = now;
    if (k === 'close') { c.closedAt = now; c.outcome = outcome; c.verdict = ''; c.verdictAt = ''; }
    else if (k === 'ok') { c.verdict = 'ok'; c.verdictAt = now; }
    else if (k === 'nok') { c.verdict = ''; c.verdictAt = ''; c.closedAt = ''; c.outcome = ''; }
    await lfPut(db, c); return { ok: true, st: c.st };
  }
  return { ok: false, error: 'درخواست نامعتبر' };
}
/* manager: the two passwords (at least 4 characters, as the owner asked) */
async function lfPw(db, req) {
  /* m20: the observer's password (user «Nazer», role lfnazer) */
  if (req && req.who === 'nazer') { const pw = String(req.pw || ''); if (pw.length < 4 || pw.length > 100) return { ok: false, error: 'رمز حداقل ۴ حرف باشد.' };
    await kvSet(db, 'pw:lfnazer', await p7Hash('lf|nazer|' + pw)).run(); PW_CACHE.clear(); return { ok: true }; }
  const who = req.who === 'lab' ? 'lab' : req.who === 'doctor' ? 'doctor' : ''; const pw = String(req.pw || '');
  if (!who) return { ok: false, error: 'درخواست نامعتبر' };
  if (pw.length < 4 || pw.length > 100) return { ok: false, error: 'رمز حداقل ۴ حرف باشد.' };
  await kvSet(db, 'pw:' + (who === 'lab' ? 'lflab' : 'lfdoc'), await p7Hash('lf|' + who + '|' + pw)).run();
  PW_CACHE.clear(); return { ok: true };
}
/* backups: the export carries both tables; the import (nightly copy to Cloudflare) stores them */
{ const _b = backupAll; backupAll = async function (db) { const r = await _b.apply(this, arguments); try { await lfInit(db); if (r && r.tables) { r.tables.lf_case = (await db.prepare('SELECT * FROM lf_case').all()).results; r.tables.lf_img = (await db.prepare('SELECT * FROM lf_img').all()).results; } } catch (e) { } return r; }; }
{ const _i = importAll; importAll = async function (db, req) {
  if (Array.isArray(req.count)) return _i.apply(this, arguments);
  const T = req.tables || {}, W = Array.isArray(req.wipe) ? req.wipe : [], C = { lf_case: ['id', 'no', 'st', 'at', 'upd', 'data'], lf_img: ['id', 'cs', 'at', 'd'] };
  const mine = Object.keys(C).filter(t => Array.isArray(T[t]) || W.includes(t));
  if (mine.length) { await lfInit(db); const ops = [];
    for (const t of mine) { if (W.includes(t)) ops.push(db.prepare('DELETE FROM ' + t)); for (const o of (Array.isArray(T[t]) ? T[t] : [])) if (o && o.id) ops.push(db.prepare(`INSERT OR REPLACE INTO ${t} (${C[t].join(',')}) VALUES (${C[t].map(() => '?').join(',')})`).bind(...C[t].map(k => o[k] === undefined ? null : o[k]))); }
    for (let i = 0; i < ops.length; i += 50) await db.batch(ops.slice(i, i + 50)); }
  const rest = Object.assign({}, req, { tables: Object.fromEntries(Object.entries(T).filter(([t]) => !C[t])), wipe: W.filter(t => !C[t]) });
  if (mine.length && !Object.keys(rest.tables).length && !rest.wipe.length && !Array.isArray(req.items) && !req.settings) return { ok: true, n: 0 };
  return _i.call(this, db, rest);
}; }
