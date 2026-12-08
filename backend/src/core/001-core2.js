const BACKUP_HASH='5207ac39d165db6611f4351303f5b6116bc68741fff16a3cddb9c4433e8be463';
/* dm1: the embedded copy of the server source is not shipped in the demo */
/* ---- implant-plan API on Cloudflare Workers + D1 (same protocol as the Apps Script doPost) ---- */
const ROLE_Q = { doctor: ['waiting', 'reviewing'], consultant: ['consult', 'consulting'], staff: ['waiting', 'reviewing', 'consult', 'consulting', 'surgery'], surgery: ['surgery'], manager: ['waiting', 'reviewing', 'consult', 'consulting', 'surgery'] };
const STAFF_ACTIONS = { sendDoc: 1, apptRef: 1, finXlForm: 1, finXlWork: 1, prosRef: 1, labOrder: 1, labFile: 1, labDefs: 1, prosAct: 1, events: 1, evUndo: 1, surgStop: 1, posList: 1, bookUndo: 1, refundList: 1, pdfFull: 1, bookLost: 1, discharge: 1, rxGet: 1, rxGive: 1, finInvSave: 1, finSuggest: 1, finInvList: 1, finCatalog: 1, intakeNew: 1, intakeDel: 1, winback: 1, wbSnooze: 1, attMe: 1, attMark: 1, undecidedSet: 1, ping: 1, list: 1, get: 1, queue: 1, queueAdd: 1, queueUpdate: 1, queueReopen: 1, queueDelete: 1, toSurgery: 1, taskDone: 1, apptSave: 1, apptSet: 1, apptList: 1, prosSet: 1, prosList: 1, labList: 1, labSet: 1, patLink: 1, settleDone: 1, prosMap: 1, fileAdd: 1, fileGet: 1, fileDel: 1, fxNote: 1, fxFile: 1, fxArc: 1, fx4Allow: 1, fx5SurgCancel: 1, payAdd: 1, paySet: 1 /* fin1: reception receives the patient's money */, arc6Meta: 1, fx7aLeft: 1, fx7aName: 1, pl10Brand: 1, q7Plan: 1, q9Allow: 1, m50PayMode: 1, m51Dup: 1, m52SurgDisc: 1, m54Pat: 1, m54Surg: 1, m54Close: 1, lb: 1, dm6: 1 /* dm6: dm6Route decides per operation */ };
const SURG_ACTIONS = { finXlWork: 1, finCatalog: 1, prosSess: 1, prosRef: 1, labOrder: 1, labFile: 1, labDefs: 1, prosAct: 1, events: 1, pdfFull: 1, rxGet: 1, rxGive: 1, attMe: 1, attMark: 1, ping: 1, list: 1, get: 1, queue: 1, surgSave: 1, invGet: 1, prosSet: 1, prosMap: 1, fileGet: 1, prosList: 1, labNew: 1, labSet: 1, labList: 1, apptList: 1, apptSet: 1, taskDone: 1, fxNote: 1, fx5SurgCancel: 1, arc6Meta: 1, surgEdit: 1, surgEditList: 1, m54Pat: 1, m54Surg: 1, dm6: 1 /* dm6 */ };
const MGR_ACTIONS = { m1Rep: 1, lab5: 1, inv3: 1, labOrder: 1, labFile: 1, labDefs: 1, labRet: 1, mgrReport: 1, invReport: 1, invPo: 1, invBudget: 1, events: 1, settings: 1, posList: 1, posSave: 1, refundList: 1, pdfFull: 1, queue: 1, attMe: 1, attMark: 1, attIps: 1, attReport: 1, perf: 1, expAdd: 1, expDel: 1, cashDay: 1, accReport: 1, ping: 1, list: 1, get: 1, stats: 1, fileGet: 1, userList: 1, userSave: 1, auditList: 1, apptList: 1, prosList: 1, labList: 1, invGet: 1, fxNote: 1, fx4Allow: 1, arc6Meta: 1, lfPw: 1, lf: 1, m14Cat: 1, m14Save: 1, pwShared: 1, pwSharedGet: 1, surgFix: 1, m43Get: 1, m43Save: 1, m43Apply: 1, m54Pat: 1, lb: 1, dm6: 1 /* dm6 */ };
const DOC_ACTIONS = { prosSess: 1, labOrder: 1, labFile: 1, labDefs: 1, prosAct: 1, ping: 1, queue: 1, queueOpen: 1, get: 1, list: 1, save: 1, toConsult: 1, pdfFull: 1, events: 1, evUndo: 1, settings: 1, setPhoto: 1, rxGet: 1, rxSave: 1, rxGive: 1, prosSet: 1, prosMap: 1, prosList: 1, labNew: 1, labSet: 1, apptList: 1, apptSave: 1, apptSet: 1, taskDone: 1, fileGet: 1, invGet: 1, attMe: 1, attMark: 1, fxNote: 1, arc6Meta: 1, m54Pat: 1, m54Surg: 1 };
const ACC_ACTIONS = { m1Rep: 1, inv3: 1, invReport: 1, invPo: 1, invBudget: 1, events: 1, posList: 1, posSave: 1, refundList: 1, refundPay: 1, pdfFull: 1, ping: 1, list: 1, get: 1, fileGet: 1, apptList: 1, prosList: 1, labList: 1, invGet: 1, payAdd: 1, paySet: 1, expAdd: 1, expDel: 1, cashDay: 1, cashClose: 1, accReport: 1, attMe: 1, attMark: 1, attReport: 1, fxNote: 1, fx4Refund: 1, fx4RefundCancel: 1, oc: 1, arc6Meta: 1, fxArc: 1, m54Pat: 1, dm6: 1 /* dm6 */ };
const LAB_ACTIONS = { lab5: 1, lab4New: 1, lab4Pats: 1, lab4Find: 1, attMe: 1, attMark: 1, ping: 1, labList: 1, labSet: 1, labStart: 1, labStep: 1, labOrder: 1, labFile: 1, labDefs: 1, labRet: 1, fxNote: 1 };
const INV_ACTIONS = { inv3: 1, invFin: 1, attMe: 1, attMark: 1, ping: 1, invGet: 1, invMove: 1, invItem: 1, invReport: 1, invRecv: 1, invCount: 1, invSup: 1, invPo: 1, invBudget: 1, invCat: 1, dm6: 1 /* dm6 */ };
const INV_READ = { inventory: 1, doctor: 1, consultant: 1, surgery: 1, manager: 1, accountant: 1 };
const COLS = ['id', 'name', 'nid', 'status', 'jalali', 'total', 'emailStatus', 'emailError', 'emailTo', 'emailedAt',
  'fileId', 'fileName', 'edits', 'createdAt', 'updatedAt', 'data', 'queue', 'queuedAt', 'doneAt', 'consultAt', 'doneDay',
  'surg', 'surgN', 'surgAt', 'settle'];
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
const json = o => new Response(JSON.stringify(o), { headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, CORS) });
const nowIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const tcut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } };
const TEH_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
function tehranDay(d) { try { return TEH_FMT.format(d ? new Date(d) : new Date()); } catch (e) { return ''; } }
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }

let READY = false;
async function init(db) {
  if (READY) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, name TEXT, nid TEXT, status TEXT, jalali TEXT, total REAL, emailStatus TEXT, emailError TEXT, emailTo TEXT, emailedAt TEXT,
      fileId TEXT, fileName TEXT, edits INTEGER, createdAt TEXT, updatedAt TEXT, data TEXT, queue TEXT, queuedAt TEXT, doneAt TEXT, consultAt TEXT, doneDay TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS plans_queue ON plans(queue)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_items (id TEXT PRIMARY KEY, k TEXT UNIQUE, kind TEXT, b TEXT, sys TEXT, d TEXT, l TEXT, name TEXT, unit TEXT, min INTEGER, qty INTEGER, upd TEXT, act INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_moves (id TEXT PRIMARY KEY, item TEXT, delta INTEGER, qty INTEGER, type TEXT, at TEXT, by TEXT, note TEXT, ref TEXT, refName TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS inv_moves_at ON inv_moves(at)`)
  ]);
  // surgery-day columns (added after launch; ALTER fails harmlessly when the column already exists)
  for (const c of ['surg TEXT', 'surgN INTEGER', 'surgAt TEXT', 'settle TEXT', 'photo TEXT']) { try { await db.prepare('ALTER TABLE plans ADD COLUMN ' + c).run(); } catch (e) { } }
  await db.prepare(`CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, plan TEXT, name TEXT, phone TEXT, kind TEXT, due TEXT, done INTEGER, doneAt TEXT, note TEXT, by TEXT, created TEXT, info TEXT)`).run();
  await extInit(db);
  await inv2Init(db);
  await inv3Init(db);
  await l2Init(db);
  await l3Init(db);
  READY = true;
}
const kvGet = async (db, k) => { const r = await db.prepare('SELECT v FROM kv WHERE k=?').bind(k).first(); return r ? r.v : null; };
const kvSet = (db, k, v) => db.prepare('INSERT INTO kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, t=excluded.t').bind(k, v, Date.now());
const bump = db => kvSet(db, 'qver', String(Date.now()));
const getRow = (db, id) => db.prepare('SELECT * FROM plans WHERE id=?').bind(String(id || '')).first();
function putRow(db, o) {
  const v = COLS.map(c => o[c] === undefined || o[c] === null ? '' : (c === 'total' || c === 'edits' || c === 'surgN' ? Number(o[c]) || 0 : String(o[c])));
  return db.prepare(`INSERT INTO plans (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${COLS.filter(c => c !== 'id').map(c => c + '=excluded.' + c).join(',')}`).bind(...v);
}

async function settings(db) {
  const s = parse(await kvGet(db, 'settings'), {});
  const out = Object.assign({}, DEFAULT_SETTINGS, s);
  out.prices = Object.assign({}, DEFAULT_PRICES, s.prices || {});
  out.catalog = s.catalog || [];
  out.surgPwSet = !!(await kvGet(db, 'pw:surgery'));
  out.invPwSet = !!(await kvGet(db, 'pw:inventory'));
  out.labPwSet = !!(await kvGet(db, 'pw:lab'));
  out.mgrPwSet = !!(await kvGet(db, 'pw:manager'));
  out.staffPwSet = !!(await kvGet(db, 'pw:staff'));
  out.docPwSet = !!(await kvGet(db, 'pw:doctor'));
  out.consPwSet = !!(await kvGet(db, 'pw:consultant'));
  return out;
}
function cleanPrices(p) {
  const out = {}, n = v => String(v == null ? '' : v).replace(/[^\d]/g, '').slice(0, 15);
  Object.keys(p || {}).slice(0, 200).forEach(k => { if (!/^[a-z_]{2,10}$/.test(k)) return; const v = p[k] || {}, bp = v.bp || {};
    out[k] = { price: n(v.price), bp: { ir: n(bp.ir), ko: n(bp.ko), it: n(bp.it), sw: n(bp.sw), rt: n(bp.rt) } }; });
  return out;
}
async function setSettings(db, s, role) {
  if (s && s.mgrPw && role !== 'manager' && (role !== 'consultant' || await kvGet(db, 'pw:manager') || await db.prepare(`SELECT 1 FROM users WHERE role='manager' AND active=1`).first())) return { ok: false, error: 'رمز مدیر را فقط خود مدیر می‌تواند عوض کند (از ورود مدیر، بخش «کاربران»).' };
  if (s && (s.staffPw || s.docPw || s.consPw) && role !== 'manager') return { ok: false, error: 'رمزهای مشترک منشی، پزشک و مشاور را فقط مدیر از بخش «کاربران» عوض می‌کند.' };
  /* sec8 AR5 */ if (s && (s.surgPw || s.invPw || s.labPw || s.ocPw) && role !== 'manager') return { ok: false, error: 'رمزهای مشترک دستیار جراحی، انباردار و لابراتوار را فقط مدیر از بخش «کاربران» عوض می‌کند.' };
  s = s || {}; PW_CACHE.clear();
  if (s.recipient && (String(s.recipient).length > 254 || !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(String(s.recipient)))) return { ok: false, error: 'ایمیل گیرنده درست نیست.' };
  const cur = Object.assign({}, DEFAULT_SETTINGS, parse(await kvGet(db, 'settings'), {}));
  const clean = { recipient: s.recipient !== undefined ? String(s.recipient || '').trim() : (cur.recipient || ''), clinic: s.clinic !== undefined ? String(s.clinic || '').slice(0, 200) : (cur.clinic || ''), doctor: s.doctor !== undefined ? String(s.doctor || '').slice(0, 200) : (cur.doctor || ''),
    phone: s.phone !== undefined ? String(s.phone || '').slice(0, 100) : (cur.phone || ''), surgeon: s.surgeon !== undefined ? tcut(s.surgeon, 80) : (cur.surgeon || ''), prosDoc: s.prosDoc !== undefined ? tcut(s.prosDoc, 80) : (cur.prosDoc || ''), assts: Array.isArray(s.assts) ? s.assts.map(x => tcut(x, 80)).filter(Boolean).slice(0, 20) : (cur.assts || []), prices: s.prices ? Object.assign({}, cur.prices || {}, cleanPrices(s.prices)) : (cur.prices || {}),
    catalog: s.catalog !== undefined ? cleanCatalog(s.catalog) : (cur.catalog || []),
    recep: Array.isArray(s.recep) ? s.recep.map(x => tcut(x, 60)).filter(Boolean).slice(0, 30) : (cur.recep || []),
    holidays: Array.isArray(s.holidays) ? s.holidays.map(x => String(x || '').trim()).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).slice(0, 60) : (cur.holidays || []), /* ex1 */
    docs: Array.isArray(s.docs) ? s.docs.map(x => tcut(x, 80)).filter(Boolean).slice(0, 30) : (cur.docs || []),
    consent: s.consent !== undefined ? tcut(s.consent, 6000) : (cur.consent || ''),
    cons2: s.cons2 && typeof s.cons2 === 'object' ? Object.fromEntries(['ext', 'nerve', 'sed', 'minor'].map(k => [k, tcut(s.cons2[k], 2000)])) : (cur.cons2 || null), /* cons2 */
    cap: s.cap !== undefined ? Math.max(0, Math.min(50, parseInt(toEnD(s.cap), 10) || 0)) : (cur.cap || 0) };
  // every password must differ from all the others (old and new); salted hashes are compared by verifying the plaintext
  const NEWPW = [];
  for (const [f, r, lbl] of P7_FIELDS) {
    if (!s[f]) continue;
    if (String(s[f]).trim() === '-') { if (P7_SHARED[r]) return { ok: false, error: `رمز مشترک ${lbl} را نمی‌توان برداشت؛ فقط می‌توان آن را عوض کرد.` }; await db.prepare('DELETE FROM kv WHERE k=?').bind('pw:' + r).run(); s[f] = ''; continue; }
    if (String(s[f]).length < 8) return { ok: false, error: `رمز ${lbl} حداقل ۸ حرف باشد.` };
    NEWPW.push([r, String(s[f]), lbl]);
  }
  for (const [r, pw, lbl] of NEWPW) {
    const c = NEWPW.some(([r2, pw2]) => r2 !== r && pw2 === pw) ? 'role' : await p7Clash(db, pw, r, '', true);
    if (c === 'role') return { ok: false, error: `رمز ${lbl} نباید با رمز بخش‌های دیگر یکی باشد.` };
    if (c === 'user') return { ok: false, error: `رمز ${lbl} با رمز یکی از حساب‌های شخصی یکی است؛ رمز دیگری انتخاب کنید.` };
  }
  await kvSet(db, 'settings', JSON.stringify(clean)).run();
  await kvSet(db, 'sver', String(Date.now())).run();
  for (const [r, pw] of NEWPW) await kvSet(db, 'pw:' + r, await p7Hash(pw)).run();
  PW_CACHE.clear(); /* sec8 AR3 */
  const r14 = { ok: true, settings: await settings(db) };
  /* m14: names in the settings lists become finance payees; settings tariffs → fin_svc */
  try { r14.m14 = await m14Sync(db); } catch (e) { console.error('m14 sync', e && e.message); }
  return r14;
}
function cleanCatalog(c) {
  const t = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  return (Array.isArray(c) ? c : []).slice(0, 80).map(x => ({ g: ['ir', 'ko', 'it', 'sw', 'rt'].includes(x && x.g) ? x.g : '', b: t(x && x.b, 60), sys: t(x && x.sys, 60),
    d: (Array.isArray(x && x.d) ? x.d : []).slice(0, 20).map(v => t(v, 8)).filter(Boolean), l: (Array.isArray(x && x.l) ? x.l : []).slice(0, 20).map(v => t(v, 8)).filter(Boolean),
    h: (Array.isArray(x && x.h) ? x.h : []).slice(0, 30).map(v => t(v, 20)).filter(Boolean) })).filter(x => x.b);
}
function cleanMed(m) {
  m = m || {}; const y = {}, tx = {};
  Object.keys(m.y || {}).slice(0, 40).forEach(k => { if (m.y[k]) y[String(k).slice(0, 20)] = 1; });
  Object.keys(m.t || {}).slice(0, 10).forEach(k => { if (y[k]) tx[String(k).slice(0, 20)] = String(m.t[k] || '').slice(0, 300); });
  return { y, t: tx, other: String(m.other || '').slice(0, 1000) };
}
const nidValid = v => String(v || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/\D/g, '').length === 10;
const phoneValid = v => /^09\d{9}$/.test(String(v || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/\D/g, ''));
const patErr = p => { if (!p || p.nophone) return ''; const ph = toEnD(String(p.phone || '')).replace(/\D/g, ''); return /^09\d{9}$/.test(ph) ? '' : 'شماره موبایل بیمار را وارد کنید (۰۹ و ۹ رقم)؛ اگر موبایل ندارد، «موبایل ندارد» را بزنید.'; }; /* id1 */
function cleanPatient(p) { p = p || {}; return { name: tcut(p.name, 200), nid: tcut(p.nid, 30), date: tcut(p.date, 30), phone: tcut(p.phone, 30), nophone: p.nophone ? 1 : 0, age: tcut(p.age, 10), asst: tcut(p.asst, 100), city: tcut(p.city, 60), ref: tcut(p.ref, 100), note: tcut(p.note, 2000), med: cleanMed(p.med), pOnly: p.pOnly ? 1 : 0, iOnly: p.iOnly ? 1 : 0, oOnly: p.oOnly ? 1 : 0 }; }

/* perf1: FNV-1a hash of a role's queue */
const qHash = t => { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + t.length.toString(36); };
async function queue(db, ver, role, qh) {
  /* fix7a: «جراحی خارج نوبت» of a past day that never reached the surgeon (fx7aTick) */
  try { await fx7aTick(db); } catch (e) { console.error('fx7a tick', e && e.message); }
  const r = await queueCore.apply(this, arguments);
  /* fix6a: «سفارش لاب ثبت نشده» list (staff f6no, surgery labNeed) */
  if (r && r.ok !== false && !r.same && (role === 'staff' || role === 'surgery')) { try { const L = await f6NoOrd(db); if (role === 'surgery') r.labNeed = L.map(x => { const y = Object.assign({}, x); delete y.phone; return y; }); else r.f6no = L; } catch (e) { console.error('fix6a noOrd', e && e.message); } }
  /* fix6b A4: every plan the client opens carries its version */
  try { if (r && Array.isArray(r.items)) r.items.forEach(it => fx6bTag(it.data)); } catch (e) { }
  try { /* R8: the consultant's note when the plan came back to the plan doctor */
    if (r && Array.isArray(r.items) && ['doctor', 'staff', 'manager'].includes(role)) { const ids = r.items.filter(x => x.queue === 'waiting' || x.queue === 'reviewing').map(x => x.id);
      if (ids.length) { const b = await db.prepare(`SELECT id, json_extract(data,'$.fx7back.note') n, json_extract(data,'$.fx7back.by') w FROM plans WHERE id IN (${ids.map(() => '?').join(',')}) AND json_valid(data) AND json_extract(data,'$.fx7back.at')=queuedAt`).bind(...ids).all();
        const m = {}; b.results.forEach(x => m[x.id] = (x.n || '') + (x.w ? ' (' + x.w + ')' : '')); r.items.forEach(x => { if (m[x.id]) x.back = m[x.id]; else delete x.back; }); } }
  } catch (e) { console.error('fx7a back', e && e.message); }
  return r;
}
/* queue base (perf1 cache, qh hash) without the fix layers above */
async function queueCore(db, ver, role, qh) {
  const v = (await kvGet(db, 'qver')) || '0', sv = (await kvGet(db, 'sver')) || '0';
  if (ver && String(ver) === v) return { ok: true, same: true, ver: v, sv };
  const td = tehranDay(), ck = role + '|' + v + '|' + td, hit = Q_CACHE.get(ck);
  if (hit && Date.now() - hit.t < 20000) return qh && hit.r.qh === qh ? { ok: true, same: true, ver: v, sv, qh } : hit.r;
  const r0 = await queue0(db, v, sv, role, td);
  if (role === 'staff' || role === 'surgery') { try { r0.pref = await l3Prefs(db, td); } catch (e) { r0.pref = []; } }
  if (role === 'staff') { try { r0.psess = await l5Today(db, td); } catch (e) { r0.psess = []; } }
  r0.qh = qHash(JSON.stringify(r0)); /* perf1 */
  if (Q_CACHE.size > 30) Q_CACHE.clear();
  Q_CACHE.set(ck, { t: Date.now(), r: r0 });
  return qh && r0.qh === qh ? { ok: true, same: true, ver: v, sv, qh } : r0;
}
const Q_CACHE = new Map(), S_CACHE = { t: 0, r: null };
async function queue0(db, v, sv, role, td) {
  /* m53a (owner, 2026-11-18): the flow-gap tick (m53Tick) runs at most once a minute when reception loads its queue */
  if (role === 'staff' && Date.now() - M53_T > 60000) { M53_T = Date.now(); try { await m53Tick(db); } catch (e) { console.error('m53a tick', e && e.message); } }
  const want = ROLE_Q[role] || [];
  let sql = `SELECT * FROM plans WHERE queue IN (${want.map(() => '?').join(',')})`, args = want.slice();
  if (role === 'staff' || role === 'manager') { sql += ` OR (queue='done' AND doneDay=?)`; args.push(td); }
  if (role === 'consultant') sql += ` OR settle='pending'`;
  // surgery assistant also sees every approved plan whose surgery has not started yet, to start it directly
  if (role === 'staff' || role === 'manager') { sql += ` OR (queue IN ('surgdone','surgpart') AND json_valid(surg) AND json_extract(surg,'$.lastDay')>=? AND json_extract(surg,'$.dis') IS NULL)`; args.push('2026-10-18'); /* m45b: no 60-day limit */
    /* perf2 */ sql = `SELECT * FROM plans WHERE rowid IN (SELECT rowid FROM plans WHERE queue IN (${want.map(() => '?').join(',')})) UNION ALL SELECT * FROM plans WHERE queue='done' AND doneDay=? UNION ALL SELECT * FROM plans WHERE queue IN ('surgdone','surgpart') AND json_valid(surg) AND (json_extract(surg,'$.dis') IS NULL)=1 AND json_extract(surg,'$.lastDay')>=?`; }
  const { results } = await db.prepare(sql).bind(...args).all();
  const items = results.map(o => {
    const d = parse(o.data, {}), h = d.h || {};
    const it = { id: o.id, name: o.name, nid: o.nid, fno: h.file ? String(h.file) : '', phone: h.phone || '', age: h.age || '', date: h.date || '', asst: h.asst || '', city: h.city || '', ref: h.ref || '', pOnly: h.pOnly ? 1 : 0, iOnly: h.iOnly ? 1 : 0, oOnly: h.oOnly ? 1 : 0, note: d.note || '', med: d.med || null,
      status: o.status, queue: o.queue, queuedAt: o.queuedAt || '', doneAt: o.doneAt || '', consultAt: o.consultAt || '',
      jalali: o.jalali, emailStatus: o.emailStatus, pdfName: o.fileName, edits: Number(o.edits) || 0,
      surgAt: o.surgAt || '', surgN: Number(o.surgN) || 0, settle: o.settle || '' };
    if (role === 'surgery') it.data = d;
    if (role === 'staff' && (o.queue === 'surgdone' || o.queue === 'surgpart')) { const g = parse(o.surg, {}) || {}; it.sg = { lastDay: g.lastDay || '', dis: g.dis || null, rxAt: '' }; }
    else if (role !== 'staff' && role !== 'manager' && o.queue !== 'done') it.data = d;
    if (role === 'manager') { it.phone = ''; it.nid = ''; }
    if (it.data && (role === 'surgery' || role === 'doctor')) it.data = hideMoney(it.data, role);
    if ((role === 'surgery' && !it.wait) || o.settle === 'pending') it.surg = parse(o.surg, null);
    return it;
  });
  const extra = {};
  if (role === 'staff') { const ids = items.filter(x => x.sg).map(x => x.id); if (ids.length) { const rx = await db.prepare(`SELECT plan, MAX(at) at FROM rxlog WHERE plan IN (${ids.map(() => '?').join(',')}) GROUP BY plan`).bind(...ids).all(); const m = {}; rx.results.forEach(r => m[r.plan] = r.at); items.forEach(x => { if (x.sg) x.sg.rxAt = m[x.id] || ''; }); } }
  if (role === 'staff' || role === 'consultant') {
    const t = await db.prepare(`SELECT id, plan, name, phone, kind, due, done, doneAt, note, info FROM tasks WHERE (done=0 AND due<=?) OR doneAt>=? ORDER BY due`).bind(addDays(60), new Date(Date.now() - 864e5).toISOString()).all();
    extra.tasks = t.results.filter(x => role === 'consultant' ? CONS_KINDS[x.kind] : true);
  }
  if (role === 'staff' || role === 'surgery' || role === 'manager') {
    const a = await db.prepare(`SELECT * FROM appts WHERE day>=? AND day<=? AND st<>'cancel' ORDER BY day, time`).bind(td, addDays(1)).all();
    if (role === 'manager') a.results.forEach(x => { x.phone = ''; });
    extra.appts = role === 'surgery' ? a.results.filter(x => x.day === td && x.kind !== 'visit' && x.kind !== 'other' && ap1DocSees(x)) : a.results;
  }
  if (role === 'consultant') {
    const c = await db.prepare(`SELECT id, plan, name, kind, part, amount, due, no, bank, st FROM pays WHERE kind='chq' AND st IN ('wait','bounce') AND due<=? ORDER BY due`).bind(addDays(7)).all();
    extra.chq = c.results;
    extra.rfd = (await db.prepare(`SELECT id, plan, name, amount, note, at, by FROM refunds WHERE st='open' ORDER BY at`).all()).results;
    const u = await db.prepare(`SELECT id, name, data, lost, total FROM plans WHERE queue='undecided'`).all();
    extra.und = u.results.map(o => ({ id: o.id, name: o.name, phone: (parse(o.data, {}).h || {}).phone || '', lost: parse(o.lost, {}), total: Number(o.total) || 0 }));
  }
  if (role === 'staff' || role === 'consultant') {
    const ik = await db.prepare(`SELECT tok, name, phone, data, filledAt, created, st FROM intake WHERE st IN ('new','filled') AND exp > ? ORDER BY created DESC LIMIT 200`).bind(nowIso()).all();
    extra.intake = ik.results.map(x => ({ tok: x.tok, st: x.st, name: x.name || '', phone: x.phone || '', at: x.filledAt || x.created, p: x.st === 'filled' ? (parse(x.data, {}).p || null) : null }));
  }
  if (role === 'surgery') {
    const ln = await db.prepare(`SELECT id, name, pros FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.stage')='lab' AND COALESCE(queue,'') NOT IN ('lost')`).all();
    const ol = new Set((await db.prepare(`SELECT DISTINCT plan FROM labs WHERE st NOT IN ('done','cancel')`).all()).results.map(x => x.plan));
    extra.labNeed = ln.results.filter(o => !ol.has(o.id)).map(o => { const pr = parse(o.pros, {}) || {}; return { id: o.id, name: o.name, days: pr.at ? Math.floor((Date.now() - Date.parse(pr.at)) / 864e5) : 0, after: pr.after || '', redo: pr.after && pr.redo ? (pr.redo[pr.after] || 0) : 0, repair: pr.repair ? 1 : 0, type: pr2Type(pr) }; });
    extra.prosDec = await pr2Dec(db, td);
  }
  if (role === 'staff') {
    try { extra.fnext = await fxNextNo(db); } catch (e) { extra.fnext = ''; } /* fx1 */
    extra.past = (await db.prepare(`SELECT * FROM appts WHERE st='set' AND day<? AND day>=? AND time<>'' ORDER BY day, time`).bind(td, addDays(-30)).all()).results;
    extra.pidle = await pr2Idle(db, td);
    extra.labLate = (await db.prepare(`SELECT l.id, l.plan, l.name, l.st, l.due FROM labs l LEFT JOIN plans p ON p.id=l.plan WHERE l.st IN ('new','recv','making','redo') AND l.due<>'' AND l.due<? AND NOT (p.pros IS NOT NULL AND json_valid(p.pros) AND COALESCE(json_extract(p.pros,'$.stage'),'') IN ('pause','fail')) ORDER BY l.due`).bind(td).all()).results;
    const sa = (extra.appts || []).filter(a => a.plan && SURG_AK.includes(a.kind) && a.st === 'set'); const sids = [...new Set(sa.map(a => a.plan))];
    if (sids.length) { const q = sids.map(() => '?').join(','); const [sg, pc] = await db.batch([db.prepare(`SELECT id, sign FROM plans WHERE id IN (${q})`).bind(...sids), db.prepare(`SELECT plan, COUNT(*) n FROM pays WHERE plan IN (${q}) AND st<>'del' GROUP BY plan`).bind(...sids)]);
      const S = {}; sg.results.forEach(x => S[x.id] = !!x.sign); const P = {}; pc.results.forEach(x => P[x.plan] = x.n); sa.forEach(a => { if (!S[a.plan]) a.nosign = 1; if (!P[a.plan]) a.nopay = 1; }); }
    const s = await db.prepare(`SELECT id, name, data, surg FROM plans WHERE settle='pending'`).all();
    extra.settle = s.results.map(o => { const sg = parse(o.surg, {}) || {}; return { id: o.id, name: o.name, phone: (parse(o.data, {}).h || {}).phone || '', diff: (Number(sg.diff) || 0) - (Number(sg.settledDiff) || 0), at: sg.finishedAt || '' }; });
  }
  const key = role === 'consultant' ? (x => x.consultAt || x.queuedAt) : role === 'surgery' ? (x => x.surgAt || x.queuedAt) : (x => x.queuedAt);
  items.sort((a, b) => key(a) < key(b) ? -1 : 1);
  const r = Object.assign({ ok: true, ver: v, sv, items }, extra);
  /* fix7b R10: automatic appointments without an hour whose day passed are listed with the unresolved past visits */
  if (role === 'staff' && r && Array.isArray(r.past)) { try { const add = (await db.prepare("SELECT * FROM appts WHERE st='set' AND day<? AND day>=? AND COALESCE(time,'')='' ORDER BY day LIMIT 300").bind(td, addDays(-30)).all()).results; const have = new Set(r.past.map(a => a.id)); r.past = r.past.concat(add.filter(a => !have.has(a.id))); } catch (e) { console.error('fix7b past', e && e.message); } }
  /* ---- pl9: reception sees who still owes the surgery part (deposit only) on the booking list and the surgery appointment ---- */
  if (role === 'staff' && r && r.ok) { try {
    const T = (Array.isArray(r.tasks) ? r.tasks : []).filter(t => t && t.kind === 'book' && !Number(t.done) && t.plan);
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && a.kind === 'surg' && a.st === 'set' && a.day >= td);
    const ids = [...new Set(T.map(t => t.plan).concat(A.map(a => a.plan)))].slice(0, 150), M = {};
    for (const id of ids) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const s = await fx3Short(db, o, 'surg'); if (s > 0) M[id] = s; }
    T.forEach(t => { if (M[t.plan]) t.owe = M[t.plan]; }); A.forEach(a => { if (M[a.plan]) a.owe = M[a.plan]; });
  } catch (e) { console.error('pl9 owe', e && e.message); } }
  /* pl10: reception: the remaining 30 % (opt 3) shows on the impression appointment */
  if (role === 'staff' && r && r.ok) { try {
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && a.kind === 'impr' && a.st === 'set' && a.day >= td);
    const M = {}; for (const id of [...new Set(A.map(a => a.plan))].slice(0, 100)) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const d = parse(o.data, {}) || {}; if (!pl10Opt3(d)) continue; const s = await fx4Short(db, o, 'deliv'); if (s > 0) M[id] = s; }
    A.forEach(a => { if (M[a.plan]) a.owe = M[a.plan]; });
  } catch (e) { console.error('pl10 owe', e && e.message); } }
  /* ---- m10 (owner, 2026-11-11): reception sees what is left of the prosthesis part on try-in / delivery appointments ---- */
  if (role === 'staff' && r && r.ok) { try {
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && ['tryin', 'rscr', 'rabt', 'deliv'].includes(a.kind) && a.st === 'set' && a.day >= td && !a.owe);
    const M = {}; for (const id of [...new Set(A.map(a => a.plan))].slice(0, 100)) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const s = await fx4Short(db, o, 'deliv'); if (s > 0) M[id] = s; }
    A.forEach(a => { if (M[a.plan]) { a.owe = M[a.plan]; a.oweP = 1; } });
  } catch (e) { console.error('m10 owe', e && e.message); } }
  /* ---- m12 (owner, 2026-11-11): cheques saved with a total different from what was left are marked «(مغایرت)»; the patient card shows it until the file is settled ---- */
  if (r && r.ok && Array.isArray(r.items) && ['staff', 'manager', 'consultant', 'accountant'].includes(role)) { try {
    const pl = []; r.items.forEach(x => pl.push(x.id)); Object.values(r).forEach(v => { if (Array.isArray(v) && v !== r.items) v.slice(0, 600).forEach(x => { if (x && typeof x === 'object' && typeof x.plan === 'string') pl.push(x.plan); }); });
    const ids = [...new Set(pl.filter(Boolean))], hit = new Set();
    for (let i = 0; i < ids.length; i += 90) { const c = ids.slice(i, i + 90); const q = await db.prepare(`SELECT DISTINCT plan FROM pays WHERE st<>'del' AND note LIKE '%(مغایرت)%' AND plan IN (${c.map(() => '?').join(',')})`).bind(...c).all(); (q.results || []).forEach(x => hit.add(x.plan)); }
    const M = {}; for (const id of [...hit].slice(0, 80)) { const o = await getRow(db, id); if (!o) continue; const b = await fx4Bal(db, o); const rest = Math.round(Number(b.rest) || 0); if (Math.abs(rest) >= 1000) M[id] = rest; }
    r.items.forEach(x => { if (M[x.id]) x.m12 = M[x.id]; }); r.m12 = M;
  } catch (e) { console.error('m12 diff', e && e.message); } }
  /* m50a (B): a patient waiting for discharge carries «owe» = what the discharge gate still asks for */
  if (role === 'staff' && r && r.ok && Array.isArray(r.items)) { try {
    const L = r.items.filter(x => x && x.sg && x.sg.lastDay && !x.sg.dis).slice(0, 60);
    for (const it of L) { const o = await getRow(db, it.id); if (!o) continue; const s = await fx4Short(db, o, 'dis'); if (s > 0) it.owe = s; }
  } catch (e) { console.error('m50a owe', e && e.message); } }
  /* m54a: closed files leave the lists (cards of patients who are in a queue again stay) */
  try { if (r && r.ok) { const CL = await m54Closed(db); if (CL.length) { const S = new Set(CL);
    for (const k of Object.keys(r)) { const L = r[k]; if (!Array.isArray(L) || !L.length || typeof L[0] !== 'object' || !L[0]) continue;
      r[k] = L.filter(x => !x || !(k === 'items' ? (S.has(x.id) && !M54_ACT.includes(x.queue || '')) : (S.has(x.plan) || (x.plan === undefined && S.has(x.id))))); } } } } catch (e) { console.error('m54a closed', e && e.message); }
  /* ---------- m54b (owner, 2026-11-18): patients whose surgery cost difference waits for settlement belong to reception's cartable, not the consultant's:
     the consultant's queue no longer carries them (unless the patient is in the consultant's own queue for a plan). Reception already has the list
     «تسویه‌ی اختلاف جراحی» and the full settlement form (m50a). ---------- */
  try { if (role === 'consultant' && r && r.ok && Array.isArray(r.items)) r.items = r.items.filter(x => !(x && x.settle === 'pending' && x.queue !== 'consult' && x.queue !== 'consulting')); } catch (e) { console.error('m54b', e && e.message); }
  return r;
}
async function list(db, role) {
  /* perf2 */ const k0 = ((await kvGet(db, 'qver')) || '') + '|' + JSON.stringify(await db.prepare('SELECT COUNT(*) n, MAX(updatedAt) u FROM plans').first());
  if (!(PERF2_LIST.r && PERF2_LIST.k === k0 && Date.now() - PERF2_LIST.t < 30000)) PERF2_LIST = { k: k0, t: Date.now(), r: (await db.prepare(`SELECT ${COLS.filter(c => c !== 'data' && c !== 'surg').join(',')}, CASE WHEN json_valid(data) THEN COALESCE(json_extract(data,'$.h.file'), json_extract(data,'$.h.pfile')) END fno, CASE WHEN json_valid(data) THEN json_extract(data,'$.h.arc') END arc, CASE WHEN json_valid(pros) THEN json_extract(pros,'$.stage') END pst FROM plans ORDER BY updatedAt DESC`).all()).results };
  const results = PERF2_LIST.r.map(r => Object.assign({}, r)); /* fx1 */
  if (role === 'surgery') results.forEach(r => { r.total = 0; });
  if (role === 'manager') results.forEach(r => { r.nid = ''; });
  return { ok: true, items: results };
}
const PDF_ROLES = { staff: 1, doctor: 1, consultant: 1, surgery: 1, manager: 1, accountant: 1 };
async function pdfFull(db, id, role) {
  if (!PDF_ROLES[role]) return { ok: false, error: 'این کار با این ورود ممکن نیست.' };
  const r = await get(db, id, role);
  if (r.ok && r.data && (role === 'surgery' || role === 'doctor')) r.data = hideMoney(r.data, role, true);
  if (r.ok) { r.tok = ''; r.link = false; r.sign = ''; if (role === 'surgery' || role === 'doctor') { r.pays = []; r.total = 0; r.refunds = []; r.nofin = 1; } }
  return r;
}
async function get(db, id, role) {
  const r = await get0(db, id);
  if (r.ok && role === 'surgery') { r.pays = []; r.refunds = []; r.tok = ''; r.sign = ''; r.link = false; r.total = 0; }
  if (r.ok && role === 'doctor') { r.pays = []; r.refunds = []; r.tok = ''; r.link = false; }
  if (r.ok && (role === 'surgery' || role === 'doctor') && r.data) r.data = hideMoney(r.data, role);
  if (r.ok && (role === 'surgery' || role === 'doctor') && r.data && r.data.arc && Array.isArray(r.data.arc.visits)) r.data.arc.visits = r.data.arc.visits.map(v => Object.assign({}, v, { cost: 0, paid: 0 })); /* fx2 */
  if (r.ok && role === 'manager') { if (r.data && r.data.h) { r.data.h.phone = ''; r.data.h.nid = ''; } (r.appts || []).forEach(a => { a.phone = ''; }); r.tok = ''; r.link = false; }
  return r;
}
async function get0(db, id) {
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این فرم پیدا نشد.' };
  const [t, py, lb, ap] = await db.batch([db.prepare('SELECT id, kind, due, done, doneAt, note, info FROM tasks WHERE plan=? ORDER BY due').bind(o.id),
    db.prepare('SELECT * FROM pays WHERE plan=? ORDER BY at').bind(o.id), db.prepare('SELECT * FROM labs WHERE plan=? ORDER BY created').bind(o.id),
    db.prepare('SELECT * FROM appts WHERE plan=? ORDER BY day, time').bind(o.id)]);
  const fl = await db.prepare('SELECT id, kind, name, mime, size, thumb, note, at, by FROM files WHERE plan=? AND del=0 ORDER BY at').bind(o.id).all();
  const rf = await db.prepare('SELECT * FROM refunds WHERE plan=? ORDER BY at').bind(o.id).all();
  await fxInit(db); const fxn = await fxNotes(db, o.id), fxs = fxStage(o, t.results); /* fx1 */
  return { ok: true, id: o.id, notes: fxn, ntStage: fxs, refunds: rf.results, data: parse(o.data, {}), status: o.status, jalali: o.jalali, emailStatus: o.emailStatus, emailError: o.emailError, pdfName: o.fileName, edits: Number(o.edits) || 0,
    surg: parse(o.surg, null), surgN: Number(o.surgN) || 0, settle: o.settle || '', queue: o.queue || '', photo: o.photo || '',
    createdAt: o.createdAt || '', updatedAt: o.updatedAt || '', queuedAt: o.queuedAt || '', surgAt: o.surgAt || '', doneAt: o.doneAt || '', total: Number(o.total) || 0, files: fl.results, tasks: t.results,
    pays: py.results, labs: lb.results.map(l => Object.assign({}, l, { data: parse(l.data, {}), log: parse(l.log, []) })), appts: ap.results,
    pros: parse(o.pros, null), lost: parse(o.lost, null), link: !!o.tok, tok: o.tok || '', sign: o.sign || '' };
}
/* ---------- treatment-flow extensions: payments, prosthesis + lab, appointments, recall, undecided plans, consent, patient link, dashboard ---------- */
const CONS_KINDS = {};
const LAB_ST = ['new', 'recv', 'making', 'ready', 'redo', 'done', 'cancel'];
const PROS_ST = ['tmpd', 'tmpx', 'heal', 'impr', 'jig', 'lab', 'rabt', 'frame', 'bite', 'tryin', 'deliv', 'done', 'fail', 'pause'];
const APPT_KINDS = ['visit', 'postop', 'surg', 'uncover', 'impr', 'tryin', 'deliv', 'suture', 'check', 'other', 'tooth', 'soft', 'rscr', 'rabt', 'chks', 'chkp', 'rpr', 'rmv', 'pother']; const SURG_AK = ['surg', 'uncover', 'tooth', 'soft'];
const isDay = v => { v = String(v || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false; const d = new Date(v + 'T12:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === v; };
const addDays = (n, from) => tehranDay((from ? Date.parse(from + 'T12:00:00Z') : Date.now()) + n * 864e5);
const addMonths = (n, from) => { const [y, m, dd] = (from || tehranDay(Date.now())).split('-').map(Number); const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return tehranDay(Date.UTC(y, m - 1 + n, Math.min(dd, last), 12)); };
const lbump = db => kvSet(db, 'lver', String(Date.now()));
async function extInit(db) {
  for (const c of ['pros TEXT', 'sign TEXT', 'tok TEXT', 'snap TEXT', 'lost TEXT']) { try { await db.prepare('ALTER TABLE plans ADD COLUMN ' + c).run(); } catch (e) { } }
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS pays (id TEXT PRIMARY KEY, plan TEXT, name TEXT, kind TEXT, part TEXT, amount INTEGER, due TEXT, no TEXT, bank TEXT, st TEXT, at TEXT, by TEXT, note TEXT, upd TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS pays_plan ON pays(plan)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, plan TEXT, kind TEXT, name TEXT, mime TEXT, size INTEGER, thumb TEXT, data TEXT, note TEXT, at TEXT, by TEXT, del INTEGER DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS files_plan ON files(plan)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, role TEXT, ph TEXT UNIQUE, active INTEGER, created TEXT, upd TEXT, by TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS audit (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, user TEXT, role TEXT, action TEXT, target TEXT, info TEXT, ip TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS audit_at ON audit(at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS labs (id TEXT PRIMARY KEY, plan TEXT, name TEXT, st TEXT, data TEXT, due TEXT, created TEXT, upd TEXT, log TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS refunds (id TEXT PRIMARY KEY, plan TEXT, name TEXT, amount INTEGER, note TEXT, st TEXT, by TEXT, at TEXT, paidAt TEXT, paidBy TEXT, method TEXT, upd TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS labs_plan ON labs(plan)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS appts (id TEXT PRIMARY KEY, plan TEXT, name TEXT, phone TEXT, day TEXT, time TEXT, dur INTEGER, kind TEXT, doc TEXT, note TEXT, st TEXT, sms TEXT, created TEXT, by TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS appts_day ON appts(day)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS tasks_plan ON tasks(plan)`),
    db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS plans_tok ON plans(tok)`)
  ]);
  try { await db.prepare('ALTER TABLE pays ADD COLUMN pos TEXT').run(); } catch (e) { }
  try { await db.prepare('ALTER TABLE users ADD COLUMN pk TEXT').run(); } catch (e) { }
  try { await db.prepare('CREATE INDEX IF NOT EXISTS users_pk ON users(pk)').run(); } catch (e) { }
  try { await db.prepare('ALTER TABLE appts ADD COLUMN task TEXT').run(); } catch (e) { } try { await db.prepare('ALTER TABLE appts ADD COLUMN onl TEXT').run(); } catch (e) { } await ap1Init(db);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS intake (tok TEXT PRIMARY KEY, created TEXT, exp TEXT, st TEXT, name TEXT, phone TEXT, data TEXT, sign TEXT, plan TEXT, by TEXT, filledAt TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS rxlog (id TEXT PRIMARY KEY, plan TEXT, at TEXT, by TEXT, items TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, plan TEXT, at TEXT, user TEXT, role TEXT, kind TEXT, cat TEXT, title TEXT, detail TEXT, undo TEXT, undone INTEGER DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS events_plan ON events(plan, at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS rxlog_plan ON rxlog(plan)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS wb (id TEXT PRIMARY KEY, plan TEXT, kind TEXT, until TEXT, note TEXT, by TEXT, at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS att (id TEXT PRIMARY KEY, uid TEXT, name TEXT, role TEXT, day TEXT, inAt TEXT, outAt TEXT, inIp TEXT, outIp TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS att_day ON att(day)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS exp (id TEXT PRIMARY KEY, day TEXT, cat TEXT, amount INTEGER, pay TEXT, note TEXT, by TEXT, at TEXT, del INTEGER DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS exp_day ON exp(day)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cash (day TEXT PRIMARY KEY, cashIn INTEGER, cardIn INTEGER, chqN INTEGER, chqSum INTEGER, cashOut INTEGER, counted INTEGER, diff INTEGER, note TEXT, by TEXT, at TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS pays_at ON pays(at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS appts_plan ON appts(plan)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS plans_doneDay ON plans(doneDay)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS plans_settle ON plans(settle) WHERE settle='pending'`),
    db.prepare(`CREATE INDEX IF NOT EXISTS tasks_kind_done_due ON tasks(kind, done, due)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS pays_kind_st_due ON pays(kind, st, due)`)
  ]);
  try { await db.prepare(`CREATE INDEX IF NOT EXISTS plans_surg_lastDay ON plans(json_extract(surg,'$.lastDay')) WHERE queue IN ('surgdone','surgpart') AND json_valid(surg)`).run(); } catch (e) { }
  await perf2Idx(db); /* perf2 */
  try { await db.prepare('PRAGMA cache_size=-65536').run(); } catch (e) { }
  try { await rxAutoApprove(db); } catch (e) { }
  try { await fix5Repair(db); } catch (e) { }
  try { await sec6Repair(db); } catch (e) { }
  try { await evBackfill(db); } catch (e) { }
}