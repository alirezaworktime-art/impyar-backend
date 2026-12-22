/* ---- fx1: file number after surgery, notes on every stage, archive of paper files ---- */
const FX_ST = { reg: 'پذیرش', plan: 'طرح درمان', cons: 'مشاوره', surg: 'جراحی', sut: 'بخیه و ترخیص', unc: 'آنکاوری', impr: 'قالب‌گیری', lab: 'لابراتوار', try: 'امتحان پروتز', deliv: 'تحویل پروتز', chk: 'چکاپ و پیگیری', arc: 'بایگانی (پرونده‌ی کاغذی)', other: 'سایر' };
const FX_W = { staff: 1, doctor: 1, consultant: 1, surgery: 1, accountant: 1, lab: 1 }; /* lab: pk3, the lab writes notes */
let FX_READY = false;
let NT2_MIG = false; /* nt2 */
async function initPatientNotesTable(db) {
  if (!FX_READY) {
    await db.batch([db.prepare('CREATE TABLE IF NOT EXISTS fx_note (id TEXT PRIMARY KEY, plan TEXT, at TEXT, stage TEXT, role TEXT, by TEXT, kind TEXT, text TEXT, img TEXT, upd TEXT, updBy TEXT, del INTEGER DEFAULT 0)'),
      db.prepare('CREATE INDEX IF NOT EXISTS fx_note_plan ON fx_note (plan, at)')]);
    FX_READY = true;
  }
  /* nt2: columns author + tos on fx_note (once) */
  if (NT2_MIG) return; for (const c of ['author', 'tos']) { try { await db.prepare('ALTER TABLE fx_note ADD COLUMN ' + c + ' TEXT').run(); } catch (e) { } } NT2_MIG = true;
}
const normalizeDigitsAndTrim = v => String(v == null ? '' : v).replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).trim();
const FX_FILE_RE = /^[0-9A-Za-z\u0600-\u06FF\/\-_. ]{1,20}$/;
const findPlanByFileNumber = async (db, f, id) => { try { return await db.prepare("SELECT id, name FROM plans INDEXED BY plans_hfile WHERE json_valid(data) AND CAST(json_extract(data,'$.h.file') AS TEXT)=? AND id<>? LIMIT 1").bind(f, id || '').first(); } catch (e) { return db.prepare("SELECT id, name FROM plans WHERE json_valid(data) AND CAST(json_extract(data,'$.h.file') AS TEXT)=? AND id<>? LIMIT 1").bind(f, id || '').first(); } }; /* pf1: use the index */
async function highestFileNumber(db) {
  let n = parseDigitsOrZero(await kvGet(db, 'xl:fileno'));
  if (!n) { const { results } = await db.prepare("SELECT json_extract(data,'$.h.file') f FROM plans WHERE json_valid(data)").all(); results.forEach(r => { const f = parseDigitsOrZero(r.f); if (f > n && f < 10000000) n = f; }); if (n < 1000) n = 1000; await kvSet(db, 'xl:fileno', String(n)).run(); }
  return n;
}
async function nextFreeFileNumber(db) { let n = (await highestFileNumber(db)) + 1; for (let i = 0; i < 30 && await findPlanByFileNumber(db, String(n), ''); i++) n++; return String(n); }
/* keep the number and the archive data when a form saved in a browser does not carry them */
function keepFileNumberAndArchive(old, nd) { if (!nd || typeof nd !== 'object') return; const oh = (old && old.h) || {}; nd.h = nd.h || {}; for (const k of ['file', 'arc']) if (oh[k] && !nd.h[k]) nd.h[k] = oh[k]; for (const k of ['arc', 'parts', 'quote']) if (old && old[k] && !nd[k]) nd[k] = old[k]; }
/* the stage a new note belongs to by default (same steps as the path bar of the patient file) */
function currentNoteStage(o, tasks) {
  const pr = parse(o.pros, null), q = o.queue || '';
  if (pr && pr.stage) { const s = pr.stage;
    if (s === 'done') return 'chk'; if (s === 'deliv') return 'deliv'; if (['rabt', 'frame', 'bite', 'tryin', 'jig'].includes(s)) return 'try'; if (s === 'lab') return 'lab'; if (s === 'impr') return 'impr';
    if (s === 'heal') return (tasks || []).some(t => t.kind === 'uncover' && !Number(t.done)) ? 'unc' : 'impr';
    if (s === 'fail' || s === 'pause') return 'other'; return 'sut'; }
  if (q === 'surgery') return 'surg'; if (q === 'surgdone' || q === 'surgpart') return 'sut';
  if (q === 'consult' || q === 'consulting' || q === 'undecided') return 'cons'; if (q === 'waiting' || q === 'reviewing') return 'plan';
  if (o.status === 'confirmed' || o.status === 'modified') return 'cons';
  return 'reg';
}
const listPatientNotes = async (db, plan) => { await initPatientNotesTable(db); return db.prepare('SELECT id, at, stage, role, by, kind, text, img, upd, updBy, author, tos FROM fx_note WHERE plan=? AND del=0 ORDER BY at').bind(plan).all().then(r => r.results); }; /* nt2 */
async function savePatientFileNumber(db, req, role) {
  if (role !== 'staff' && role !== 'consultant') return { ok: false, error: 'شماره پرونده را پذیرش (منشی) یا مشاور ثبت می‌کند.' };
  if (req.op === 'next') return { ok: true, next: await nextFreeFileNumber(db) };
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const f = normalizeDigitsAndTrim(req.file);
  if (!f) return { ok: false, error: 'شماره پرونده را بنویسید.' };
  if (!FX_FILE_RE.test(f)) return { ok: false, error: 'شماره پرونده را درست بنویسید (حداکثر ۲۰ حرف؛ عدد، حرف، / یا -).' };
  const ex = await findPlanByFileNumber(db, f, o.id); if (ex) return { ok: false, error: 'شماره پرونده‌ی ' + f + ' قبلاً به «' + (ex.name || 'بیمار دیگر') + '» داده شده است.' };
  const d = parse(o.data, {}) || {}; d.h = d.h || {}; const old = d.h.file ? String(d.h.file) : '';
  if (old === f) return { ok: true, file: f, old };
  d.h.file = f;
  const ops = [db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(d), o.id), bump(db)];
  if (/^\d{1,7}$/.test(f) && Number(f) > await highestFileNumber(db)) ops.push(kvSet(db, 'xl:fileno', f));
  await db.batch(ops);
  return { ok: true, file: f, old };
}
/* nt2: the recipients a note can be addressed to (also paper-file notes, cleanPaperFileMessages) */
const NT2_K = ['surg', 'unc', 'pros', 'lab', 'plan', 'cons', 'staff'];
/* the notes of a patient: op = list / add / edit / del */
async function handlePatientNote(db, req, role) {
  /* pk3: the lab writes notes at stage «لابراتوار» and may change / delete only its own notes */
  if (role === 'lab') { const op = String((req && req.op) || 'list');
    if (op === 'add' || op === 'edit') { req.stage = 'lab'; if (!tcut(String(req.author || '').trim(), 60)) req.author = tcut(req.by, 60) || 'لابراتوار'; }
    if (op === 'edit' || op === 'del') { const n = await db.prepare('SELECT role FROM fx_note WHERE id=? AND del=0').bind(tcut(req.nid, 60)).first(); if (!n) return { ok: false, error: 'این توضیح پیدا نشد.' }; if (n.role !== 'lab') return { ok: false, error: 'لابراتوار فقط توضیح‌های خودش را می‌تواند تغییر دهد.' }; } }
  /* writer required on add / edit; writer + recipients are stored right after the note itself */
  const op = String((req && req.op) || 'list');
  if (op === 'add' || op === 'edit') { if (!tcut(String(req.author || '').trim(), 60)) return { ok: false, error: 'نویسنده‌ی توضیح را بنویسید.' }; }
  const saveWriterAndRecipients = nid => {
    const to = [...new Set((Array.isArray(req.to) ? req.to : []).map(String).filter(k => NT2_K.includes(k)))];
    return db.prepare('UPDATE fx_note SET author=?, tos=? WHERE id=?').bind(tcut(String(req.author || '').trim(), 60), JSON.stringify(to), nid).run();
  };
  await initPatientNotesTable(db);
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (op === 'list') { const t = await db.prepare('SELECT kind, done FROM tasks WHERE plan=?').bind(o.id).all(); return { ok: true, notes: await listPatientNotes(db, o.id), stage: currentNoteStage(o, t.results) }; }
  if (!FX_W[role]) return { ok: false, error: 'با این ورود فقط می‌توانید توضیحات را ببینید.' };
  const who = tcut(req.by, 60) || '', now = nowIso();
  if (op === 'del') {
    const n = await db.prepare('SELECT id FROM fx_note WHERE id=? AND plan=? AND del=0').bind(tcut(req.nid, 60), o.id).first(); if (!n) return { ok: false, error: 'این توضیح پیدا نشد.' };
    await db.prepare('UPDATE fx_note SET del=1, upd=?, updBy=? WHERE id=?').bind(now, who, n.id).run();
    return { ok: true, id: o.id };
  }
  const kind = req.kind === 'pen' ? 'pen' : 'text', text = tcut(req.text, kind === 'pen' ? 300 : 4000), img = kind === 'pen' ? String(req.img || '') : '';
  if (kind === 'pen' && !(img.length < 700000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(img))) return { ok: false, error: 'نوشته‌ی دستی ذخیره نشد؛ دوباره بنویسید.' };
  if (kind === 'text' && !text) return { ok: false, error: 'متن توضیح خالی است.' };
  const stage = typeof req.stage === 'string' && Object.prototype.hasOwnProperty.call(FX_ST, req.stage) ? req.stage : 'other';
  if (op === 'add') {
    const id = uuid();
    await db.prepare('INSERT INTO fx_note (id,plan,at,stage,role,by,kind,text,img,upd,updBy,del) VALUES (?,?,?,?,?,?,?,?,?,?,?,0)').bind(id, o.id, now, stage, role, who, kind, text, img, '', '').run();
    await saveWriterAndRecipients(id);
    return { ok: true, id: o.id, nid: id, stage };
  }
  if (op === 'edit') {
    const n = await db.prepare('SELECT id FROM fx_note WHERE id=? AND plan=? AND del=0').bind(tcut(req.nid, 60), o.id).first(); if (!n) return { ok: false, error: 'این توضیح پیدا نشد.' };
    await db.prepare('UPDATE fx_note SET stage=?, kind=?, text=?, img=?, upd=?, updBy=? WHERE id=?').bind(stage, kind, text, img, now, who, n.id).run();
    await saveWriterAndRecipients(n.id);
    return { ok: true, id: o.id, nid: n.id, stage };
  }
  return { ok: false, error: 'درخواست نامعتبر' };
}