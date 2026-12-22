/* ---- lab8 (owner, 2026-11-04): lab cartable — centers with their doctors (طرف حساب = center), boxes shared by works, supervision log «نظارت»,
   upload fixes, mandatory «ایمپلنت» / «روکش ایمپلنت» on the work-order sheet, one workbench row per order, 70×40 label, searchable pickers,
   process delete, department change after acceptance. Docs: implant/lab8 (report of the lab8 build). ---- */
let L8_OK = false;
const L8_SHARED = 'رمز مشترک لاب';
async function initLabEventTables(db) {
  if (L8_OK) return; await initLabAccountTables(db); await initLabWorkflowTables(db); await initLabInvoiceTables(db);
  for (const c of ['parent TEXT', 'hid INTEGER']) { try { await db.prepare('ALTER TABLE lab_acct ADD COLUMN ' + c).run(); } catch (e) { } }
  await db.batch([db.prepare('CREATE TABLE IF NOT EXISTS lab_ev (id TEXT PRIMARY KEY, at TEXT, day TEXT, lab TEXT, no INTEGER, pname TEXT, acct TEXT, acctName TEXT, doc TEXT, uid TEXT, uname TEXT, role TEXT, act TEXT, step TEXT, dept TEXT, detail TEXT)'),
    db.prepare('CREATE INDEX IF NOT EXISTS lab_ev_at ON lab_ev (at)'), db.prepare('CREATE INDEX IF NOT EXISTS lab_ev_lab ON lab_ev (lab)')]);
  L8_OK = true;
}
/* who did it: personal lab account name, «رمز مشترک لاب» for the shared lab password, the person / role for clinic logins */
async function getLabEventActor(db, req) {
  const role = req._role || '';
  if (role === 'lab') { const me = await getLabActor(db, req); return { id: me.shared ? 'shared' : (me.id || ''), name: me.shared ? L8_SHARED : (me.name || L8_SHARED), role }; }
  const u = req._user; return { id: (u && u.id) || '', name: (u && u.name) || tcut(req.by, 60) || ROLE_LBL_S[role] || role, role };
}
async function addLabEvent(db, req, lid, act, o) {
  o = o || {};
  try {
    await initLabEventTables(db);
    const l = lid ? await db.prepare('SELECT id, no, name, data FROM labs WHERE id=?').bind(String(lid)).first() : null, d = l ? parse(l.data, {}) || {} : {}, w = o.who || await getLabEventActor(db, req);
    await db.prepare('INSERT INTO lab_ev (id,at,day,lab,no,pname,acct,acctName,doc,uid,uname,role,act,step,dept,detail) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uuid(), nowIso(), tehranDay(), l ? l.id : tcut(lid, 60), l ? l.no : null, l ? (l.name || '') : '', d.acct || '', d.acctName || '', d.doc || '', tcut(w.id, 60), tcut(w.name, 60), w.role || '', act, tcut(o.step, 80), tcut(o.dept, 80), tcut(o.detail, 500)).run();
  } catch (e) { console.error('lab8 ev', e && e.message); }
}
/* ---- work-order sheet: «ایمپلنت» (one option) and «روکش ایمپلنت» Type + material are required and stored as fields ---- */
const L8_IMP = ['بیس و وکس', 'رزین پترن', 'رزین پیچ شونده', 'pmma', 'essix'], L8_CT = ['Implant (zirconia)', 'Implant (PFM)', 'سمان شونده', 'پیچ شونده', 'اسکروسمنت'], L8_CM = ['مونولیتیک', 'پرسلن'];
const pickAllowedValues = (v, L) => [...new Set((Array.isArray(v) ? v : (v ? [v] : [])).map(x => String(x).trim()).filter(x => L.includes(x)))];
function readLabSheetFields(o) { o = o || {}; return { implant: pickAllowedValues(o.implant, L8_IMP), ctype: pickAllowedValues(o.ctype, L8_CT), cmat: pickAllowedValues(o.cmat, L8_CM) }; }
function checkLabSheetFields(o) {
  /* m47a: an order sent from a prosthesis session (order.m47) has no mandatory field */
  if (o && o.m47) return '';
  /* m36: new work for another clinic: nothing is required (only one «ایمپلنت» option) */
  if (o && o._m36free) { const f = readLabSheetFields(o); if (!(f.implant.length > 1)) return ''; }
  const f = readLabSheetFields(o), miss = [];
  if (f.implant.length > 1) return 'در برگه‌ی دستور کار برای «ایمپلنت» فقط یک گزینه را انتخاب کنید.';
  if (!f.implant.length) miss.push('«ایمپلنت»'); if (!f.ctype.length) miss.push('«روکش ایمپلنت — Type»'); if (!f.cmat.length) miss.push('«روکش ایمپلنت — material»');
  return miss.length ? 'در برگه‌ی دستور کار ' + miss.join('، ') + ' را انتخاب کنید (الزامی است).' : '';
}
async function saveLabSheetFields(db, lid, order) {
  const f = readLabSheetFields(order); if (!lid || !f.implant.length) return; const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(lid)).first(); if (!l) return;
  const d = parse(l.data, {}) || {}; d.implant = f.implant[0]; d.ctype = f.ctype; d.cmat = f.cmat; await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), String(lid)).run();
}
/* ---- names: keep the extension when a long file name is cut; more image types ---- */
const L8_EXT = /\.(stl|ply|obj|zip|rar|7z|dcm|3oxz|constructioninfo|jpg|jpeg|jfif|png|webp|heic|heif|gif|bmp|tif|tiff|pdf|mp4|mov|html|htm|txt|webm|ogg|oga|m4a|mp3|wav|aac)$/i;
L2_EXT.test = s => L8_EXT.test(String(s));
const cleanUploadFileName = n => { n = String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim(); if (n.length <= 120) return n; const m = n.match(/(\.[A-Za-z0-9]{1,16})$/), ext = m ? m[1] : ''; return n.slice(0, 119 - ext.length).trim() + '…' + ext; };
/* ---- the lab's own new order: mandatory fields, box, requester from the center ---- */
async function checkLabBox(db, box) {
  const b = String(parseLabAmount(box) || ''); if (!b) return '';
  const n = (await db.prepare('SELECT COUNT(*) n FROM lab_box').first()).n; if (!n) return b;
  const r = await db.prepare('SELECT no FROM lab_box WHERE no=? AND active=1').bind(b).first(); if (!r) throw new Error('جعبه‌ی ' + b + ' در فهرست جعبه‌ها نیست؛ در «تعاریف › جعبه‌ها» اضافه کنید.'); return b;
}
async function listLabCenterDoctors(db, id) { return (await db.prepare('SELECT id, name FROM lab_acct WHERE parent=? AND active=1 AND COALESCE(hid,0)=0 ORDER BY name').bind(String(id)).all()).results; }
async function fillLabOrderDoctor(db, lid) {
  const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(lid)).first(); if (!l) return; const d = parse(l.data, {}) || {}; if (!d.acct) return;
  const a = await db.prepare('SELECT id, name FROM lab_acct WHERE id=?').bind(d.acct).first(); if (!a) return; const K = await listLabCenterDoctors(db, a.id); let ch = false;
  if (!String(d.doc || '').trim() && !K.length) { d.doc = a.name; ch = true; }
  const k = K.find(x => x.name === String(d.doc || '').trim()); if (k && d.docId !== k.id) { d.docId = k.id; ch = true; } else if (!k && d.docId) { delete d.docId; ch = true; }
  if (ch) await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), String(lid)).run();
}