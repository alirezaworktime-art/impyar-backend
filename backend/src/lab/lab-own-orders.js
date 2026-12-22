/* ---------- lab4 (owner, 2026-10-28): lab cartable by stage tabs (رزین پیچ‌شونده، رزین اباتمنت، کار نهایی، اباتمنت); the lab creates work itself; search ---------- */
const L4_FOR = ['tryin', 'rabt', 'deliv', 'abut'];
const l4Item = r => { const h = (parse(r.pdata, {}) || {}).h || {}; return { id: r.id, plan: r.plan, name: r.name, st: r.st, due: r.due, created: r.created, upd: r.upd, data: parse(r.data, {}) || {}, log: parse(r.log, []) || [], no: r.no || null, ptype: r.ppros ? pr2Type(parse(r.ppros, {})) : '', age: h.age || '', doc: h.doc || '', phone: '' }; };
/* createLabOwnOrder: the lab's own new work. Layers folded in run order (outer first): m40, m36, lab8; then createLabOwnOrderCore (the base). */
async function createLabOwnOrder(db, req) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await getPlainLabEmployee(db, req)) return M40_NO;
  /* m36 (owner, 2026-11-16): new work for another clinic: nothing is required */
  if (req && !req.id) {
    const o = Object.assign({}, req.order || {}, { _m36free: 1 });
    if (!L4_FOR.includes(String(o.for || ''))) o.for = 'tryin';
    if (!(Array.isArray(o.teeth) && o.teeth.length) && !String(o.note || '').trim()) o.note = 'بدون توضیح';
    req = Object.assign({}, req, { order: o, name: tcut(req.name, 80) || 'بدون نام', clinic: tcut(req.clinic, 80) || 'نامشخص' });
  }
  /* lab8 (owner, 2026-11-04): the lab's own new order — mandatory fields, box, requester from the center; the registration goes to «نظارت» */
  await initLabEventTables(db);
  const e = checkLabSheetFields(req && req.order); if (e) return { ok: false, error: e };
  let box = ''; try { box = await checkLabBox(db, req.box !== undefined ? req.box : (req.order || {}).box); } catch (x) { return { ok: false, error: x.message }; }
  if (req.acct) { const a = await db.prepare('SELECT id, parent, active FROM lab_acct WHERE id=?').bind(String(req.acct)).first(); if (!a) return { ok: false, error: 'طرف حساب پیدا نشد.' }; if (a.parent) return { ok: false, error: 'این نام پزشکِ زیر یک مرکز است؛ مرکز را به‌عنوان طرف حساب انتخاب کنید و پزشک را در «نام پزشک» بنویسید.' }; }
  const r = await createLabOwnOrderCore(db, req);
  if (r && r.ok && !r.dup) {
    if (box) { const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(r.id).first(); const d = parse(l && l.data, {}) || {}; d.box = box; await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), r.id).run(); }
    await fillLabOrderDoctor(db, r.id);
    await addLabEvent(db, req, r.id, 'reg', { detail: 'ثبت در لابراتوار' + (box ? ' · جعبه ' + box : '') });
  }
  return r;
}
/* the base new work (used only by createLabOwnOrder) */
async function createLabOwnOrderCore(db, req) {
  const f = String((req.order || {}).for || '');
  if (!L4_FOR.includes(f)) return { ok: false, error: 'مرحله‌ی کار را انتخاب کنید.' };
  const d = cleanOrder(req.order); d.for = f;
  if (!d.teeth.length && !d.note) return { ok: false, error: 'دندان‌ها را روی برگه بزنید یا توضیح بنویسید.' };
  let plan = '', name = tcut(req.name, 80);
  if (req.id) { const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' }; plan = o.id; name = o.name || ((parse(o.data, {}) || {}).h || {}).name || name; }
  else { if (!name) return { ok: false, error: 'نام بیمار را بنویسید.' }; d.clinic = tcut(req.clinic, 80); if (!d.clinic) return { ok: false, error: 'نام کلینیک را بنویسید.' }; }
  d.byLab = 1; if (req.acct) { await initLabAccountTables(db); const a5 = await db.prepare('SELECT id, name FROM lab_acct WHERE id=?').bind(String(req.acct)).first(); if (a5) { d.acct = a5.id; d.acctName = a5.name; } }
  const due = isDay(req.due) ? req.due : addDays(10), now = nowIso(), id = tcut(req.lid, 60) || uuid();
  { const ex = await db.prepare('SELECT plan FROM labs WHERE id=?').bind(id).first(); if (ex) return { ok: true, id, dup: true }; }
  await db.batch([db.prepare('INSERT OR IGNORE INTO labs (id,plan,name,st,data,due,created,upd,log,no) VALUES (?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(no),1000)+1 FROM labs))')
    .bind(id, plan, name, 'new', JSON.stringify(d), due, now, now, JSON.stringify([{ st: 'new', at: now, by: d.by || 'لابراتوار', note: 'ثبت در لابراتوار', lab: 1 }])), lbump(db), bump(db)]);
  const r = await db.prepare('SELECT no FROM labs WHERE id=?').bind(id).first();
  return { ok: true, id, no: r ? r.no : null };
}
async function searchLabPatients(db, req) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await getPlainLabEmployee(db, req)) return M40_NO;
  const q = tcut(String(req.q || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).trim(), 40);
  if (q.length < 2) return { ok: true, items: [] };
  const { results } = await db.prepare(`SELECT id, name, data, pros, surg FROM plans WHERE (name LIKE ? OR nid = ?) AND COALESCE(queue,'')<>'lost' ORDER BY rowid DESC LIMIT 15`).bind('%' + q + '%', /^\d{10}$/.test(q) ? q : '-').all();
  return { ok: true, items: results.map(r => { const h = (parse(r.data, {}) || {}).h || {}, pr = parse(r.pros, {}) || {}, ses = (parse(r.surg, {}) || {}).sessions || [], imp = {};
    ses.forEach(s => Object.keys(s.imp || {}).forEach(k => { imp[k] = s.imp[k]; }));
    return { id: r.id, name: r.name || h.name || '', age: h.age || '', doc: h.doc || '', map: pr.map || {}, imp: Object.keys(imp), brand: [...new Set(Object.keys(imp).map(k => (imp[k] || {}).b).filter(Boolean))].join('، ') }; }) };
}
async function searchLabOrders(db, req) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await getPlainLabEmployee(db, req)) return M40_NO;
  const raw = String(req.q || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/^#/, '').trim(), q = tcut(raw, 40);
  if (!q) return { ok: true, items: [] };
  const n = /^\d+$/.test(q) ? Number(q) : -1;
  const { results } = await db.prepare(`SELECT l.*, p.data AS pdata, p.pros AS ppros FROM labs l LEFT JOIN plans p ON p.id=l.plan WHERE l.no=? OR l.name LIKE ? ORDER BY l.created DESC LIMIT 40`).bind(n, '%' + q + '%').all();
  return { ok: true, items: results.map(l4Item) };
}
/* «رزین پیچ‌شونده» tab: fixed short process (owner): اسکن کیلینیک → طراحی رزین → پرینت رزین → رزین پیچ شونده → QC → ارسال به کلینیک */
const L4_RS = 990001, L4_RS_STEPS = [29, 5, 6, 21, 7]; /* m36: step 42 removed */
let L4_OK = false;
async function initLabResinProcess(db) {
  if (L4_OK) return; await initLabWorkflowTables(db);
  const have = (await db.prepare(`SELECT id FROM lab_dept WHERE id IN (${L4_RS_STEPS.join(',')})`).all()).results.map(r => r.id);
  const steps = L4_RS_STEPS.filter(id => have.includes(id)).map(d => ({ d, g: 0 }));
  if (!steps.length) { L4_OK = true; return; }
  const p = await db.prepare('SELECT id FROM lab_proc WHERE id=?').bind(L4_RS).first(), w = await db.prepare('SELECT id FROM lab_wt WHERE id=?').bind(L4_RS).first();
  if (!p || !w) {
    await db.batch([db.prepare('INSERT OR IGNORE INTO lab_proc (id,name,steps,active) VALUES (?,?,?,1)').bind(L4_RS, 'رزین پیچ‌شونده', JSON.stringify(steps)),
      db.prepare('INSERT OR IGNORE INTO lab_wt (id,name,proc,active,sort) VALUES (?,?,?,1,-1)').bind(L4_RS, 'رزین پیچ‌شونده', L4_RS), kvSet(db, 'l2ver', String(Date.now()))]);
  }
  L4_OK = true;
}
async function startLabOwnOrder(db, req) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await getPlainLabEmployee(db, req)) return M40_NO;
  /* m36 (owner, 2026-11-16): without a chosen work type the work type last used for the stage is taken */
  try { const fromSet = req.from !== undefined && req.from !== '' && req.from !== null;
    if (!req.wt && !req.proc && !fromSet && !(Array.isArray(req.parts) && req.parts.length)) { const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(), f = l ? (parse(l.data, {}) || {}).for : '', m = parse(await kvGet(db, 'm36:stwt'), {}) || {};
      if (f && m[f]) { await initLabWorkflowTables(db); const w = (await loadLabDefinitions(db)).wts.find(x => x.id === Number(m[f]) && x.active); if (w) req = Object.assign({}, req, { wt: w.id }); } } } catch (e) { }
  await initLabResinProcess(db);
  const fromSet = req.from !== undefined && req.from !== '' && req.from !== null;
  if (!req.wt && !req.proc && !fromSet) { const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); const f = l ? (parse(l.data, {}) || {}).for : ''; if (l && (!f || f === 'tryin' || !L4_FOR.includes(f))) req = Object.assign({}, req, { wt: L4_RS }); }
  return labStart(db, req);
}
