/* ---------- xl3: «دفتر اکسل» — file numbers, day works, auto form after a session, the Excel sheets ---------- */
const XL3_LITE = { finInvSave: 1, finSuggest: 1, finInvList: 1, finCatalog: 1, finXlForm: 1, finXlWork: 1 };
let XL3_INIT = false;
async function initExcelTables(db) {
  if (XL3_INIT) return; XL3_INIT = true;
  await db.batch([db.prepare(`CREATE TABLE IF NOT EXISTS xl_work (id TEXT PRIMARY KEY, plan TEXT, day TEXT, svc TEXT, qty REAL, doc TEXT, init TEXT, note TEXT, by TEXT, at TEXT, del INTEGER DEFAULT 0)`),
    db.prepare('CREATE INDEX IF NOT EXISTS xl_work_pd ON xl_work (plan, day)')]);
}
const parseDigitsOrZero = v => { const n = Number(String(v || '').replace(/[^\d]/g, '')); return Number.isFinite(n) ? n : 0; };
/* the Excel's «شماره پرونده»: kept in data.h.file; new files get the next number after the biggest one in use */
async function assignExcelFileNumber(db, o) {
  if (!o) return '';
  const d = parse(o.data, {}) || {}; d.h = d.h || {};
  if (d.h.file) return String(d.h.file);
  if (!o.fxMake) return ''; /* fx1 */
  let n = parseDigitsOrZero(await kvGet(db, 'xl:fileno'));
  if (!n) { const { results } = await db.prepare('SELECT data FROM plans').all(); results.forEach(r => { const x = parse(r.data, {}) || {}; const f = parseDigitsOrZero(x.h && x.h.file); if (f > n && f < 10000000) n = f; }); if (n < 1000) n = 1000; }
  n++; d.h.file = String(n);
  await db.batch([kvSet(db, 'xl:fileno', String(n)), db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(d), o.id)]);
  return d.h.file;
}
/* «کار امروز»: a service done today that no session records (exam, suture, gel, GBR 2 …) — it flows into the day's form like the Excel's E2:E60 rows */
async function handleExcelDayWork(db, req, role) {
  await initExcelTables(db);
  const op = String(req.op || 'list'), plan = tcut(req.plan, 60);
  if (!plan) return { ok: false, error: 'پرونده مشخص نیست.' };
  const o = await getRow(db, plan); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const day = role === 'accountant' && isDay(req.day) ? req.day : tehranDay(); /* sec8 X8 */
  const lk8 = (await loadFinanceSettings(db)).lockDay || ''; /* sec8 AR2 */
  if (op === 'add') {
    if (lk8 && day <= lk8) return { ok: false, error: 'دوره‌ی حسابداری این روز بسته شده است.' };
    if (role === 'manager') return { ok: false, error: 'ورود مدیر فقط برای دیدن است.' };
    const s = await db.prepare('SELECT id, name FROM fin_svc WHERE id=? AND active=1').bind(String(req.svc || '')).first(); if (!s) return { ok: false, error: 'خدمت را انتخاب کنید.' };
    const qty = Math.max(0, Math.min(99, Number(toEnD(req.qty)) || 0)); if (!qty) return { ok: false, error: 'تعداد را بنویسید.' };
    const id = uuid();
    await db.prepare('INSERT INTO xl_work (id,plan,day,svc,qty,doc,init,note,by,at,del) VALUES (?,?,?,?,?,?,?,?,?,?,0)').bind(id, plan, day, s.id, qty, tcut(req.doc, 40), tcut(req.init, 40), tcut(req.note, 200), tcut(req.by, 60), nowIso()).run();
    await autoWriteExcelDayForm(db, plan, day, req.by);
  } else if (op === 'del') {
    if (role === 'manager') return { ok: false, error: 'ورود مدیر فقط برای دیدن است.' };
    const w = await db.prepare('SELECT * FROM xl_work WHERE id=? AND plan=?').bind(String(req.id || ''), plan).first(); if (!w) return { ok: false, error: 'پیدا نشد.' };
    if (lk8 && w.day <= lk8) return { ok: false, error: 'دوره‌ی حسابداری این روز بسته شده است.' }; /* sec8 AR2 */
    await db.prepare('UPDATE xl_work SET del=1 WHERE id=?').bind(w.id).run();
    await autoWriteExcelDayForm(db, plan, w.day, req.by);
  }
  const { results } = await db.prepare(`SELECT w.*, s.name sname FROM xl_work w LEFT JOIN fin_svc s ON s.id=w.svc WHERE w.plan=? AND w.del=0 ${req.all ? '' : 'AND w.day=?'} ORDER BY w.at`).bind(...(req.all ? [plan] : [plan, day])).all();
  return { ok: true, day, works: results };
}