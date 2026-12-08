/* ---- fix5: separate counter for the public intake form ---- */
const ikKey = ip => 'failik:' + ipKey(ip) + ':' + Math.floor(Date.now() / 9e5);
async function ikChk(db, ip) { return (Number(await kvGet(db, ikKey(ip))) || 0) >= 20; }
async function ikAdd(db, ip) { await db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(ikKey(ip), Date.now()).run(); }

/* ---- pos: card readers (fin_bank kind='pos') ---- */
let POS_INIT = false;
async function posInit(db) {
  if (POS_INIT) return; await finInit(db);
  if (!(await kvGet(db, 'posSeed1'))) {
    for (const n of []) { const ex = await db.prepare(`SELECT id FROM fin_bank WHERE kind='pos' AND name=?`).bind(n).first(); if (!ex) await finCatSave(db, { t: 'bank', x: { name: n, kind: 'pos' } }); }
    await kvSet(db, 'posSeed1', nowIso()).run();
  }
  POS_INIT = true;
}
async function posList(db) { await posInit(db); await fin1Seed(db); const r = await db.prepare(`SELECT id, name, acc, active FROM fin_bank WHERE kind='pos' AND id<>'pos-main' ORDER BY rowid`).all(); return { ok: true, items: r.results }; }
async function posSave(db, req) {
  await posInit(db); const x = req.x || {}, name = tcut(x.name, 80);
  if (x.id) { const o = await db.prepare(`SELECT * FROM fin_bank WHERE id=? AND kind='pos'`).bind(String(x.id)).first(); if (!o) return { ok: false, error: 'این کارتخوان پیدا نشد.' };
    return finCatSave(db, { t: 'bank', x: { id: o.id, name: name || o.name, kind: 'pos', accno: o.accno || '', active: x.active === undefined ? !!o.active : !!x.active } }); }
  if (!name) return { ok: false, error: 'نام کارتخوان را بنویسید.' };
  if (await db.prepare(`SELECT id FROM fin_bank WHERE kind='pos' AND name=? AND id<>'pos-main'`).bind(name).first()) return { ok: false, error: 'کارتخوانی با این نام هست.' };
  return finCatSave(db, { t: 'bank', x: { name, kind: 'pos' } });
}
/* ---- one-time: approve prescription templates so discharge works (doctor reviews later) ---- */
const RX_BLANK = 'داروها را پزشک معالج در این بخش می‌نویسد:\n۱. ..................................................\n۲. ..................................................\n۳. ..................................................\n۴. ..................................................\nمهر و امضای پزشک: ............................';
async function rxAutoApprove(db) {
  if (await kvGet(db, 'rxAuto1')) return;
  const t = parse(await kvGet(db, 'rxtpl'), null) || JSON.parse(JSON.stringify(RX_DEFAULT));
  if (!t.approved) {
    t.items = (t.items || []).map(x => x.kind === 'rx' && /این متن نمونه است/.test(x.text || '') ? Object.assign({}, x, { title: 'نسخه‌ی بعد از جراحی', text: RX_BLANK }) : x);
    t.approved = true; t.by = 'تأیید موقت به دستور مدیر — پزشک بعداً بازبینی کند'; t.at = nowIso();
    await kvSet(db, 'rxtpl', JSON.stringify(t)).run();
  }
  await kvSet(db, 'rxAuto1', nowIso()).run();
}

const taskIns = (db, o, kind, due, info, ph) => db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)')
  .bind(uuid(), o.id, o.name || '', tcut(ph !== undefined ? ph : (parse(o.data, {}).h || {}).phone, 30), kind, due, nowIso(), tcut(info, 300));
const closeTasks = (db, plan, kinds, note) => db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind IN (${kinds.map(() => '?').join(',')})`).bind(nowIso(), tcut(note, 300), plan, ...kinds);

/* ---- payments (consultant) ---- */
function cleanPay(p) { return fin1Pay(p, cleanPay0(p)); }
function cleanPay0(p) {
  p = p || {}; const kind = ['cash', 'card', 'chq'].includes(p.kind) ? p.kind : '';
  const amount = Math.max(0, Math.min(1e13, parseInt(toEnD(p.amount).replace(/[^\d]/g, ''), 10) || 0));
  return { kind, part: ['s', 'p'].includes(p.part) ? p.part : '', amount, due: kind === 'chq' && isDay(p.due) ? p.due : '', no: tcut(toEnD(p.no), 40), bank: tcut(p.bank, 60), note: tcut(p.note, 300), by: tcut(p.by, 60), pos: kind === 'card' ? tcut(p.pos, 40) : '' };
}
async function payAdd(db, req) { /* folded (step2 batch 13): base (payAddCore) → fix7d → q10 → m18 */
  /* q10 (owner, 2026-11-10): cheque payee check (a typed payee is accepted; «*» alone is refused) */
  { const e = q10Payee(req); if (e) return { ok: false, error: e }; }
  /* fix7d: amount check (M7), closed cash day (M2), card-to-card / cheque fields (M3) */
  await fx7Init(db);
  { const e = fx7AmtErr(req.pay && req.pay.amount); if (e) return { ok: false, error: e }; }
  const role = req._r5 || req._role || '';
  const ex = req.pid ? await db.prepare('SELECT st FROM pays WHERE id=?').bind(tcut(req.pid, 60)).first() : null;
  if (role !== 'accountant' && !(ex && ex.st !== 'del') && await fx7Closed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) };
  const q = await fx7MapPay(db, req.pay);
  const r = await payAddCore(db, Object.assign({}, req, { pay: q }));
  if (r && r.ok && !r.dup && r.id) { try { await fx7PayCols(db, r.id, q).run(); } catch (x) { } }
  /* m18 (4): «وصول مانده» closes when nothing is left to collect (cheques in hand count as paid, as everywhere) */
  try { if (r && r.ok && req && req.id) { const tk = await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='collect' AND done=0").bind(String(req.id)).all();
    if (tk.results.length) { const o = await getRow(db, req.id), b = o ? await fx4Bal(db, o) : null;
      if (b && b.rest <= 0) { const now = nowIso(); await db.batch([...tk.results.map(t => db.prepare("UPDATE tasks SET done=1, doneAt=?, note=?, by=? WHERE id=? AND done=0").bind(now, 'مانده پرداخت شد', tcut((req.pay || {}).by, 60), t.id)), bump(db)]); r.collectClosed = tk.results.length; } } } } catch (e) { }
  return r;
}
async function payAddCore(db, req) { /* the base payAdd; called only by payAdd (fix7d passes a copy of req with the mapped pay) */
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const p = cleanPay(req.pay);
  if (!p.kind) return { ok: false, error: 'نوع پرداخت را انتخاب کنید.' };
  if (!p.amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
  if (p.kind === 'chq' && !p.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; { const e1 = id1Chq(p); if (e1) return { ok: false, error: e1 }; }
  if (p.pos) { await posInit(db); if (!(await db.prepare(`SELECT id FROM fin_bank WHERE id=? AND kind='pos'`).bind(p.pos).first())) return { ok: false, error: 'کارتخوان انتخاب‌شده پیدا نشد.' }; }
  const now = nowIso(); let id = tcut(req.pid, 60) || uuid();
  { const ex0 = await db.prepare('SELECT plan, kind, amount, due, st FROM pays WHERE id=?').bind(id).first(); /* fx3: a payment entered again after it was deleted gets a new id; a different payment under the same id is refused */
    if (ex0 && ex0.st === 'del') { const base = id.slice(0, 48); id = ''; for (let k = 1; k < 40 && !id; k++) { const c = base + '-r' + k, e = await db.prepare('SELECT plan, kind, amount, due, st FROM pays WHERE id=?').bind(c).first(); if (!e) id = c; else if (e.st !== 'del') { if (e.plan === o.id && e.kind === p.kind && Number(e.amount) === p.amount && String(e.due || '') === String(p.due || '')) return { ok: true, id: c, dup: true }; return { ok: false, error: 'این پرداخت قبلاً دوباره ثبت شده است؛ صفحه را تازه کنید.' }; } } if (!id) return { ok: false, error: 'شناسه‌ی پرداخت تکراری است.' }; } /* fx4: the same id on every resend */
    else if (ex0 && (ex0.plan !== o.id || ex0.kind !== p.kind || Number(ex0.amount) !== p.amount || String(ex0.due || '') !== String(p.due || ''))) return { ok: false, error: 'این پرداخت قبلاً با مبلغ یا نوع دیگری ثبت شده است؛ صفحه را تازه کنید و دوباره ثبت کنید.' }; }
  const [ins] = await db.batch([db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, o.id, o.name || '', p.kind, p.part, p.amount, p.due, p.no, p.bank, p.kind === 'chq' ? 'wait' : 'ok', now, p.by, p.note, now, p.pos), bump(db)]);
  if (!ins.meta.changes) { const ex = await db.prepare('SELECT plan, kind FROM pays WHERE id=?').bind(id).first(); if (!ex || ex.plan !== o.id || ex.kind !== p.kind) return { ok: false, error: 'شناسه‌ی پرداخت تکراری است؛ دوباره ثبت کنید.' }; return { ok: true, id, dup: true }; }
  return { ok: true, id };
}
async function paySet(db, req, role) { /* folded (step2 batch 13): base → q10 */
  { const e = q10Payee(req); if (e) return { ok: false, error: e }; } /* q10 (owner, 2026-11-10): cheque payee check */
  const st = ['wait', 'ok', 'bounce', 'del'].includes(req.st) ? req.st : '';
  if (!st) return { ok: false, error: 'وضعیت نامعتبر است.' };
  const row = await db.prepare('SELECT * FROM pays WHERE id=?').bind(String(req.pid || '')).first();
  if (!row) return { ok: false, error: 'این پرداخت پیدا نشد.' };
  if (row.st === 'del') return { ok: false, error: 'این پرداخت قبلاً حذف شده است.' };
  { const set = await finSet(db); if (set.lockDay && tehranDay(row.at) <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' }; }
  if (role !== 'accountant') { const cl = await db.prepare('SELECT day FROM cash WHERE day=?').bind(tehranDay(row.at)).first(); if (cl) return { ok: false, error: 'صندوق آن روز بسته شده است؛ تغییر یا حذف این پرداخت فقط با حسابدار ممکن است.' }; }
  const r = await db.prepare('UPDATE pays SET st=?, upd=?, note=CASE WHEN ?<>\'\' THEN ? ELSE note END WHERE id=?').bind(st, nowIso(), tcut(req.note, 300), tcut(req.note, 300), row.id).run();
  if (!r.meta.changes) return { ok: false, error: 'این پرداخت پیدا نشد.' };
  if (st === 'bounce') { try { await fx3Collect(db, row.plan, 'چک برگشتی ' + (Number(row.amount) || 0) + ' تومان' + (row.no ? ' (شماره ' + row.no + ')' : '')); } catch (e) { } } /* fx3 */
  await bump(db).run();
  return { ok: true, pay: { patient: tcut(row.name, 60), kind: row.kind, amount: Number(row.amount) || 0, day: tehranDay(row.at), from: row.st, to: st } };
}

/* ---- prosthesis stages + lab orders ---- */
/* prosSet: set the prosthesis stage. Layers folded in run order, outer first: lb1, pl11, fix7c W8, fix6a; then prosSetCore = the base. */
async function prosSet(db, req) {
  let r;
  /* pl11, owner 2026-11-05: a patient «فقط ایمپلنت» → skipped (the lb1 step below still runs, as before) */
  try { const o = await getRow(db, String((req && req.id) || '')); if (o && pl11IO(o)) r = { ok: true, skipped: 'iOnly' }; } catch (e) { }
  if (!r) {
    /* fix7c W8: no prosthesis case for a patient without surgery (prosthesis-only and paper files excepted) */
    if (!req._auto) { const o = await getRow(db, req.id); if (o && !o.pros && !f7cCanPros(o)) return { ok: false, error: F7C_NOSURG }; }
    r = await prosSetCore(db, req);
    /* fix6a: delivered by any path → the «کار لابراتوار آماده» task is closed */
    if (r && r.ok && r.pros && r.pros.stage === 'done') { const id = String(req.id || ''); const c = await closeTasks(db, id, ['labready'], 'پروتز تحویل شد').run(); if (c && c.meta && c.meta.changes) await bump(db).run(); }
  }
  /* lb1, owner 2026-11-23: the step put the case at the lab and nothing is open there → an automatic lab item */
  try { if (r && r.ok && req && req.id) await lbEnsure(db, req.id, tcut(req.by, 60) || 'پزشک', false); } catch (e) { }
  return r;
}
/* the base (used only by prosSet) */
async function prosSetCore(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const st = PROS_ST.includes(req.stage) && !['fail', 'pause'].includes(req.stage) ? req.stage : '';
  if (!st) return { ok: false, error: 'مرحله نامعتبر است.' };
  const pr = parse(o.pros, null) || { log: [], type: pr2TypeOf(o) }; pr.log = pr.log || []; pr.type = pr2Type(pr);
  if (pr.stage === 'pause' || pr.stage === 'fail') return { ok: false, error: pr.stage === 'pause' ? 'درمان پروتز متوقف است؛ اول «ادامه‌ی درمان» را بزنید.' : 'شکست ایمپلنت ثبت شده؛ مراحل بعد از کاشت دوباره شروع می‌شود.' };
  if (!pr2Path(pr.type).includes(st)) return { ok: false, error: 'این مرحله در مسیر «' + PR2_TL[pr.type] + '» نیست.' };
  if (pr.stage === st && !req.note && !req.rep) return { ok: true, pros: pr };
  if (pr.stage !== st) { delete pr.wait; if (st !== 'lab') delete pr.after; }
  if (st === 'done' && pr.repair) { pr.repairs = (pr.repairs || []).concat([Object.assign({}, pr.repair, { end: nowIso(), res: 'lab' })]).slice(-10); delete pr.repair; }
  pr.stage = st; pr.at = nowIso(); pr.log.push(Object.assign({ k: st, at: pr.at, by: tcut(req.by, 60), note: tcut(req.note, 300) }, req.rep ? { rep: 1 } : {})); pr.log = pr.log.slice(-60);
  const ops = [db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)];
  if (st === 'done') {
    ops.push(db.prepare(`UPDATE labs SET st='done', upd=? WHERE plan=? AND st NOT IN ('done','cancel')`).bind(nowIso(), o.id), lbump(db));
    const has = await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(o.id).first();
    if (!has) ops.push(taskIns(db, o, 'recall', addMonths(6), 'چکاپ ۶ ماهه بعد از تحویل پروتز'));
    if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='pweek' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'pweek', addDays(7), 'تماس یک هفته بعد از تحویل پروتز'));
  }
  await db.batch(ops);
  return { ok: true, pros: pr };
}
/* ---- patient images and documents (radiographs, photos, PDFs) ---- */
const FILE_KINDS = ['opg', 'cbct', 'pre', 'post', 'intra', 'doc', 'other'], FILE_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
async function fileAdd(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const f = req.file || {}, data = String(f.data || ''), thumb = String(f.thumb || '');
  if (!FILE_MIME.includes(f.mime)) return { ok: false, error: 'فقط عکس (JPG، PNG) یا PDF.' };
  if (!data || data.length > 1900000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return { ok: false, error: 'فایل بیش از حد بزرگ است (حداکثر حدود ۱٫۴ مگابایت).' };
  if (thumb && (thumb.length > 60000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(thumb))) return { ok: false, error: 'پیش‌نمایش نامعتبر است.' };
  const n = await db.prepare('SELECT COUNT(*) AS n FROM files WHERE plan=? AND del=0').bind(o.id).first();
  if (n && n.n >= 80) return { ok: false, error: 'برای این بیمار بیش از ۸۰ فایل ثبت شده است.' };
  const id = uuid(), now = nowIso();
  await db.batch([db.prepare('INSERT INTO files (id,plan,kind,name,mime,size,thumb,data,note,at,by,del) VALUES (?,?,?,?,?,?,?,?,?,?,?,0)')
    .bind(id, o.id, FILE_KINDS.includes(f.kind) ? f.kind : 'other', tcut(f.name, 120), f.mime, Math.round(data.length * 3 / 4), thumb, data, tcut(f.note, 300), now, tcut(req.by, 60)), bump(db)]);
  return { ok: true, id };
}
async function fileGet(db, req) {
  const f = await db.prepare('SELECT id, plan, kind, name, mime, data, at, by FROM files WHERE id=? AND del=0').bind(String(req.fid || '')).first();
  return f ? { ok: true, file: f } : { ok: false, error: 'این فایل پیدا نشد.' };
}
async function fileDel(db, req) {
  const r = await db.prepare('UPDATE files SET del=1 WHERE id=? AND del=0').bind(String(req.fid || '')).run();
  if (!r.meta.changes) return { ok: false, error: 'این فایل پیدا نشد.' };
  await bump(db).run(); return { ok: true };
}
/* ---- personal accounts (manager) and the change log ---- */
const USER_ROLES = ['doctor', 'consultant', 'staff', 'surgery', 'lab', 'inventory', 'manager', 'accountant'];
async function userList(db) {
  /* m42 */ await m42Init(db);
  const { results } = await db.prepare('SELECT id, name, role, active, created, upd, by, lab, CASE WHEN ph IS NOT NULL AND ph<>\'\' THEN 1 ELSE 0 END hp FROM users ORDER BY active DESC, role, name').all();
  const r = { ok: true, items: results };
  /* m42: each row carries all its roles */
  try { const m = new Map((await db.prepare('SELECT id, role, roles FROM users').all()).results.map(u => [u.id, m42Roles(u)])); (r.items || []).forEach(x => { x.roles = m.get(x.id) || [x.role]; }); } catch (e) { console.error('m42 list', e && e.message); }
  return r;
}
async function userSave(db, req) {
  /* m42: one person may hold several roles (u.roles); the main role is lab when lab is among them */
  await m42Init(db); const u = (req && req.u) || {}; let roles = null;
  if (Array.isArray(u.roles)) { roles = [...new Set(u.roles.filter(x => USER_ROLES.includes(x)))]; if (!roles.length) return { ok: false, error: 'دست‌کم یک نقش انتخاب کنید.' };
    u.role = roles.includes('lab') ? 'lab' : roles[0]; }
  const r = await userSaveCore(db, req);
  /* m36: an employee who is switched off no longer holds waiting steps */
  try { const u = (req && req.u) || {}; if (r && r.ok && u.id && u.role === 'lab' && (u.active === false || u.active === 0)) {
    const x = await db.prepare(`UPDATE lab_step SET asg=NULL, asg_name=NULL WHERE asg=? AND st='pend' AND lab IN (SELECT id FROM labs WHERE st IN ('new','recv','making','redo'))`).bind(String(u.id)).run();
    if (x.meta && x.meta.changes) await db.batch([lbump(db), bump(db)]); } } catch (e) { console.error('m36 userSave', e && e.message); }
  /* m42: store the roles */
  try { if (r && r.ok && roles) { const row = u.id ? { id: String(u.id) } : await db.prepare('SELECT id FROM users WHERE name=? AND role=? ORDER BY created DESC LIMIT 1').bind(tcut(String(u.name || '').trim(), 60), u.role).first();
    if (row) { await db.prepare('UPDATE users SET roles=? WHERE id=?').bind(JSON.stringify(roles), row.id).run(); PW_CACHE.clear(); } } } catch (e) { console.error('m42 save', e && e.message); return { ok: false, error: 'نقش‌ها ذخیره نشد. دوباره تلاش کنید.' }; }
  return r;
}
/* the original userSave body (only called by userSave above) */
async function userSaveCore(db, req) {
  const u = req.u || {}, name = tcut(String(u.name || '').trim(), 60), role = USER_ROLES.includes(u.role) ? u.role : '', pw = String(u.pw || ''), now = nowIso();
  if (name.length < 2) return { ok: false, error: 'نام را کامل بنویسید.' };
  if (!role) return { ok: false, error: 'نقش را انتخاب کنید.' };
  const old = u.id ? await db.prepare('SELECT * FROM users WHERE id=?').bind(String(u.id)).first() : null;
  if (u.id && !old) return { ok: false, error: 'این کاربر پیدا نشد.' };
  if (!old && !pw) return { ok: false, error: 'برای کاربر تازه رمز بگذارید.' };
  let ph = old ? old.ph : '', pk = old ? old.pk || '' : '';
  if (pw) {
    if (pw.length < 8) return { ok: false, error: 'رمز باید دست‌کم ۸ حرف یا رقم باشد.' };
    const clash = await p7Clash(db, pw, '', old ? old.id : '', false);
    ph = await p7Hash(pw); pk = await p7Tag(pw);
    if (clash) return { ok: false, error: 'این رمز قابل استفاده نیست؛ رمز دیگری انتخاب کنید.' };
  }
  const active = u.active === false || u.active === 0 ? 0 : 1, by = tcut(req.by, 60);
  let labj = old ? old.lab || null : null; if (role === 'lab' && u.lab && typeof u.lab === 'object') { const LD = await l2Defs(db), dep = new Set(LD.depts.map(d => d.id)); labj = JSON.stringify({ depts: (Array.isArray(u.lab.depts) ? u.lab.depts : []).map(Number).filter(x => dep.has(x)).slice(0, 120), sup: u.lab.sup ? 1 : 0, recep: u.lab.recep ? 1 : 0, designer: u.lab.designer ? 1 : 0 }); }
  if (active && !ph) return { ok: false, error: 'برای فعال کردن این حساب اول رمز بگذارید.' };
  if (old) await db.prepare('UPDATE users SET name=?, role=?, ph=?, pk=?, active=?, upd=?, by=?, lab=? WHERE id=?').bind(name, role, ph, pk || null, active, now, by, labj, old.id).run();
  else await db.prepare('INSERT INTO users (id,name,role,ph,pk,active,created,upd,by,lab) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(uuid(), name, role, ph, pk, active, now, now, by, labj).run();
  PW_CACHE.clear(); Q_CACHE.clear(); if (role === 'lab' || (old && old.role === 'lab')) await l2bump(db).run();
  return { ok: true };
}
const AUDIT_SKIP = { labOrder: 1, labRet: 1, mgrReport: 1, invReport: 1, finCatalog: 1, finInvList: 1, finSuggest: 1, finJournal: 1, finTrial: 1, finLedger: 1, finParties: 1, finPayee: 1, finStatements: 1, finDash: 1, finProfit: 1, finTax: 1, finPayroll: 1, finChqoList: 1, finSync: 1, intakeGet: 1, intakeSubmit: 1, rxGet: 1, winback: 1, attMe: 1, attReport: 1, perf: 1, cashDay: 1, accReport: 1, ping: 1, list: 1, get: 1, queue: 1, apptList: 1, prosList: 1, labList: 1, invGet: 1, stats: 1, fileGet: 1, userList: 1, auditList: 1, backup: 1, patient: 1, import: 1, pwSharedGet: 1, surgEditList: 1, m43Get: 1, m43Apply: 1, m51Dup: 1, m52SurgDisc: 1, m54Pat: 1 }; /* m42, m42d, m43c, m51a, m52a, m54a: read-only actions, not audited */
async function auditLog(db, req, out) {
  /* lab8: lab rows carry the person and the step (shared password = «رمز مشترک لاب»); reads are not logged */
  if (req && req._role) {
    const a = req.action, lab = req._role === 'lab' || req._role === 'manager';
    if (a === 'lab5' && L8_RO[String(req.op || '')]) return;
    if (lab && (a === 'lab5' || a === 'labStep' || a === 'labStart' || a === 'lab4New' || a === 'labSet' || (a === 'labFile' && ['begin', 'del'].includes(req.op)) || (a === 'labDefs' && (req.op || 'get') !== 'get'))) {
      if (!out || out.ok === false || out.same || out.stale) return;
      const w = await l8Who(db, req), s = {}, put = (k, v) => { if (v !== undefined && v !== null && v !== '') s[k] = v; };
      put('op', tcut(req.op, 20)); put('st', tcut(req.st, 20));
      if (req.sid) { const st = await db.prepare('SELECT dname, idx FROM lab_step WHERE id=?').bind(String(req.sid)).first(); put('step', st ? st.dname : ''); put('stepNo', st ? st.idx + 1 : ''); }
      put('note', tcut(req.text || req.note || req.reason, 80)); put('uid', tcut(req.uid, 40)); put('dept', tcut(req.dept, 10)); put('box', tcut(req.box, 10)); put('file', a === 'labFile' ? tcut(req.name, 60) : '');
      if (req.x && req.x.name) put('name', tcut(req.x.name, 60)); if (req.order && typeof req.order === 'object') put('teeth', (req.order.teeth || []).length); if (req.wt) put('wt', tcut(req.wt, 10)); if (req.from !== undefined && req.from !== '') put('from', tcut(req.from, 4));
      const target = tcut(req.lid || req.id || req.fid || (out && out.id) || '', 60);
      await db.prepare('INSERT INTO audit (at,user,role,action,target,info,ip) VALUES (?,?,?,?,?,?,?)').bind(nowIso(), tcut(w.name, 60), req._role, tcut(a, 30), target, JSON.stringify(s).slice(0, 700), tcut(req._ip, 60)).run();
      return;
    }
  }
  if (!req || !req._role || AUDIT_SKIP[req.action] || (req.action === 'invPo' && !['new', 'cancel'].includes(req.op)) || (req.action === 'invFin' && req.op !== 'costSave') || (req.action === 'labFile' && !['begin', 'del'].includes(req.op)) || (req.action === 'labDefs' && (req.op || 'get') === 'get') || (req.action === 'settings' && !(req.settings && typeof req.settings === 'object'))) return;
  if (!out || out.ok === false || out.same || out.stale) return;
  const s = {}, put = (k, v) => { if (v !== undefined && v !== null && v !== '') s[k] = v; };
  ['stage', 'st', 'type', 'n', 'rep', 'kind', 'undo', 'next', 'note', 'actual', 'planned', 'finish', 'doc'].forEach(k => put(k, typeof req[k] === 'string' ? req[k].slice(0, 80) : req[k]));
  if (req.pay && typeof req.pay === 'object') put('pay', { kind: req.pay.kind, part: req.pay.part, amount: req.pay.amount, due: req.pay.due });
  if (req.appt && typeof req.appt === 'object') put('appt', { name: tcut(req.appt.name, 40), day: req.appt.day, time: req.appt.time, kind: req.appt.kind });
  if (Array.isArray(req.pays)) put('pays', { n: req.pays.length, sum: req.pays.reduce((a, p) => a + (Number(p && p.amount) || 0), 0) });
  if (req.patient && typeof req.patient === 'object') put('patient', tcut(req.patient.name, 60));
  if (req.record && req.record.data && req.record.data.h) put('patient', tcut(req.record.data.h.name, 60));
  if (req.order && typeof req.order === 'object') put('teeth', (req.order.teeth || []).length);
  if (/^inv[A-Z]/.test(String(req.action))) { put('price', req.price); put('invNo', tcut(req.inv, 40)); put('day', req.day); put('sup', tcut(req.sup, 60));
    if (req.r && typeof req.r === 'object') put('recv', { sup: tcut(req.r.sup, 60), inv: tcut(req.r.inv, 40), day: req.r.day, po: tcut(req.r.po, 60), lines: Array.isArray(req.r.lines) ? req.r.lines.length : 0, total: out && out.total });
    if (req.c && typeof req.c === 'object') put('count', { lines: Array.isArray(req.c.lines) ? req.c.lines.length : 0, diff: out && out.diff });
    if (req.po && typeof req.po === 'object') put('po', { sup: tcut(req.po.sup, 60), lines: Array.isArray(req.po.lines) ? req.po.lines.length : 0, no: out && out.no }); if (req.op) put('op', tcut(req.op, 20));
    if (req.s && typeof req.s === 'object') put('supName', tcut(req.s.name, 60)); if (Array.isArray(req.rows)) put('rows', req.rows.length); }
  if (req.action === 'lab5') { put('op', tcut(req.op, 20)); if (req.lid) put('lid', tcut(req.lid, 60)); if (req.reason) put('reason', tcut(req.reason, 80)); if (req.amount) put('amount', tcut(req.amount, 20)); if (req.x && req.x.name) put('name', tcut(req.x.name, 60)); }
  if (req.file && typeof req.file === 'object') put('file', { kind: req.file.kind, name: tcut(req.file.name, 60) });
  if (req.settings && typeof req.settings === 'object') put('settings', Object.keys(req.settings).slice(0, 20));
  if (out && out.pay && typeof out.pay === 'object') put('payRow', out.pay);
  if (req.u && typeof req.u === 'object') put('user', { name: tcut(req.u.name, 40), role: req.u.role, active: req.u.active, pw: req.u.pw ? 'تغییر کرد' : undefined });
  const target = tcut(req.id || req.lid || req.aid || req.pid || req.fid || (req.record && req.record.id) || (out && out.id) || '', 60);
  if (Math.random() < 0.01) await db.prepare('DELETE FROM audit WHERE at < ?').bind(new Date(Date.now() - 400 * 864e5).toISOString()).run();
  await db.prepare('INSERT INTO audit (at,user,role,action,target,info,ip) VALUES (?,?,?,?,?,?,?)').bind(nowIso(), req._user ? req._user.name : '', req._role, tcut(req.action, 30), target, JSON.stringify(s).slice(0, 700), tcut(req._ip, 60)).run();
}
async function auditList(db, req) {
  const lim = Math.min(500, Math.max(20, Number(req.limit) || 200)), w = [], a = [];
  if (isDay(req.from)) { w.push('a.at >= ?'); a.push(tehStart(req.from)); }
  if (isDay(req.to)) { w.push('a.at < ?'); a.push(tehStart(addDays(1, req.to))); }
  if (req.user) { w.push('a.user = ?'); a.push(tcut(req.user, 60)); }
  if (req.act) { w.push('a.action = ?'); a.push(tcut(req.act, 30)); }
  if (req.before) { w.push('a.n < ?'); a.push(Number(req.before) || 0); }
  const { results } = await db.prepare(`SELECT a.*, COALESCE(p.name, l.name, ap.name, pp.name, fp.name, '') AS pname FROM audit a LEFT JOIN plans p ON p.id=a.target LEFT JOIN labs l ON l.id=a.target LEFT JOIN appts ap ON ap.id=a.target LEFT JOIN pays py ON py.id=a.target LEFT JOIN plans pp ON pp.id=py.plan LEFT JOIN files f ON f.id=a.target LEFT JOIN plans fp ON fp.id=f.plan ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY a.n DESC LIMIT ${lim}`).bind(...a).all();
  return { ok: true, items: results };
}
async function prosMap(db, req) {
  /* fix7c W8: no prosthesis case for a patient without surgery (prosthesis-only and paper files excepted) */
  { const o = await getRow(db, req.id); if (o && !o.pros && !f7cCanPros(o)) return { ok: false, error: F7C_NOSURG }; }
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const src = req.map && typeof req.map === 'object' && !Array.isArray(req.map) ? req.map : {}, m = {};
  Object.keys(src).slice(0, 40).forEach(k => { if (/^[UL][RL][1-8]$/.test(k) && (src[k] === 'a' || src[k] === 'p')) m[k] = src[k]; });
  const pr = parse(o.pros, null) || { log: [], stage: 'heal', at: nowIso() };
  pr.map = m; pr.mapNote = tcut(req.note, 300); pr.mapBy = tcut(req.by, 60); pr.mapAt = nowIso();
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
  return { ok: true, pros: pr };
}
function cleanOrder(x) {
  x = x || {}; const t = (v, n) => tcut(v, n);
  const TK = v => /^([UL][RL][1-8]|[1-4][1-8])$/.test(v), teeth = (Array.isArray(x.teeth) ? x.teeth : []).slice(0, 32).map(v => t(v, 4)).filter(TK);
  const d = { for: PR2_FOR.includes(x.for) ? x.for : 'tryin', meth: Object.prototype.hasOwnProperty.call(PR2_METH, x.meth) ? x.meth : '', teeth, pon: (Array.isArray(x.pon) ? x.pon : []).slice(0, 32).map(v => t(v, 4)).filter(v => TK(v) && teeth.includes(v)), type: t(x.type, 40), mat: t(x.mat, 40), abut: t(x.abut, 40), ret: t(x.ret, 20),
    shade: t(x.shade, 20), sys: t(x.sys, 120), doc: t(x.doc, 80), note: t(x.note, 1000), by: t(x.by, 60), txt: t(x.txt, 1000), file: l6Q(x.file).slice(0, 30), tbrand: l6TB(x.tbrand) };
  /* lab8: the work-order sheet fields («ایمپلنت», «روکش ایمپلنت» Type + material) are stored */
  const f = l8OrdF(x); if (f.implant.length) d.implant = f.implant[0]; if (f.ctype.length) d.ctype = f.ctype; if (f.cmat.length) d.cmat = f.cmat;
  return d;
}
/* labNew: a lab order from the clinic. Layers folded in run order (outer first): m47a, m23 (3), m22 (5), lab8; then labNewPros (fix7c) → labNewCore (the base). */
async function labNew(db, req) {
  /* m47a (owner, 2026-11-17): order.m47 (no mandatory field) is dropped from a request of the page; only an internal call (no action) keeps it */
  try { if (req && req.action && req.order && typeof req.order === 'object') delete req.order.m47; } catch (e) { }
  /* m23 (owner, 2026-11-13): (3) delivery date in the past: only with an explicit confirmation */
  if (req && req.action === 'labNew') { const e = m23DuePast(req); if (e) return e; }
  /* m22 (owner, 2026-11-13): (5) lab ↔ prosthesis: a second open order for the same step */
  try { if (req && req.action === 'labNew' && !req.dup2) { const o = await getRow(db, String(req.id || '')); if (o) { const f = cleanOrder(req.order).for, lid = tcut(req.lid, 60);
    const ex = (await m22OpenLabs(db, o.id)).find(l => l.id !== lid && ((parse(l.data, {}) || {}).for || 'tryin') === f);
    if (ex) return { ok: false, dup2: 1, error: 'DUP2|' + (ex.no || '') + '|برای این بیمار یک سفارش بازِ همین مرحله (شماره‌ی ' + (ex.no || '') + ') در لابراتوار هست. اگر واقعاً سفارش دیگری لازم است دوباره تأیید کنید؛ وگرنه همان سفارش را ویرایش یا «اصلاح» کنید.' }; } } } catch (e) { console.error('m22 labNew', e && e.message); }
  /* lab8 (owner, 2026-11-04): the clinic side — mandatory work-order sheet fields; the registration goes to «نظارت» */
  if (req && req.order && typeof req.order === 'object') { const e = l8OrdErr(req.order); if (e) return { ok: false, error: e }; }
  const r = await labNewPros.apply(this, arguments);
  if (r && r.ok && !r.dup) await l8Ev(db, req, r.id, 'reg', { detail: 'ثبت سفارش از کلینیک' + (req.order && req.order.for ? ' · ' + ({ tryin: 'رزین پیچ‌شونده', rabt: 'رزین اباتمنت', deliv: 'کار نهایی', abut: 'اباتمنت' }[req.order.for] || '') : '') });
  return r;
}
/* fix7c W8 + A2 + A6 + W9: lab orders (used only by labNew) */
async function labNewPros(db, req) {
  const o = await getRow(db, req.id); if (!o) return labNewCore.apply(this, arguments);
  const pr = parse(o.pros, null), d = cleanOrder(req.order);
  if (!pr || !pr.stage) { if (!f7cCanPros(o)) return { ok: false, error: F7C_NOSURG }; if (d.for === 'tmp') return { ok: false, error: f7cForErr({ stage: '' }, 'tmp') }; return labNewCore.apply(this, arguments); }
  if (!['pause', 'fail'].includes(pr.stage)) { const e = f7cForErr(pr, d.for); if (e) return { ok: false, error: e }; }
  if (d.for !== 'tmp' || ['pause', 'fail'].includes(pr.stage)) return labNewCore.apply(this, arguments);
  const r = await labNewCore.apply(this, arguments); if (!r || !r.ok || r.dup) return r;
  /* a temporary does not start the final prosthesis: the stage stays */
  const o2 = await getRow(db, o.id), p2 = parse(o2.pros, null) || {}; p2.stage = pr.stage; p2.at = pr.at; p2.tmpLab = r.id; if (pr.after) p2.after = pr.after; else delete p2.after;
  const lg = p2.log || []; if (lg.length && lg[lg.length - 1].k === 'lab') Object.assign(lg[lg.length - 1], { k: pr.stage, note: 'سفارش پروتز موقت به لابراتوار' });
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p2), o.id), bump(db)]);
  return r;
}
/* the base lab order (used only by labNewPros) */
async function labNewCore(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const d = cleanOrder(req.order);
  if (!(req.order && req.order.m47) && !d.teeth.length && !d.note) return { ok: false, error: 'دندان‌ها یا توضیح سفارش را مشخص کنید.' };
  const due = isDay(req.due) ? req.due : addDays(10), now = nowIso(), id = tcut(req.lid, 60) || uuid();
  { const ex = await db.prepare('SELECT plan FROM labs WHERE id=?').bind(id).first(); if (ex) return ex.plan === o.id ? { ok: true, id, dup: true } : { ok: false, error: 'شناسه‌ی سفارش تکراری است؛ دوباره ثبت کنید.' }; }
  const pr = parse(o.pros, null) || { log: [], type: pr2TypeOf(o) }; pr.log = pr.log || []; pr.type = pr2Type(pr);
  if (!(req.order && req.order.m47)) { const M4 = pr.map || {}, K4 = Object.keys(M4); if (!K4.some(k => M4[k] === 'a')) return { ok: false, error: 'اول «پایه و پونتیک» را روی چارت دندان تعیین کنید.' }; if (d.teeth.some(k => !K4.includes(k))) return { ok: false, error: 'دندان‌های سفارش باید از پایه‌ها و پونتیک‌های تعیین‌شده باشند.' }; }
  if (pr.stage === 'pause' || pr.stage === 'fail') return { ok: false, error: pr.stage === 'pause' ? 'درمان پروتز متوقف است؛ اول «ادامه‌ی درمان» را بزنید.' : 'شکست ایمپلنت ثبت شده؛ سفارش لابراتوار بعد از کاشت دوباره.' };
  { const im = pr.imp || {}; if (!d.meth && im.meth) d.meth = im.meth; if (!d.shade && im.shade) d.shade = im.shade; if (!d.abut && im.abut) d.abut = im.abut; if (!d.ret && im.ret) d.ret = im.ret; }
  if (pr.after && pr.redo && pr.redo[pr.after] && d.for === pr.after) { d.redo = pr.redo[pr.after]; d.redoFor = pr.after; }
  delete pr.wait;
  pr.stage = 'lab'; pr.at = now; pr.log.push({ k: 'lab', at: now, by: d.by, note: 'سفارش لابراتوار ثبت شد' });
  await db.batch([db.prepare('INSERT OR IGNORE INTO labs (id,plan,name,st,data,due,created,upd,log,no) VALUES (?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(no),1000)+1 FROM labs))')
    .bind(id, o.id, o.name || '', 'new', JSON.stringify(d), due, now, now, JSON.stringify([{ st: 'new', at: now, by: d.by, note: d.note ? 'ثبت سفارش' : '' }])),
    db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db), lbump(db)]);
  try { await l3Init(db); await db.prepare('UPDATE plans SET pref=NULL WHERE id=?').bind(o.id).run(); } catch (e) { }
  return { ok: true, id };
}
/* labSet: change of an order state. Layers folded in run order (outer first): m40, m36, m23 (2)+(3), m22 (5), lab8; then labSetPros (fix7c) → labSetCore (the base). */
async function labSet(db, req, role) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await m40Me(db, req)) return M40_NO;
  /* m23 (owner, 2026-11-13): (2) «اصلاح» on an order the lab has not started is an edit of the order, not a return; (3) a delivery date in the past only with a confirmation */
  if (req && role !== 'lab') { let l0 = null; try { l0 = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); } catch (e) { }
    if (l0 && isDay(req.due) && req.due !== l0.due) { const e = m23DuePast(req); if (e) return e; }
    if (l0 && req.st === 'redo' && (l0.st === 'new' || l0.st === 'recv') && !(await l2Steps(db, l0.id)).length) { /* the lab has not touched it: edit, not a return */
      const note = tcut(req.note, 500), now = nowIso(), by = tcut(req.by, 60) || '', d = parse(l0.data, {}) || {}, log = parse(l0.log, []) || [];
      if (!note) return { ok: false, error: 'بنویسید چه اصلاحی لازم است.' };
      d.note = tcut((d.note ? d.note + '\n' : '') + 'اصلاح: ' + note, 1000);
      d.edits = (Number(d.edits) || 0) + 1; d.editLog = (d.editLog || []).concat([{ at: now, by, ch: [{ k: 'note', l: 'اصلاح پیش از شروع لابراتوار', o: '', n: note }] }]).slice(-30);
      log.push({ st: '', at: now, by, note: 'اصلاح سفارش پیش از شروع لابراتوار (برگشتی نیست): ' + note, lab: 0 });
      await db.batch([db.prepare('UPDATE labs SET data=?, log=?, upd=?, due=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, isDay(req.due) ? req.due : l0.due, l0.id), lbump(db), bump(db)]);
      req.st = ''; req.note = 'اصلاح پیش از شروع لابراتوار: ' + note;
      return { ok: true, edit0: 1 }; } }
  /* m22 (owner, 2026-11-13): (5) lab ↔ prosthesis — the order before the change */
  let l22 = null; try { l22 = await db.prepare('SELECT id, plan, st, data FROM labs WHERE id=?').bind(String((req && req.lid) || '')).first(); } catch (e) { }
  /* lab8 (owner, 2026-11-04): the status change goes to «نظارت» */
  const l8 = await db.prepare('SELECT st FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  const r = await labSetPros.apply(this, arguments);
  if (r && r.ok && l8 && req.st && req.st !== l8.st) { const A = { ready: 'send', redo: 'clientRedo', done: 'deliv', cancel: 'cancel', new: 'reopenClin' }[req.st]; if (A) await l8Ev(db, req, req.lid, A, { detail: tcut(req.note, 300) }); }
  /* m22 (5): cancelling the only order; sending a ready order back to «جدید» */
  try { if (r && r.ok && l22 && l22.plan && role !== 'lab' && req.st && req.st !== l22.st && (req.st === 'cancel' || req.st === 'new')) {
    const o = await getRow(db, l22.plan), pr = o ? parse(o.pros, null) : null;
    if (o && pr && pr.stage && !['done', 'fail', 'pause'].includes(pr.stage)) { const now = nowIso(), by = tcut(req.by, 60) || '', ops = [];
      if (req.st === 'new' && l22.st === 'ready') { /* the work went back to the lab: the patient is not waiting for a try-in any more */
        const lf = (parse(l22.data, {}) || {}).for, to = lf === 'abut' ? 'rabt' : PR2_FOR.includes(lf) ? lf : 'tryin';
        if (pr.stage === to) { pr.after = to; pr.stage = 'lab'; pr.at = now; delete pr.wait; pr.log = (pr.log || []).concat([{ k: 'lab', at: now, by, note: 'سفارش آماده به لابراتوار برگشت؛ نوبت تست لازم نیست' }]).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); }
        if (!(await m22OpenLabs(db, o.id)).some(x => x.st === 'ready')) ops.push(closeTasks(db, o.id, ['labready'], 'سفارش به لابراتوار برگشت'));
      }
      if (req.st === 'cancel' && pr.stage === 'lab' && !(await m22OpenLabs(db, o.id)).length) { /* nothing is being made: the doctor has to order again */
        pr.log = (pr.log || []).concat([{ k: 'lab', at: now, by, note: 'سفارش لابراتوار لغو شد؛ سفارش تازه لازم است' }]).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id));
      }
      if (ops.length) { ops.push(bump(db)); await db.batch(ops); } } } } catch (e) { console.error('m22 labSet', e && e.message); }
  /* m36 (owner, 2026-11-16): «ready» by the lab: the steps finished without acceptance get the sender as the person */
  if (r && r.ok && role === 'lab' && req && req.st === 'ready') { try { const me = await l2Me(db, req); await db.prepare(`UPDATE lab_step SET done_by=?, done_name=?, done_at=? WHERE lab=? AND done_by='system' AND st='done' AND note='بدون پذیرش'`).bind(me.id || 'shared', me.name || 'لابراتوار', nowIso(), String(req.lid || '')).run(); } catch (e) { } }
  return r;
}
/* fix7c A2 temporary, A4 the lab's own work, A5 return / cancel, B2 next piece while a test decision is pending, W9 off-path stage (used only by labSet) */
async function labSetPros(db, req, role) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  if (!l || !l.plan) return labSetCore.apply(this, arguments);
  const d = parse(l.data, {}) || {}, o0 = await getRow(db, l.plan), p0s = o0 ? o0.pros : null, p0 = parse(p0s, null), t0 = nowIso();
  const st = LAB_ST.includes(req.st) ? req.st : '', changed = !!st && st !== l.st;
  const r = await labSetCore.apply(this, arguments);
  if (!r || r.ok === false || !changed || !o0) return r;
  const o1 = await getRow(db, l.plan), p1 = parse(o1 && o1.pros, null), ops = [];
  if (d.byLab) { /* the lab's own work never moves the clinic's prosthesis */
    if ((o1.pros || null) !== (p0s || null)) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(p0s || null, l.plan));
    ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='labready' AND done=0 AND created>=?`).bind(l.plan, t0));
  } else if (d.for === 'tmp') { /* the temporary keeps the stage; its «ready» asks for the temporary delivery */
    if (p0 && p1) { const q = p0; q.log = (p1.log || []).filter(g => !(g.at >= t0 && g.k !== q.stage)).concat(st === 'ready' ? [{ k: q.stage, at: nowIso(), by: role === 'lab' ? 'لابراتوار' : tcut(req.by, 60), note: 'پروتز موقت از لابراتوار آماده شد' }] : []).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(q), l.plan)); }
    if (st === 'ready' && p0 && F7C_EARLY.includes(p0.stage)) ops.push(db.prepare(`UPDATE tasks SET info=? WHERE plan=? AND kind='labready' AND done=0`).bind('کار لابراتوار آماده است (پروتز موقت)|deliv|tmpx', l.plan));
    else ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='labready' AND done=0 AND created>=?`).bind(l.plan, t0));
  } else {
    if (role !== 'lab' && (st === 'redo' || st === 'cancel') && !(await db.prepare(`SELECT id FROM labs WHERE plan=? AND st='ready' LIMIT 1`).bind(l.plan).first()))
      ops.push(closeTasks(db, l.plan, ['labready'], st === 'redo' ? 'برگشت به لابراتوار برای اصلاح' : 'سفارش لابراتوار لغو شد'));
    if (p1 && st === 'ready') {
      let ch = false;
      if (p0 && p0.wait && PR2_TEST.includes(p0.stage) && p1.stage !== p0.stage) { p1.pend = { lid: l.id, to: p1.stage }; p1.stage = p0.stage; p1.at = p0.at; p1.wait = p0.wait; p1.log = (p1.log || []).concat([{ k: p0.stage, at: nowIso(), by: 'لابراتوار', note: 'کار بعدی (' + pr2L(p1.pend.to) + ') آماده شد؛ بعد از ثبت نتیجه‌ی تست' }]).slice(-80); ch = true; }
      if (PR2_TEST.includes(p1.stage) && !pr2Path(pr2Type(p1)).includes(p1.stage)) { const was = p1.stage; p1.stage = 'tryin'; p1.log = (p1.log || []).concat([{ k: 'tryin', at: nowIso(), by: 'لابراتوار', note: 'مرحله‌ی «' + pr2L(was) + '» در مسیر «' + PR2_TL[pr2Type(p1)] + '» نیست؛ تست رزین' }]).slice(-80); ch = true; }
      if (ch) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p1), l.plan));
    }
  }
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
  return r;
}
/* the base state change (used only by labSetPros) */
async function labSetCore(db, req, role) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const st = LAB_ST.includes(req.st) ? req.st : '';
  const LABOK = { recv: 1, making: 1, ready: 1 }, CLINOK = { redo: 1, done: 1, cancel: 1, new: 1 };
  if (st && (role === 'lab' ? !LABOK[st] : !CLINOK[st])) return { ok: false, error: 'این تغییر وضعیت برای شما مجاز نیست.' };
  if (role === 'lab' && (l.st === 'done' || l.st === 'cancel')) return { ok: false, error: 'این سفارش بسته شده است.' };
  const changed = !!st && st !== l.st;
  const note = tcut(req.note, 500);
  if (!st && !note) return { ok: true };
  if (role === 'lab' && (st === 'recv' || st === 'making')) return { ok: false, error: 'برای شروع کار از «دریافت و شروع کار» استفاده کنید.' };
  if (role === 'lab' && st === 'ready' && l.st !== 'making') return { ok: false, error: 'این کار در حال ساخت نیست؛ برای کار برگشتی اول «دریافت و شروع کار» را بزنید.' }; /* sec8 L3 */
  if (role === 'lab' && st === 'ready') { const S = await l2Steps(db, l.id), me = await l2Me(db, req); if (!S.length) return { ok: false, error: 'اول «دریافت و شروع کار» را بزنید.' }; if (!me.recep && !me.sup) return { ok: false, error: 'ارسال با حساب پذیرش یا سرپرست لابراتوار است.' }; if (!S.every(l2Done) && !me.sup) return { ok: false, error: 'همه‌ی مراحل ساخت هنوز انجام نشده است.' }; }
  if (st === 'redo' && role !== 'lab' && changed) { await (await l2Ret(db, l, 'client_return', await l2Steps(db, l.id), null, note, req.by)).run(); }
  const now = nowIso(), log = parse(l.log, []);
  log.push({ st: st || '', at: now, by: tcut(req.by, 60) || (role === 'lab' ? 'لابراتوار' : ''), note, lab: role === 'lab' ? 1 : 0 });
  const ops = [db.prepare('UPDATE labs SET st=?, upd=?, log=?, due=? WHERE id=?').bind(st || l.st, now, JSON.stringify(log.slice(-80)), (role !== 'lab' && isDay(req.due)) ? req.due : l.due, l.id), lbump(db), bump(db)];
  const o = await getRow(db, l.plan);
  if (o && changed && (o.pros || role !== 'lab')) {
    const pr = parse(o.pros, null) || { log: [] }; pr.log = pr.log || [];
    if (pr.stage === 'done' || pr.stage === 'fail') { await db.batch(ops); return { ok: true }; }
    const lf = (parse(l.data, {}) || {}).for; const to = st === 'ready' ? (lf === 'abut' ? 'rabt' : PR2_FOR.includes(lf) ? lf : 'tryin') : st === 'redo' ? 'lab' : '';
    if (pr.stage === 'pause') { if (st === 'ready') { pr.prev = to; ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); } await db.batch(ops); return { ok: true }; }
    if (st === 'redo' && role !== 'lab' && PR2_TEST.includes(pr.stage)) { pr.redo = pr.redo || {}; const rn = (Number(pr.redo[pr.stage]) || 0) + 1; pr.redo[pr.stage] = rn; pr.after = pr.stage; const ld = parse(l.data, {}) || {}; ld.redo = rn; ld.redoFor = pr.stage; ld.for = ld.for === 'abut' ? 'abut' : pr.stage; if (note) ld.redoNote = note; ops.push(db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(ld), l.id)); }
    if (st === 'ready') delete pr.after; if (to) delete pr.wait;
    if (to && pr.stage !== to) { pr.stage = to; pr.at = now; pr.log.push({ k: to, at: now, by: role === 'lab' ? 'لابراتوار' : tcut(req.by, 60), note: st === 'ready' ? 'کار از لابراتوار آماده شد' : 'برگشت به لابراتوار برای اصلاح' }); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); }
    if (st === 'ready' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'labready', tehranDay(), 'کار لابراتوار آماده است|' + (PR2_AK[to] || 'tryin') + '|' + to));
  }
  await db.batch(ops);
  return { ok: true };
}
async function labList(db, ver, role) {
  /* m36: lab data migration before the lab reads its list */
  if (role === 'lab') await m36Mig(db);
  const r = await labListCore(db, ver, role);
  /* pk3: the lab reads the notes addressed to it on its order cards */
  try { if (role === 'lab' && r && r.ok && !r.same && Array.isArray(r.items) && r.items.length) await pk3Attach(db, r.items); } catch (e) { console.error('pk3 labList', e && e.message); }
  /* m23: paused prosthesis → flag on the open orders */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const S = await m23Paused(db); r.items.forEach(x => m23Mark(S, x)); } } catch (e) { console.error('m23 labList', e && e.message); }
  /* m36: the last start work-type per «ساخت برای» goes to the lab */
  if (r && r.ok && role === 'lab') { try { r.m36 = { stwt: parse(await kvGet(db, 'm36:stwt'), {}) || {} }; } catch (e) { } }
  return r;
}
/* the open orders (and those closed in the last 30 days); used only by labList */
async function labListCore(db, ver, role) {
  const v = (await kvGet(db, 'lver')) || '0';
  if (ver && String(ver) === v) return { ok: true, same: true, ver: v };
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { results } = await db.prepare(`SELECT l.*, p.data AS pdata, p.pros AS ppros, (SELECT COUNT(*) FROM lab_file f WHERE f.lab=l.id AND f.del=0 AND f.done=1) AS nf FROM labs l LEFT JOIN plans p ON p.id=l.plan WHERE l.st NOT IN ('done','cancel') OR l.upd>=? ORDER BY l.due`).bind(since).all();
  const items = results.map(r => { const h = parse(r.pdata, {}).h || {}; return { id: r.id, plan: r.plan, name: r.name, st: r.st, due: r.due, created: r.created, upd: r.upd, data: parse(r.data, {}), log: parse(r.log, []),
    no: r.no || null, nf: r.nf || 0, ptype: r.ppros ? pr2Type(parse(r.ppros, {})) : '', age: h.age || '', doc: h.doc || '', phone: (role === 'lab' || role === 'manager') ? '' : (h.phone || '') }; });
  if (role === 'lab') await l2ListSteps(db, items);
  return { ok: true, ver: v, items };
}
async function prosList(db) {
  const { results } = await db.prepare(`SELECT id, name, data, pros, surg FROM plans WHERE pros IS NOT NULL AND pros<>'' AND NOT (json_valid(pros) AND json_extract(pros,'$.stage')='done' AND json_extract(pros,'$.repair') IS NULL AND COALESCE(json_extract(pros,'$.at'),'')<?)`).bind(new Date(Date.now() - 14 * 864e5).toISOString()).all(); /* perf2 */
  const open = await db.prepare(`SELECT id, plan, st, due, upd FROM labs WHERE st NOT IN ('done','cancel')`).all();
  const lab = {}; open.results.forEach(l => { lab[l.plan] = l; });
  const items = results.map(r => { const pr = parse(r.pros, {}), h = parse(r.data, {}).h || {}, sg = parse(r.surg, {}) || {};
    return { id: r.id, name: r.name, phone: h.phone || '', doc: h.doc || '', stage: pr.stage || 'heal', at: pr.at || '', ready: pr.ready || '', lab: lab[r.id] || null, fin: sg.finishedAt || '', map: pr.map || null,
      type: pr2Type(pr), redo: pr.redo || null, after: pr.after || '', wait: pr.wait ? 1 : 0, fail: pr.fail ? 1 : 0, repair: pr.repair ? pr.repair.kind : '', pause: pr.pause ? { until: pr.pause.until || '', stop: pr.pause.stop || '' } : null }; })
    .filter(x => x.stage !== 'done' || x.repair || (x.at && x.at >= new Date(Date.now() - 14 * 864e5).toISOString()));
  const r = { ok: true, items };
  /* fix7c W7: a lost prosthesis-only patient (not delivered) leaves the prosthesis list */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const D = new Set((await db.prepare(`SELECT id FROM plans WHERE ${F7C_DEAD}`).all()).results.map(x => x.id)); if (D.size) r.items = r.items.filter(x => !D.has(x.id)); } } catch (e) { }
  /* m22, owner 2026-11-13: (3) the list shows the doctor the prosthesis was handed over to */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const { results } = await db.prepare("SELECT id, json_extract(pros,'$.pdoc.name') pd FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.pdoc.name') IS NOT NULL").all(); const M = {}; results.forEach(x => { M[x.id] = x.pd; }); r.items.forEach(x => { if (M[x.id]) { x.pdoc = M[x.id]; x.doc0 = x.doc; x.doc = M[x.id]; } }); } } catch (e) { console.error('m22 prosList', e && e.message); }
  return r;
}

/* ---- appointments ---- */
function cleanAppt(a) {
  a = a || {};
  return { plan: tcut(a.plan, 60), name: tcut(a.name, 200), phone: tcut(a.phone, 30), day: isDay(a.day) ? a.day : '', time: /^\d{2}:\d{2}$/.test(String(a.time || '')) ? a.time : '',
    dur: Math.max(10, Math.min(480, parseInt(a.dur, 10) || 60)), kind: APPT_KINDS.includes(a.kind) ? a.kind : 'other', doc: tcut(a.doc, 80), note: tcut(a.note, 500), by: tcut(a.by, 60), onl: ['1', '0'].includes(String(a.onl)) ? String(a.onl) : '' };
}
/* apptSave — folded (step2 batch 6): fix7c pre-read → fix7a checks → base → fix7c post */
async function apptSave(db, req) {
  /* fix7c A7: the recall task booked from (read before the booking) */
  const t0 = nowIso(), tid = req.task ? tcut(req.task, 60) : '', tk0 = tid ? await db.prepare('SELECT kind, plan FROM tasks WHERE id=?').bind(tid).first() : null;
  /* fix7a: nameless (name required, way to add it), A3 (two receptionists on one booking task), R5 (warning before a surgery booking that makes no sense) — own block: its names are local */
  { const a = (req && req.appt && typeof req.appt === 'object') ? req.appt : {};
  const plan = tcut(a.plan, 60), o = plan ? await getRow(db, plan) : null;
  if (!tcut(a.name, 200)) {
    if (o && !o.name) return { ok: false, error: 'NONAME|' + o.id + '|این بیمار نام ندارد. برای گرفتن نوبت، نام بیمار لازم است؛ نام را بنویسید تا در پرونده ثبت شود.' };
    if (o && o.name) a.name = o.name;
  }
  const kind = String(a.kind || ''), aid = tcut(req.aid, 60), task = tcut(req.task, 60);
  if (task && !aid) {
    const ex = await db.prepare(`SELECT id, day, time FROM appts WHERE task=? AND st='set'`).bind(task).first();
    if (ex && (ex.day !== String(a.day || '') || ex.time !== String(a.time || ''))) return { ok: false, error: 'همکارتان همین حالا برای این بیمار نوبت داده است: ' + ex.day + (ex.time ? ' ساعت ' + ex.time : '') + '. اگر باید جابه‌جا شود، از تقویم همان نوبت را ویرایش کنید.', aid: ex.id };
    if (!ex) { const tk = await db.prepare('SELECT kind, done, plan FROM tasks WHERE id=?').bind(task).first();
      if (tk && Number(tk.done) && tk.kind === 'book') { const fu = await db.prepare(`SELECT id, day, time FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft') ORDER BY day LIMIT 1`).bind(tk.plan, tehranDay()).first();
        if (fu) return { ok: false, error: 'برای این بیمار نوبت جراحی داده شده است: ' + fu.day + (fu.time ? ' ساعت ' + fu.time : '') + '. اگر باید جابه‌جا شود، از تقویم همان نوبت را ویرایش کنید.', aid: fu.id }; } }
  }
  if (o && FX7A_BK.includes(kind) && !req.force) {
    let why = fx7aNoBook(o); if (why === 'surgery' && o.queue === 'surgdone') why = '';
    if (why && why !== 'gone') return { ok: false, needForce: 1, error: 'FORCE|' + FX7A_WHY[why] + ' با وجود این نوبت جراحی ثبت شود؟' };
  } }
  const a = cleanAppt(req.appt);
  if (!a.name) return { ok: false, error: 'بیمار را انتخاب کنید.' };
  if (!a.day) return { ok: false, error: 'تاریخ نوبت را درست وارد کنید.' };
  if (!a.time) return { ok: false, error: 'ساعت نوبت را انتخاب کنید.' };
  let id = tcut(req.aid, 60); const ops = [];
  if (!id && req.task) { const ex = await db.prepare(`SELECT id FROM appts WHERE task=? AND st='set'`).bind(tcut(req.task, 60)).first(); if (ex) id = ex.id; }
  const old8 = id ? await db.prepare('SELECT id, day FROM appts WHERE id=?').bind(id).first() : null; /* sec8 P2 */
  if (old8)
    ops.push(db.prepare(`UPDATE appts SET day=?, time=?, dur=?, kind=?, doc=?, note=?, phone=?, onl=?, st=CASE WHEN st IN ('cancel','noshow') THEN 'set' ELSE st END, sms=CASE WHEN day=? AND time=? THEN sms ELSE '' END, ref=CASE WHEN day=? THEN ref ELSE NULL END, refBy=CASE WHEN day=? THEN refBy ELSE NULL END WHERE id=?`).bind(a.day, a.time, a.dur, a.kind, a.doc, a.note, a.phone, a.onl, a.day, a.time, a.day, a.day, id));
  else ops.push(db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,onl,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id || uuid(), a.plan, a.name, a.phone, a.day, a.time, a.dur, a.kind, a.doc, a.note, 'set', '', nowIso(), a.by, a.onl, req.task ? tcut(req.task, 60) : null));
  if (req.task) ops.push(db.prepare('UPDATE tasks SET done=1, doneAt=?, note=?, by=? WHERE id=? AND done=0').bind(nowIso(), 'نوبت داده شد: ' + a.day + ' ' + a.time, a.by, tcut(req.task, 60)));
  ops.push(bump(db));
  await db.batch(ops);
  if (old8 && old8.day !== a.day) await l3ClearAppt(db, id); /* sec8 P2 */
  if (req.task) { const tk = await db.prepare('SELECT * FROM tasks WHERE id=?').bind(tcut(req.task, 60)).first();
    if (tk && tk.kind === 'recall' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='recall' AND done=0`).bind(tk.plan).first()))
      await db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(uuid(), tk.plan, tk.name, tk.phone, 'recall', addMonths(12, isDay(a.day) ? a.day : undefined), nowIso(), 'چکاپ سالانه').run(); }
  if (a.plan) { if (['surg', 'tooth', 'soft'].includes(a.kind)) await db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind='book'`).bind(nowIso(), 'نوبت داده شد: ' + a.day + ' ' + a.time, a.plan).run();
    else await db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE plan=? AND done=0 AND kind='reno' AND info=?`).bind(nowIso(), 'نوبت داده شد: ' + a.day + ' ' + a.time, a.plan, a.kind).run(); }
  const day = await db.prepare(`SELECT COUNT(*) AS n FROM appts WHERE day=? AND kind='surg' AND st<>'cancel'`).bind(a.day).first();
  const r = { ok: true, surgCount: day ? day.n : 0 };
  /* fix7c: A7 the next checkup is planned when this one is done (not when it is booked); A8 a test / delivery visit booked from the calendar closes «ready» */
  { const ra = req.appt || {}, rplan = tcut(ra.plan, 60), ops = [];
  if (tk0 && tk0.kind === 'recall') ops.push(db.prepare(`DELETE FROM tasks WHERE plan=? AND kind='recall' AND done=0 AND created>=? AND id<>?`).bind(tk0.plan, t0, tid));
  if (rplan && ['tryin', 'rscr', 'rabt', 'deliv'].includes(ra.kind) && isDay(ra.day) && ra.day >= tehranDay()) ops.push(closeTasks(db, rplan, ['labready'], 'نوبت داده شد: ' + ra.day + ' ' + (ra.time || '')));
  if (ops.length) { ops.push(bump(db)); await db.batch(ops); } }
  return r;
}
/* apptSet0 — folded (step2 batch 6): fix7a pre-read → base → fix7a post → m38 post */
async function apptSet0(db, req) {
  /* fix7a: R5 / A4 / A5 / W3b / W3c — noshow, cancel or «set again» of an appointment never creates or reopens a booking task for a patient who does not need one (open tasks read before) */
  const preAid = String((req && req.aid) || '');
  const preAp = !req || req.sms || !preAid ? null : await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(preAid).first();
  const before = preAp && preAp.plan ? new Set((await db.prepare(`SELECT id FROM tasks WHERE plan=? AND done=0 AND kind IN ('book','reno')`).bind(preAp.plan).all()).results.map(x => x.id)) : null;
  const id = String(req.aid || '');
  if (req.sms) { const r = await db.prepare('UPDATE appts SET sms=? WHERE id=?').bind(nowIso(), id).run(); if (!r.meta.changes) return { ok: false, error: 'این نوبت پیدا نشد.' }; await bump(db).run(); return { ok: true }; }
  const st = ['set', 'done', 'cancel', 'noshow'].includes(req.st) ? req.st : '';
  if (!st) return { ok: false, error: 'وضعیت نامعتبر است.' };
  if (st === 'done') { const a0 = await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(id).first(); if (a0 && a0.plan && ['surg', 'tooth', 'soft'].includes(a0.kind)) { const pq = await db.prepare('SELECT queue FROM plans WHERE id=?').bind(a0.plan).first(); if (pq && !['surgery', 'surgpart', 'surgdone'].includes(pq.queue || '')) return { ok: false, error: 'برای نوبت جراحی از «ارجاع به جراح» استفاده کنید' }; } }
  const doc = tcut(req.doc, 80);
  const r = await (doc ? db.prepare('UPDATE appts SET st=?, doc=? WHERE id=?').bind(st, doc, id) : db.prepare('UPDATE appts SET st=? WHERE id=?').bind(st, id)).run();
  if (!r.meta.changes) return { ok: false, error: 'این نوبت پیدا نشد.' };
  const a = await db.prepare('SELECT plan, name, phone, kind, task, doc FROM appts WHERE id=?').bind(id).first();
  if (a && a.task) await db.prepare('UPDATE tasks SET done=?, doneAt=? WHERE id=?').bind(st === 'done' ? 1 : 0, st === 'done' ? nowIso() : '', a.task).run();
  if (a && a.plan && st === 'set' && !a.task) await db.prepare(`UPDATE tasks SET done=1, doneAt=?, note='نیامد برگردانده شد' WHERE plan=? AND done=0 AND created>=? AND ((kind='reno' AND info=?) OR (kind='book' AND info IN ('noshow','cancel')))`).bind(nowIso(), a.plan, new Date(Date.now() - 864e5).toISOString(), a.kind).run();
  const BK = ['surg', 'tooth', 'soft'];
  if (a && a.plan && st === 'cancel' && !a.task && BK.includes(a.kind) && !(await db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft') AND id<>?`).bind(a.plan, tehranDay(), id).first())) {
    const pq = await db.prepare('SELECT queue FROM plans WHERE id=?').bind(a.plan).first();
    if (pq && !['lost', 'undecided'].includes(pq.queue || '') && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(a.plan).first())) await taskIns(db, { id: a.plan, name: a.name, data: '{}' }, 'book', tehranDay(), pq.queue === 'surgpart' ? 'cont' : 'cancel', a.phone).run();
  }
  if (a && a.plan && st === 'noshow' && !a.task) {
    const po = { id: a.plan, name: a.name, data: '{}' };
    if (BK.includes(a.kind)) { if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(a.plan).first())) await taskIns(db, po, 'book', tehranDay(), 'noshow', a.phone).run(); }
    else if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='reno' AND done=0 AND info=?`).bind(a.plan, a.kind).first())) await taskIns(db, po, 'reno', tehranDay(), a.kind, a.phone).run();
  }
  if (a && a.plan && st === 'done') await pr2ApptDone(db, a, id, doc);
  await bump(db).run();
  const out = { ok: true };
  /* fix7a (post) */
  if (preAp && preAp.plan) {
    try { const o = await getRow(db, preAp.plan); let why = fx7aNoBook(o); if (why === 'ponly') why = ''; /* prosthesis-only: reno for its prosthesis visits stays */
      if (why) { const kinds = why === 'lost' ? ['book', 'reno'] : ['book'];
        const nw = (await db.prepare(`SELECT id, kind FROM tasks WHERE plan=? AND done=0 AND kind IN (${kinds.map(() => '?').join(',')})`).bind(preAp.plan, ...kinds).all()).results.filter(x => !before.has(x.id) || ['lost', 'undecided'].includes(why) && x.kind === 'book');
        if (nw.length) await db.batch([...nw.map(x => db.prepare(`UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=? AND done=0`).bind(nowIso(), 'نوبت‌دهی لازم نیست: ' + (FX7A_WHY[why] || ''), x.id)), bump(db)]); }
    } catch (e) { console.error('fx7a apptSet', e && e.message); }
  }
  /* m38 (owner, 2026-11-17): a surgery appointment marked «نیامد» / «لغو» while its patient still waits in the surgery cartable (referred, no
     session recorded) takes the patient back to booking, exactly like «امروز جراحی نشد». Only for the appointment(s) that this referral itself closed. */
  try { if (req && !req.sms && (req.st === 'noshow' || req.st === 'cancel')) {
    const aid = String(req.aid || ''), ap = aid ? await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(aid).first() : null;
    if (ap && ap.plan && ['surg', 'tooth', 'soft'].includes(ap.kind)) { const o = await getRow(db, ap.plan);
      if (o && o.queue === 'surgery') { const back = (parse(o.surg, null) || {}).fx7back;
        if (back && Array.isArray(back.ap) && back.ap.map(String).includes(aid)) {
          const sc = await fx5SurgCancel(db, { id: o.id, reason: req.st === 'noshow' ? 'بیمار نیامد (نوبت جراحی «نیامد» ثبت شد)' : 'نوبت جراحی لغو شد', by: req.by, _user: req._user }, 'staff');
          if (sc && sc.ok) out.m38back = sc.back; else console.error('m38 apptSet back', sc && sc.error); } } } } }
  catch (e) { console.error('m38 apptSet', e && e.message); }
  return out;
}
async function apptList(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-7), to = isDay(req.to) ? req.to : addDays(60);
  const { results } = await db.prepare('SELECT * FROM appts WHERE day>=? AND day<=? ORDER BY day, time').bind(from, to).all();
  return { ok: true, items: results };
}

/* ---- consultant: patient did not decide yet ---- */
async function undecided(db, req) { /* folded (step2 batch 6): base → fix7a post */
  const r0 = await save(db, req.record);
  let out;
  if (!r0.ok) out = r0;
  else {
    const o = await getRow(db, r0.id);
    const reason = tcut(req.reason, 40), note = tcut(req.note, 500), now = nowIso();
    const lost = Object.assign(parse(o.lost, {}) || {}, { r: reason, note, at: now, by: tcut(req.by, 60) });
    const ops = [db.prepare(`UPDATE plans SET queue='undecided', lost=? WHERE id=?`).bind(JSON.stringify(lost), o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'جایگزین شد'),
      taskIns(db, o, 'fol1', addDays(7), reason), taskIns(db, o, 'fol4', addDays(28), reason), bump(db)];
    await db.batch(ops);
    out = { ok: true, id: o.id };
  }
  /* fix7a W10: undecided (consultant) — no surgery booking stays open */
  if (out && out.ok !== false && out.id) { try { await fx7aUndTidy(db, out.id); } catch (e) { console.error('fx7a undecided', e && e.message); } }
  return out;
}
async function bookLost(db, req) { /* folded (step2 batch 6): base → fix7a post */
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (!['', 'done'].includes(o.queue || '')) return { ok: false, error: 'این بیمار در کارتابل است؛ از آنجا تعیین تکلیف کنید.' };
  const lost = parse(o.lost, {}) || {}; lost.closed = nowIso(); lost.cr = 'نوبت جراحی نگرفت'; lost.by = tcut(req.by, 60);
  lost.ca = (await db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay()).all()).results.map(x => x.id);
  await db.batch([db.prepare(`UPDATE plans SET queue='lost', lost=? WHERE id=? AND (queue IS NULL OR queue IN ('','done'))`).bind(JSON.stringify(lost), o.id), closeTasks(db, o.id, ['book'], 'انصراف؛ نوبت نگرفت'), db.prepare(`UPDATE appts SET st='cancel' WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay()), bump(db)]);
  const out = { ok: true };
  /* fix7a: A4/A11 past surgery appointments too; A7b prosthesis-only patient: impression task and prosthesis row closed (bookUndo brings them back) — row read again */
  try { const o = await getRow(db, req.id); if (!o || o.queue !== 'lost') return out;
    const lost = parse(o.lost, {}) || {}; const past = await fx7aCancelSurg(db, o.id, tehranDay());
    if (past.length) lost.ca = (Array.isArray(lost.ca) ? lost.ca : []).concat(past).slice(0, 20);
    const tk = (await db.prepare(`SELECT id FROM tasks WHERE plan=? AND done=0 AND kind IN ('impr','reno','labready','uncover')`).bind(o.id).all()).results.map(x => x.id);
    const ops = tk.map(x => db.prepare(`UPDATE tasks SET done=1, doneAt=?, note='انصراف؛ نوبت نگرفت' WHERE id=?`).bind(nowIso(), x));
    if (tk.length) lost.f7t = tk.slice(0, 40);
    const pr = parse(o.pros, null);
    if (pr && fx7aPOnly(o) && !['done', 'pause'].includes(pr.stage)) { lost.f7p = o.pros; const now = nowIso(); pr.prev = pr.stage; pr.pause = { at: now, by: tcut(req.by, 60), stop: now, stopBy: tcut(req.by, 60), note: 'انصراف بیمار «فقط پروتز»' }; pr.stage = 'pause'; pr.at = now; (pr.log = pr.log || []).push({ k: 'pause', at: now, by: tcut(req.by, 60) || 'منشی', note: 'بیمار «فقط پروتز» انصراف داد؛ درمان پروتز ادامه نمی‌یابد' }); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); }
    ops.push(db.prepare('UPDATE plans SET lost=? WHERE id=?').bind(JSON.stringify(lost), o.id), bump(db));
    await db.batch(ops);
  } catch (e) { console.error('fx7a bookLost', e && e.message); }
  return out;
}
async function bookUndo(db, req) { /* folded (step2 batch 6): fix7a pre-read → base → fix7a post */
  const o0 = await getRow(db, req.id), l0 = o0 ? (parse(o0.lost, {}) || {}) : {}; /* fix7a: the row before the undo (its f7t / f7p) */
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const lost = parse(o.lost, {}) || {};
  if (o.queue !== 'lost' || lost.cr !== 'نوبت جراحی نگرفت' || !lost.closed || Date.now() - Date.parse(lost.closed) > 864e5) return { ok: false, error: 'این انصراف دیگر قابل برگرداندن نیست.' };
  const ca = Array.isArray(lost.ca) ? lost.ca.slice(0, 20) : []; delete lost.closed; delete lost.cr; delete lost.ca;
  await db.batch([...ca.map(x => db.prepare(`UPDATE appts SET st='set' WHERE id=? AND st='cancel'`).bind(String(x))), db.prepare(`UPDATE plans SET queue='done', lost=? WHERE id=? AND queue='lost'`).bind(Object.keys(lost).length ? JSON.stringify(lost) : null, o.id), db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE plan=? AND kind='book' AND note='انصراف؛ نوبت نگرفت'`).bind(o.id), bump(db)]);
  const out = { ok: true };
  /* fix7a: the tasks and the prosthesis row bookLost closed come back */
  if (o0) { try { const ops = [];
      (Array.isArray(l0.f7t) ? l0.f7t : []).slice(0, 40).forEach(x => ops.push(db.prepare(`UPDATE tasks SET done=0, doneAt='', note='' WHERE id=? AND plan=? AND note='انصراف؛ نوبت نگرفت'`).bind(String(x), o0.id)));
      if (l0.f7p) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(String(l0.f7p), o0.id));
      const o1 = await getRow(db, o0.id), l1 = o1 ? (parse(o1.lost, {}) || {}) : {}; delete l1.f7t; delete l1.f7p;
      ops.push(db.prepare('UPDATE plans SET lost=? WHERE id=?').bind(Object.keys(l1).length ? JSON.stringify(l1) : null, o0.id), bump(db)); await db.batch(ops);
    } catch (e) { console.error('fx7a bookUndo', e && e.message); } }
  return out;
}
async function undecidedSet0(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'undecided') return { ok: false, error: 'این بیمار دیگر در فهرست «تصمیم نگرفت» نیست؛ صفحه را تازه کنید.' };
  const lost = parse(o.lost, {}) || {};
  if (req.to === 'back') {
    const tdx = tehranDay(), hasB = await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(o.id).first();
    await db.batch([db.prepare(`UPDATE plans SET queue='done', doneAt=?, doneDay=? WHERE id=?`).bind(nowIso(), tdx, o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'بیمار تلفنی پذیرفت'), ...(hasB ? [] : [taskIns(db, o, 'book', tdx, 'نوبت جراحی (بیمار تلفنی پذیرفت)')]), bump(db)]);
    return { ok: true };
  }
  if (req.to === 'lost') {
    lost.closed = nowIso(); lost.cr = tcut(req.reason, 40) || lost.r || ''; lost.cnote = tcut(req.note, 500);
    await db.batch([db.prepare(`UPDATE plans SET queue='lost', lost=? WHERE id=?`).bind(JSON.stringify(lost), o.id), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'انصراف قطعی'), bump(db)]);
    return { ok: true };
  }
  return { ok: false, error: 'عملیات نامعتبر' };
}

/* ---- patient link ---- */
function rndTok() { const a = new Uint8Array(18); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function patLink(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (req.off) { await db.prepare(`UPDATE plans SET tok=NULL, snap='' WHERE id=?`).bind(o.id).run(); return { ok: true }; }
  const snap = JSON.stringify(req.snap || {}); if (snap.length > 60000) return { ok: false, error: 'اطلاعات لینک بیمار بیش از حد بزرگ است.' };
  const tok = (req.renew || !o.tok) ? rndTok() : o.tok;
  await db.prepare('UPDATE plans SET tok=?, snap=? WHERE id=?').bind(tok, snap, o.id).run();
  return { ok: true, tok };
}
async function patientView(db, req) {
  const tok = String(req.tok || '');
  if (!/^[0-9a-f]{36}$/.test(tok)) { await new Promise(r => setTimeout(r, 500)); return { ok: false, error: 'لینک نامعتبر است.' }; }
  const o = await db.prepare('SELECT * FROM plans WHERE tok=?').bind(tok).first();
  if (!o) { await new Promise(r => setTimeout(r, 500)); return { ok: false, error: 'این لینک دیگر فعال نیست؛ با کلینیک تماس بگیرید.' }; }
  const s = await settings(db), td = tehranDay();
  const [ap, py, tk] = await db.batch([
    db.prepare(`SELECT day, time, kind FROM appts WHERE plan=? AND st='set' AND day>=? AND time<>'' ORDER BY day, time`).bind(o.id, td),
    db.prepare(`SELECT kind, part, amount, due, st, at FROM pays WHERE plan=? AND st<>'del' ORDER BY COALESCE(NULLIF(due,''), at)`).bind(o.id),
    db.prepare(`SELECT kind, due FROM tasks WHERE plan=? AND done=0 AND kind IN ('recall') ORDER BY due`).bind(o.id)]);
  const pr = parse(o.pros, null), sg = parse(o.surg, null) || {}, rxr = await db.prepare('SELECT at, items FROM rxlog WHERE plan=? ORDER BY at DESC LIMIT 1').bind(o.id).first();
  const r = { ok: true, rx: rxr ? { at: rxr.at, items: parse(rxr.items, []) } : null, clinic: s.clinic || '', phone: s.phone || '', doctor: s.doctor || '', name: o.name || '', snap: parse(o.snap, {}), status: o.status, jalali: o.jalali || '',
    appts: ap.results, pays: py.results.map(p => ({ kind: p.kind, part: p.part, amount: p.amount, due: p.due, st: p.st, at: (p.at || '').slice(0, 10) })),
    pros: pr ? pr.stage : '', prosType: pr ? pr2Type(pr) : '', surgDone: !!sg.finished, recall: tk.results.length ? tk.results[0].due : '',
    total: (await fx4Bal(db, o)).total, refunded: Number(((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st='paid'`).bind(o.id).first()) || {}).s) || 0 };
  /* fix7c B1: the patient page shows what the lab is making instead of going back a step (the earlier returns are ok:false, where this step did nothing) */
  try { if (r && r.ok && r.pros === 'lab') { const o = await db.prepare('SELECT pros FROM plans WHERE tok=?').bind(String(req.tok || '')).first(); const pr = o ? parse(o.pros, null) : null; if (pr && pr.after) r.prosAfter = pr.after; } } catch (e) { }
  return r;
}

/* ---- manager dashboard ---- */
/* pf1: compact dashboard data — payments summed per day, only late waiting cheques (plus one total), only open lab orders, plan rows as arrays with a string table; the client rebuilds the old shape */
async function stats(db) {
  const td = tehranDay();
  const [pl, ok, cq, lb] = await db.batch([
    db.prepare('SELECT id, status, createdAt, doneAt, total, queue, surgN, settle, data, surg, pros, lost FROM plans'),
    db.prepare("SELECT (kind='chq') c, CASE WHEN kind='chq' THEN due ELSE substr(at,1,10) END d, SUM(amount) s FROM pays WHERE st='ok' GROUP BY 1, 2"),
    db.prepare("SELECT due, amount, plan FROM pays WHERE kind='chq' AND st='wait' ORDER BY rowid"),
    db.prepare("SELECT st, due, name, plan FROM labs WHERE st IS NULL OR st NOT IN ('done','cancel') ORDER BY rowid")]);
  const S = [], SI = new Map(), si = v => { if (v === undefined) return -1; const k = v === null ? '\u0000null' : String(v); let i = SI.get(k); if (i === undefined) { i = S.length; S.push(v); SI.set(k, i); } return i; };
  const plans = pl.results.map(o => {
    const d = parse(o.data, {}), h = d.h || {}, sg = parse(o.surg, null) || {}, pr = parse(o.pros, null) || {}, lost = parse(o.lost, null);
    const imp = (sg.sessions || []).reduce((a, s) => a + Object.keys(s.imp || {}).length, 0);
    return [si(o.status), si(o.createdAt || ''), si(o.doneAt || ''), Number(o.total) || 0, si(d.brand || ''), si(h.doc || ''), si(h.ref || ''), si(h.city || ''), Number(o.surgN) || 0, si(pr.stage || ''), si(((sg.sessions || [])[0] || {}).savedAt || ''), imp, Number(sg.diff) || 0, si(lost ? (lost.cr || lost.r || '') : ''), si(lost ? lost.at : '')];
  });
  let wait = 0; const late = []; for (const p of cq.results) { if (p.due < td) late.push([p.due, p.amount, p.plan]); else wait += Number(p.amount) || 0; }
  return { ok: true, v: 2, at: nowIso(), today: td, S, plans, okd: ok.results.map(r => [r.c ? 1 : 0, r.d, r.s]), late, wait, labs: lb.results.map(l => [l.st, l.due, l.name, l.plan]) };
}

/* ---------- surgery day ---------- */
async function toSurgery(db, id) {
  /* fix7b R1 / A1 / A4: remember where the patient came from when sent to the surgeon */
  const o = await getRow(db, id), pq = o ? (o.queue || '') : null, sg0 = o ? (parse(o.surg, null) || {}) : {};
  const ap = o ? (await db.prepare("SELECT id FROM appts WHERE plan=? AND day=? AND st='set' AND kind IN ('surg','tooth','soft')").bind(o.id, tehranDay()).all()).results.map(x => x.id) : [];
  const r = await toSurgeryCore.apply(this, arguments);
  if (r && r.ok && o && pq !== 'surgery') {
    const back = { q: pq, fin: !!sg0.finished, at: nowIso(), ap: ap.slice(0, 20) };
    await db.prepare("UPDATE plans SET surg=json_set(CASE WHEN json_valid(surg) THEN surg ELSE '{}' END,'$.fx7back',json(?)) WHERE id=? AND queue='surgery'").bind(JSON.stringify(back), o.id).run();
  }
  return r;
}
/* toSurgery without the fix7b «came from» note: fix7a A7a check + the base */
async function toSurgeryCore(db, id) {
  /* fix7a A7a: a prosthesis-only patient is never referred to surgery */
  const o7 = await getRow(db, id);
  if (o7 && fx7aPOnly(o7) && o7.queue !== 'surgery') return { ok: false, error: 'این بیمار «فقط پروتز» است (ایمپلنت جای دیگر کاشته شده)؛ ارجاع به جراحی ندارد. برای کار پروتز از «ارجاع به پزشک…» قالب‌گیری یا مرحله‌ی پروتز را بزنید.' };
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue === 'lost') return { ok: false, error: 'بیمار انصراف داده است' };
  if (o.status !== 'confirmed' && o.status !== 'modified') return { ok: false, error: 'فقط طرح درمانِ تأییدشده به جراحی فرستاده می‌شود.' };
  if (o.queue === 'surgery') return { ok: true };
  if (!o.sign) return { ok: false, error: 'رضایت‌نامه‌ی این بیمار امضا نشده؛ اول مشاور امضا بگیرد.' };
  if (!['', 'done', 'surgdone', 'surgpart'].includes(o.queue || '')) return { ok: false, error: 'این بیمار هنوز در کارتابل پزشک طرح درمان یا مشاور است.' };
  const sg = parse(o.surg, null) || { sessions: [] };
  sg.finished = false;
  await db.batch([db.prepare(`UPDATE plans SET queue='surgery', surgAt=?, surg=? WHERE id=? AND COALESCE(queue,'')=?`).bind(nowIso(), JSON.stringify(sg), o.id, o.queue || ''), db.prepare(`UPDATE tasks SET done=1, doneAt=? WHERE plan=? AND kind='book' AND done=0`).bind(nowIso(), o.id),
    db.prepare(`UPDATE appts SET st='done' WHERE plan=? AND day=? AND st='set' AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay()), bump(db)]);
  return { ok: true };
}
/* 13. discharge after surgery (reception): prescription printed, care explained, difference settled */
async function discharge(db, req) {
  /* m35: drug tracking code at discharge (surg.dis.rxc); rxcOnly corrects it later */
  if (req && req.rxcOnly) return m35RxcSet(db, req, 'staff');
  const r = await dischargeCore.apply(this, arguments);
  try { const c = m35Rxc(req && req.rxc); if (r && r.ok && c) await db.batch([db.prepare(`UPDATE plans SET surg=json_set(surg,'$.dis.rxc',?) WHERE id=? AND json_valid(surg) AND json_extract(surg,'$.dis') IS NOT NULL`).bind(c, req.id), bump(db)]); } catch (e) { console.error('m35 rxc', e && e.message); }
  return r;
}
/* discharge without the m35 tracking code: fix7b A8 + fix6b B6 checks + the base */
async function dischargeCore(db, req) {
  /* fix7b A8: the prescription must be printed after the last surgery session (not earlier the same day) */
  const o7 = await getRow(db, req.id); if (o7) { const e = await fx7bRxErr(db, o7); if (e) return { ok: false, error: e }; }
  /* fix6b B6: discharge says why it is refused */
  const o6 = await getRow(db, req.id); if (o6) { const sg = parse(o6.surg, null);
    if (o6.queue === 'surgery') return { ok: false, error: 'این بیمار هنوز در کارتابل جراحی است؛ ترخیص بعد از ثبت جلسه‌ی جراحی ممکن است.' };
    if (!sg || !(sg.sessions || []).length) return { ok: false, error: 'برای این بیمار جلسه‌ی جراحی ثبت نشده است؛ ترخیص بعد از ثبت جراحی ممکن است.' };
    if (!(o6.queue === 'surgdone' || o6.queue === 'surgpart')) return { ok: false, error: 'این بیمار در مرحله‌ی ترخیص نیست (جراحی او بسته شده یا طرح دوباره باز شده است).' };
    if (!sg.lastDay) return { ok: false, error: 'تاریخ آخرین جلسه‌ی جراحی این بیمار ثبت نشده است.' }; }
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const sg = parse(o.surg, null);
  if (!sg || !(o.queue === 'surgdone' || o.queue === 'surgpart') || !sg.lastDay) return { ok: false, error: 'این بیمار در مرحله‌ی ترخیص نیست.' }; /* m45b */
  if (sg.dis) return { ok: true };
  if (!((parse(o.data, {}) || {}).h || {}).file) return { ok: false, error: 'اول شماره پرونده‌ی بیمار را ثبت کنید.' }; /* fx1 */
  if (o.settle === 'pending') return { ok: false, error: 'اول تسویه‌ی اختلاف هزینه را تعیین تکلیف کنید.' };
  const rx = await db.prepare('SELECT at FROM rxlog WHERE plan=? ORDER BY at DESC LIMIT 1').bind(o.id).first();
  /* dm3: the prescription is optional */
  const dis = { at: nowIso(), by: tcut(req.by, 60), care: !!req.care, note: tcut(req.note, 500) };
  await db.batch([db.prepare(`UPDATE plans SET surg=json_set(surg,'$.dis',json(?)) WHERE id=? AND json_valid(surg)`).bind(JSON.stringify(dis), o.id), bump(db)]);
  return { ok: true };
}
async function surgSave0(db, req) {
  const HOL = await ex1Hol(db); /* ex1 */
  const o = await getRow(db, req.id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'surgery') return { ok: false, error: o.queue === 'surgdone' ? 'جراحی این بیمار پایان یافته؛ برای جلسه‌ی تازه پرسنل باید دوباره او را به جراحی بفرستند.' : 'این بیمار در کارتابل جراحی نیست.' };
  const ses = req.session || {};
  if (JSON.stringify(ses).length > 200000) return { ok: false, error: 'اطلاعات جلسه بیش از حد بزرگ است.' };
  const sg = parse(o.surg, null) || { sessions: [] };
  sg.sessions = sg.sessions || [];
  if (sg.sessions.length >= 40) return { ok: false, error: 'تعداد جلسه‌های این بیمار بیش از حد است.' };
  sg.sessions.push(Object.assign({}, ses, { n: sg.sessions.length + 1, savedAt: nowIso() }));
  const amt = v => { const n = Math.round(Number(toEnD(v))); return Number.isFinite(n) && n >= 0 && n <= 1e13 ? n : NaN; };
  sg.actual = amt(req.actual); sg.planned = Number(o.total) > 0 ? Number(o.total) : amt(req.planned); sg.brand = tcut(req.brand, 4);
  if (!Number.isFinite(sg.actual) || !Number.isFinite(sg.planned)) return { ok: false, error: 'مبلغ‌های جلسه نامعتبر است.' };
  sg.lastDay = tehranDay(); delete sg.dis;
  let settle = o.settle || '', queue = 'surgpart';
  if (req.finish) { sg.finished = true; sg.finishedAt = nowIso(); sg.diff = sg.actual - sg.planned; queue = 'surgdone'; const nd = sg.diff - (Number(sg.settledDiff) || 0); settle = nd ? 'pending' : (o.settle === 'done' ? 'done' : ''); }
  if (JSON.stringify(sg).length > 1500000) return { ok: false, error: 'اطلاعات جراحی این بیمار بیش از حد بزرگ است.' };
  const ops = [db.prepare('UPDATE plans SET surg=?, surgN=?, queue=?, settle=?, updatedAt=?, surgAt=? WHERE id=?').bind(JSON.stringify(sg), sg.sessions.length, queue, settle, nowIso(), o.surgAt || nowIso(), o.id), bump(db)];
  // stock: every implant placed takes one fixture (and its cover / healing) out of the store
  let used = 0;
  for (const k of Object.keys(ses.imp || {}).slice(0, 40)) {
    const m = ses.imp[k] || {}, by = tcut(ses.by, 60), nt = 'دندان ' + tcut(k, 4);
    if (m.b && m.d && m.l) { const it = await invFind(db, { kind: 'fix', b: m.b, sys: m.sys, d: m.d, l: m.l }); if (m.src === 'loan') ops.push(...invMoveOps(db, it.id, 0, 'loan', by, nt + ' — فیکسچر امانی/شخصی، از انبار کم نشد', o.id, o.name)); else { ops.push(...invMoveOps(db, it.id, -1, 'use', by, nt, o.id, o.name)); if (m.rs === 'fail' && Number(m.rep)) { const s2 = m44It(m), it2 = s2 ? await invFind(db, s2) : it; ops.push(...invMoveOps(db, it2.id, -1, 'use', by, nt + ' — فیکسچر دوم (فیل اولیه، کاشت دوباره همان جلسه)', o.id, o.name)); } /* m44a */ } used++; } /* ex1 */
    /* lb1: healing / cover screws are not taken out of stock automatically any more (only fixtures are) */
  }
  if (used) ops.push(invBump(db));
  // follow-ups for reception: post-op calls/visits and the uncovering appointment
  const pd = parse(o.data, {}), ph = tcut((pd.h || {}).phone, 30), day = n => tehranDay(Date.now() + n * 864e5), now = nowIso();
  const AUTO_APPT = { suture: ['suture', 'کشیدن بخیه'], uncover: ['uncover', 'آنکاوری ایمپلنت‌ها'], impr: ['impr', 'قالب‌گیری'] };
  const openT = await db.prepare(`SELECT id, kind, due, info FROM tasks WHERE plan=? AND done=0 AND kind IN ('suture','uncover','impr')`).bind(o.id).all();
  const openOf = k => openT.results.find(t => t.kind === k);
  const addTask = (kind, due, info) => { if (kind !== 'numb') due = ex1Shift(due, HOL); const tid = uuid(); ops.push(db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',\'\',\'\',?,?)').bind(tid, o.id, o.name, ph, kind, due, now, tcut(info, 300)));
    const A = Object.prototype.hasOwnProperty.call(AUTO_APPT, kind) ? AUTO_APPT[kind] : null; if (A) ops.push(db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), o.id, o.name, ph, due, '', kind === 'numb' || kind === 'week' ? 10 : 30, A[0], tcut((pd.h || {}).doc, 80), A[1] + (kind === 'uncover' && info ? ' — دندان ' + info : ''), 'set', '', now, 'خودکار', tid)); };
  { const pr0 = o.pros ? parse(o.pros, null) : null;
    if (pr0 && pr0.stage === 'fail' && Object.keys(ses.imp || {}).length) { const t0 = pr2Type(pr0), s0 = pr2Path(t0)[0], at0 = nowIso();
      pr0.fails = (pr0.fails || []).concat([Object.assign({}, pr0.fail || {}, { end: at0, res: 'reimp' })]).slice(-10); delete pr0.fail; delete pr0.prev; delete pr0.after; delete pr0.wait; pr0.redo = {};
      pr0.stage = s0; pr0.at = at0; pr0.ready = t0 === 'aox' && !Number(ses.unc) ? addMonths(4) : cov_ready(ses, req.brand); pr0.log = (pr0.log || []).concat([{ k: s0, at: at0, by: tcut(ses.by, 60), note: 'کاشت دوباره؛ مراحل پروتز از اول شروع شد' }]).slice(-80);
      ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr0), o.id), closeTasks(db, o.id, ['pfail'], 'کاشت دوباره انجام شد')); } }
  if (req.finish && !o.pros && (sg.sessions || []).some(x => Object.keys(x.imp || {}).length)) {
    const ready = cov_ready(ses, req.brand);
    ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr2Init(o, ses, ready, ses.by, 'پایان جراحی؛ دوره‌ی جوش خوردن ایمپلنت')), o.id));
  }
  if (!req.finish && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(o.id).first())) addTask('book', day(0), 'cont');
  const FU = { numb: 1, week: 7, suture: 14 };
  [...new Set([...(Array.isArray(ses.fu) ? ses.fu : [])])].forEach(k => { if (typeof k === 'string' && Object.prototype.hasOwnProperty.call(FU, k)) { const ex = k === 'suture' ? openOf('suture') : null; if (ex && Math.abs((Date.parse(ex.due + 'T12:00:00Z') - Date.parse(day(FU[k]) + 'T12:00:00Z')) / 864e5) <= 7) return; addTask(k, day(FU[k]), ''); } });
  const impK = Object.keys(ses.imp || {}).filter(k => !((ses.imp[k] || {}).rs === 'fail' && !Number((ses.imp[k] || {}).rep))) /* ex1: removed, not re-placed */, cov = impK.filter(k => (ses.imp[k] || {}).ht === 'cover'), heal = impK.filter(k => (ses.imp[k] || {}).ht !== 'cover');
  const koOf = ks => ks.some(k => ses.imp[k].g === 'ko' || (!ses.imp[k].g && req.brand === 'ko'));
  const mo = ses.unc !== undefined ? (Number(ses.unc) >= 2 && Number(ses.unc) <= 7 ? Math.round(Number(ses.unc)) : 0) : 0;
  const merge = (kind, due, teeth) => { const ex = openOf(kind); if (ex) { const set = new Set(String(ex.info || '').split(',').filter(Boolean)); teeth.forEach(t => set.add(t)); const d2 = ex.due && ex.due > due ? ex.due : due; ops.push(db.prepare('UPDATE tasks SET due=?, info=? WHERE id=?').bind(d2, [...set].join(','), ex.id), db.prepare(`UPDATE appts SET day=? WHERE task=? AND st='set'`).bind(d2, ex.id)); } else addTask(kind, due, teeth.join(',')); };
  const aoxM = pr2TypeOf(o, ses) === 'aox' ? 4 : 0;
  if (cov.length && !(ses.unc !== undefined && ses.unc !== null && ses.unc !== '' && Number(ses.unc) === 0)) merge('uncover', /* fix6b B1 */ addMonths(mo || aoxM || (koOf(cov) ? 4 : 3)), cov);
  if (heal.length && !cov.length) merge('impr', addMonths(mo || aoxM || (koOf(heal) ? 4 : 3)), heal);
  await db.batch(ops);
  return { ok: true, n: sg.sessions.length, finished: !!req.finish, settle };
}
function cov_ready(ses, brand) {
  { const m = Number(ses && ses.unc); if (m >= 2 && m <= 7) return addMonths(Math.round(m)); } /* fix7b A7: the approximate uncovering date follows the surgeon's 3 / 4 months */
  const ko = Object.keys(ses.imp || {}).some(k => (ses.imp[k] || {}).g === 'ko' || (!(ses.imp[k] || {}).g && brand === 'ko')); return addMonths(ko ? 4 : 3); }
/* ---- inventory ---- */
const toEnD = v => String(v == null ? '' : v).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const nrm = v => toEnD(v).trim().replace(/\s+/g, ' ').toLowerCase();
const nnum = v => { const t = toEnD(v).trim().replace(/[\/٫,]/g, '.'); const f = parseFloat(t); return isFinite(f) && /^[\d.]+$/.test(t) ? String(f) : nrm(t).replace(/[×*]/g, 'x').replace(/\s/g, ''); };
const KINDS = ['fix', 'heal', 'cover', 'other'];
function invSpec(x) {
  x = x || {}; const kind = KINDS.includes(x.kind) ? x.kind : 'other';
  const o = { kind, b: tcut(x.b, 60), sys: tcut(x.sys, 60), d: tcut(toEnD(x.d), 20), l: tcut(toEnD(x.l), 20), name: tcut(x.name, 100), unit: tcut(x.unit, 20), min: Math.max(0, Math.min(9999, parseInt(x.min, 10) || 0)) };
  if (kind === 'other') { o.b = o.sys = o.d = o.l = ''; } else o.name = '';
  if (kind !== 'fix') o.l = '';
  o.k = kind === 'other' ? 'other|' + nrm(o.name) : [kind, nrm(o.b), nrm(o.sys), nnum(o.d), kind === 'fix' ? nnum(o.l) : ''].join('|');
  return o;
}
function invValid(o) { if (o.kind === 'other') return o.name ? '' : 'نام قلم را بنویسید.'; if (!o.b) return 'برند را بنویسید.'; if (o.kind === 'fix' && (!o.d || !o.l)) return 'قطر و طول فیکسچر را بنویسید.'; if (o.kind !== 'fix' && !o.d) return 'سایز را بنویسید.'; return ''; }
async function invFind(db, x, create = true) {
  const o = invSpec(x);
  let r = await db.prepare('SELECT * FROM inv_items WHERE k=?').bind(o.k).first();
  if (r || !create) return r;
  const id = uuid();
  await db.prepare('INSERT OR IGNORE INTO inv_items (id,k,kind,b,sys,d,l,name,unit,min,qty,upd,act) VALUES (?,?,?,?,?,?,?,?,?,?,0,?,1)').bind(id, o.k, o.kind, o.b, o.sys, o.d, o.l, o.name, o.unit || (o.kind === 'other' ? 'عدد' : ''), o.min, nowIso()).run();
  return db.prepare('SELECT * FROM inv_items WHERE k=?').bind(o.k).first();
}
const invBump = db => kvSet(db, 'iver', String(Date.now()));
function invMoveOps0(db, item, delta, type, by, note, ref, refName) {
  const at = nowIso();
  return [db.prepare('UPDATE inv_items SET qty=qty+?, upd=?, act=1 WHERE id=?').bind(delta, at, item),
    db.prepare('INSERT INTO inv_moves (id,item,delta,qty,type,at,by,note,ref,refName) VALUES (?,?,?,(SELECT qty FROM inv_items WHERE id=?),?,?,?,?,?,?)').bind(uuid(), item, delta, item, type, at, tcut(by, 60), tcut(note, 300), tcut(ref, 60), tcut(refName, 200))];
}
async function invGet0(db, ver) {
  const v = (await kvGet(db, 'iver')) || '0';
  if (ver && String(ver) === v) return { ok: true, same: true, ver: v };
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [it, mv, us] = await db.batch([
    db.prepare('SELECT id,kind,b,sys,d,l,name,unit,min,qty,upd FROM inv_items WHERE act=1 OR qty<>0'),
    db.prepare('SELECT m.id,m.item,m.delta,m.qty,m.type,m.at,m.by,m.note,m.ref,m.refName FROM inv_moves m ORDER BY m.at DESC LIMIT 300'),
    db.prepare(`SELECT item, -SUM(delta) AS n FROM inv_moves WHERE type IN ('use','out') AND at>=? GROUP BY item`).bind(since)]);
  return { ok: true, ver: v, items: it.results, moves: mv.results, usage: us.results };
}
async function invMove0(db, req) {
  const type = ['in', 'out', 'adj'].includes(req.type) ? req.type : '';
  if (!type) return { ok: false, error: 'نوع جابه‌جایی مشخص نیست.' };
  let it = null;
  if (req.item) it = await db.prepare('SELECT * FROM inv_items WHERE id=?').bind(String(req.item)).first();
  else if (req.spec) { const o = invSpec(req.spec), e = invValid(o); if (e) return { ok: false, error: e }; it = await invFind(db, req.spec); }
  if (!it) return { ok: false, error: 'این قلم در انبار پیدا نشد.' };
  const n = parseInt(toEnD(req.n), 10);
  if (!isFinite(n) || n < 0 || n > 100000 || (type !== 'adj' && n === 0)) return { ok: false, error: 'تعداد را درست وارد کنید.' };
  const delta = type === 'in' ? n : type === 'out' ? -n : n - (Number(it.qty) || 0);
  if (type === 'adj' && delta === 0) return { ok: true, id: it.id, qty: it.qty };
  await db.batch([...invMoveOps(db, it.id, delta, type, req.by, req.note, '', ''), invBump(db)]);
  const r = await db.prepare('SELECT qty FROM inv_items WHERE id=?').bind(it.id).first();
  return { ok: true, id: it.id, qty: r.qty };
}
async function invItem(db, req) {
  const it = await db.prepare('SELECT * FROM inv_items WHERE id=?').bind(String(req.id || '')).first();
  if (!it) return { ok: false, error: 'این قلم در انبار پیدا نشد.' };
  const min = Math.max(0, Math.min(9999, parseInt(toEnD(req.min), 10) || 0));
  const act = req.hide ? 0 : 1;
  if (req.hide && Number(it.qty)) return { ok: false, error: 'قلمی که موجودی دارد حذف نمی‌شود؛ اول موجودی را صفر کنید.' };
  await db.batch([db.prepare('UPDATE inv_items SET min=?, unit=?, act=?, upd=? WHERE id=?').bind(min, tcut(req.unit, 20) || it.unit || '', act, nowIso(), it.id), invBump(db)]);
  return { ok: true };
}