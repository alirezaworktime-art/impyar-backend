/* ---- dm6 (owner, 2026-11-24): demo — درخواست و تأیید پرداخت، تنخواه، تحویل صندوق با تأیید نفر دوم، بایگانی مدارک مالی.
   Own tables (dm6_*). Money enters the books only through the existing «exp» table (a paid request / a petty-cash spend is an expense row)
   and through two vouchers for the petty float (Dr/Cr 1102 تنخواه‌گردان). Nothing of the patients' money is touched. ---- */
let DM6_READY = false;
async function dm6Init(db) { if (DM6_READY) return; await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS dm6_req (id TEXT PRIMARY KEY, day TEXT, title TEXT, amount INTEGER, cat TEXT, payee TEXT, note TEXT, by TEXT, role TEXT, at TEXT, st TEXT, decBy TEXT, decAt TEXT, decNote TEXT, paidBy TEXT, paidAt TEXT, pay TEXT, expId TEXT, upd TEXT)'),
  db.prepare('CREATE TABLE IF NOT EXISTS dm6_petty (id TEXT PRIMARY KEY, day TEXT, kind TEXT, src TEXT, amount INTEGER, holder TEXT, note TEXT, by TEXT, at TEXT, del INTEGER DEFAULT 0)'),
  db.prepare('CREATE TABLE IF NOT EXISTS dm6_hand (day TEXT PRIMARY KEY, counted INTEGER, expected INTEGER, diff INTEGER, by TEXT, role TEXT, at TEXT, note TEXT, st TEXT, okBy TEXT, okRole TEXT, okAt TEXT, okNote TEXT)'),
  db.prepare('CREATE TABLE IF NOT EXISTS dm6_doc (id TEXT PRIMARY KEY, day TEXT, title TEXT, kind TEXT, ref TEXT, amount INTEGER, mime TEXT, size INTEGER, thumb TEXT, data TEXT, note TEXT, by TEXT, role TEXT, at TEXT, del INTEGER DEFAULT 0)')]); DM6_READY = true; }
const DM6_ASK = ['staff', 'consultant', 'surgery', 'inventory', 'accountant', 'manager'], DM6_FIN = ['manager', 'accountant'], DM6_DOCK = ['buy', 'rcpt', 'bill', 'deal', 'other'];
const dm6Amt = v => Math.max(0, Math.min(1e13, parseInt(toEnD(v == null ? '' : v).replace(/[^\d]/g, ''), 10) || 0));
const dm6Who = req => tcut((req._user && req._user.name) || req.by || '', 60);
async function dm6Fp(db) { try { await dm6Init(db); return await db.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount),0) s, COALESCE(SUM(del),0) d FROM dm6_petty').first(); } catch (e) { return null; } }
async function dm6PettyBal(db) { const g = await db.prepare("SELECT COALESCE(SUM(CASE kind WHEN 'give' THEN amount ELSE 0 END),0) g, COALESCE(SUM(CASE kind WHEN 'back' THEN amount ELSE 0 END),0) b FROM dm6_petty WHERE del=0").first(), s = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM exp WHERE del=0 AND pay='petty'").first();
  const given = Number(g.g) || 0, back = Number(g.b) || 0, spent = Number(s.s) || 0; return { given, back, spent, bal: given - back - spent }; }
/* the same two gates as «ثبت هزینه»: a closed accounting period, and a closed cash day (only the accountant may add to it) */
async function dm6DayErr(db, day, role, cash) { if (!isDay(day)) return 'تاریخ را درست وارد کنید.'; if (day > tehranDay()) return 'تاریخ آینده پذیرفته نیست.'; const set = await finSet(db); if (set.lockDay && day <= set.lockDay) return 'این دوره‌ی حسابداری بسته شده است.';
  if (cash && role !== 'accountant' && await db.prepare('SELECT day FROM cash WHERE day=?').bind(day).first()) return 'صندوق آن روز بسته شده است؛ ثبت در آن روز فقط با حسابدار ممکن است.'; return ''; }
/* dm8 (owner, 2026-11-25): recurring expenses (recSave / recDel), automations (auto), the amount of a request set later (reqAmt), the automation tick on load */
async function dm6Route(db, req, role) { const op = String(req.op || ''), fin = role === 'manager' || role === 'accountant';
  if (op === 'auto') { if (!fin) return { ok: false, error: 'این بخش با مدیر یا حسابدار است.' }; return dm8Auto(db, role); }
  if (op === 'recSave') { if (role !== 'manager') return { ok: false, error: 'هزینه‌ی تکراری را مدیر تعریف می‌کند.' }; await dm8Init(db);
    const title = tcut(req.title, 100), amount = dm6Amt(req.amount), dom = Math.max(1, Math.min(29, parseInt(toEnD(req.dom == null ? '' : req.dom), 10) || 1)); if (title.length < 3) return { ok: false, error: 'عنوان هزینه را بنویسید.' }; if (!amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
    if (req.id) { const r = await db.prepare('UPDATE dm8_rec SET title=?, amount=?, cat=?, payee=?, dom=?, act=? WHERE id=?').bind(title, amount, EXP_CAT.includes(req.cat) ? req.cat : 'other', tcut(req.payee, 80), dom, req.act === 0 || req.act === false ? 0 : 1, String(req.id)).run(); if (!r.meta.changes) return { ok: false, error: 'این ردیف پیدا نشد.' }; await bump(db).run(); return { ok: true, id: String(req.id) }; }
    return once(db, req.sendId, async () => { const j = dm8J(tehranDay()), id = uuid(); /* a rule made after its day of this month starts next month, unless «از همین ماه» */
      await db.batch([db.prepare('INSERT INTO dm8_rec (id,title,amount,cat,payee,dom,act,last,by,at) VALUES (?,?,?,?,?,?,1,?,?,?)').bind(id, title, amount, EXP_CAT.includes(req.cat) ? req.cat : 'other', tcut(req.payee, 80), dom, j.jd >= dom && !req.now ? dm8Ym(j) : '', dm6Who(req), nowIso()), bump(db)]);
      await dm8Tick(db, true); return { ok: true, id }; }, 'dm8rec'); }
  if (op === 'recDel') { if (role !== 'manager') return { ok: false, error: 'حذف با مدیر است.' }; await dm8Init(db); const r = await db.prepare('DELETE FROM dm8_rec WHERE id=?').bind(String(req.id || '')).run(); if (!r.meta.changes) return { ok: false, error: 'این ردیف پیدا نشد.' }; await bump(db).run(); return { ok: true }; }
  if (op === 'reqAmt') { if (!fin) return { ok: false, error: 'تعیین مبلغ با مدیر یا حسابدار است.' }; await dm6Init(db); const amount = dm6Amt(req.amount); if (!amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
    const r = await db.prepare("UPDATE dm6_req SET amount=?, upd=? WHERE id=? AND amount=0 AND st IN ('open','ok')").bind(amount, nowIso(), String(req.rid || '')).run(); if (!r.meta.changes) return { ok: false, error: 'مبلغ این درخواست قبلاً تعیین شده یا درخواست بسته است.' }; await bump(db).run(); return { ok: true }; }
  if ((op === 'reqDec' && req.ok) || op === 'reqPay') { await dm6Init(db); const x = await db.prepare('SELECT amount, st FROM dm6_req WHERE id=?').bind(String(req.rid || '')).first(); if (x && !(Number(x.amount) > 0) && x.st !== 'paid') return { ok: false, error: 'اول مبلغ این درخواست را تعیین کنید.' }; }
  if (op === 'load' && fin) { try { await dm8Tick(db, false); } catch (e) { console.error('dm8 load', e && e.message); } }
  const r = await dm6RouteCore.apply(this, arguments); /* dm6 base */
  if (op === 'load' && r && r.ok && fin) { try { r.n = Object.assign(r.n || {}, { rem: (await dm8Rem(db)).n }); } catch (e) { console.error('dm8 rem', e && e.message); } }
  return r; }
/* dm6 base: called only by dm6Route */
async function dm6RouteCore(db, req, role) { await dm6Init(db); const op = String(req.op || ''), now = nowIso(), me = dm6Who(req), fin = DM6_FIN.includes(role);
  if (!DM6_ASK.includes(role)) return { ok: false, error: 'این بخش با این ورود در دسترس نیست.' };
  if (op === 'load') { const out = { ok: true, role, fin: fin ? 1 : 0, today: tehranDay() };
    out.reqs = (fin ? await db.prepare('SELECT * FROM dm6_req ORDER BY at DESC LIMIT 300').all() : await db.prepare('SELECT * FROM dm6_req WHERE role=? ORDER BY at DESC LIMIT 100').bind(role).all()).results;
    if (fin || role === 'staff') { out.petty = await dm6PettyBal(db); out.pettyRows = (await db.prepare('SELECT id, day, kind, src, amount, holder, note, by, at FROM dm6_petty WHERE del=0 ORDER BY at DESC LIMIT 200').all()).results;
      out.pettyExp = (await db.prepare("SELECT id, day, cat, amount, note, by, at FROM exp WHERE del=0 AND pay='petty' ORDER BY at DESC LIMIT 200").all()).results; }
    if (fin) { out.hands = (await db.prepare('SELECT * FROM dm6_hand ORDER BY day DESC LIMIT 60').all()).results; }
    out.docs = (fin ? await db.prepare('SELECT id, day, title, kind, ref, amount, mime, size, thumb, note, by, role, at FROM dm6_doc WHERE del=0 ORDER BY at DESC LIMIT 300').all() : await db.prepare('SELECT id, day, title, kind, ref, amount, mime, size, thumb, note, by, role, at FROM dm6_doc WHERE del=0 AND role=? ORDER BY at DESC LIMIT 60').bind(role).all()).results;
    out.n = { open: out.reqs.filter(x => x.st === 'open').length, ok: out.reqs.filter(x => x.st === 'ok').length, hand: (out.hands || []).filter(x => x.st === 'wait').length };
    return out; }
  if (op === 'reqNew') return once(db, req.sendId, async () => { const title = tcut(req.title, 120), amount = dm6Amt(req.amount);
    if (title.length < 3) return { ok: false, error: 'بنویسید پرداخت برای چیست.' }; if (!amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
    const id = uuid(); await db.batch([db.prepare("INSERT INTO dm6_req (id,day,title,amount,cat,payee,note,by,role,at,st,decBy,decAt,decNote,paidBy,paidAt,pay,expId,upd) VALUES (?,?,?,?,?,?,?,?,?,?,'open','','','','','','','',?)").bind(id, tehranDay(), title, amount, EXP_CAT.includes(req.cat) ? req.cat : 'other', tcut(req.payee, 80), tcut(req.note, 300), me, role, now, now), bump(db)]); return { ok: true, id }; }, 'dm6reqNew');
  if (op === 'reqDec' || op === 'reqPay' || op === 'reqCancel') { const x = await db.prepare('SELECT * FROM dm6_req WHERE id=?').bind(String(req.rid || '')).first(); if (!x) return { ok: false, error: 'این درخواست پیدا نشد.' };
    if (op === 'reqCancel') { if (x.st !== 'open') return { ok: false, error: 'این درخواست دیگر در انتظار نیست.' }; if (role !== x.role && role !== 'manager') return { ok: false, error: 'لغو با درخواست‌کننده یا مدیر است.' };
      const r = await db.prepare("UPDATE dm6_req SET st='cancel', decBy=?, decAt=?, upd=? WHERE id=? AND st='open'").bind(me, now, now, x.id).run(); if (!r.meta.changes) return { ok: false, error: 'وضعیت این درخواست همین حالا عوض شد.' }; await bump(db).run(); return { ok: true }; }
    if (op === 'reqDec') { if (role !== 'manager') return { ok: false, error: 'تأیید یا رد درخواست پرداخت با مدیر است.' }; if (x.st !== 'open') return { ok: false, error: 'این درخواست قبلاً تعیین تکلیف شده است.' };
      const note = tcut(req.note, 300); if (!req.ok && note.length < 3) return { ok: false, error: 'دلیل رد را بنویسید.' };
      const r = await db.prepare("UPDATE dm6_req SET st=?, decBy=?, decAt=?, decNote=?, upd=? WHERE id=? AND st='open'").bind(req.ok ? 'ok' : 'no', me, now, note, now, x.id).run(); if (!r.meta.changes) return { ok: false, error: 'وضعیت این درخواست همین حالا عوض شد.' }; await bump(db).run(); return { ok: true, st: req.ok ? 'ok' : 'no' }; }
    /* reqPay: the money leaves the clinic here → one expense row, the same as «ثبت هزینه» */
    if (!fin) return { ok: false, error: 'ثبت پرداخت با حسابدار یا مدیر است.' }; if (x.st === 'paid') return { ok: true, dup: true }; if (x.st !== 'ok') return { ok: false, error: 'فقط درخواست تأییدشده پرداخت می‌شود.' };
    const pay = ['cash', 'card', 'bank', 'petty'].includes(req.pay) ? req.pay : '', day = isDay(req.day) ? req.day : tehranDay(); if (!pay) return { ok: false, error: 'روش پرداخت را انتخاب کنید.' };
    const e = await dm6DayErr(db, day, role, pay === 'cash'); if (e) return { ok: false, error: e };
    if (pay === 'petty') { const b = await dm6PettyBal(db); if (x.amount > b.bal) return { ok: false, error: 'موجودی تنخواه ' + b.bal + ' تومان است؛ اول تنخواه را شارژ کنید.' }; }
    const eid = 'dm6r-' + x.id; const r = await db.prepare("UPDATE dm6_req SET st='paid', paidBy=?, paidAt=?, pay=?, expId=?, upd=? WHERE id=? AND st='ok'").bind(me, now, pay, eid, now, x.id).run(); if (!r.meta.changes) return { ok: true, dup: true };
    await db.batch([db.prepare('INSERT OR IGNORE INTO exp (id,day,cat,amount,pay,note,by,at,del) VALUES (?,?,?,?,?,?,?,?,0)').bind(eid, day, EXP_CAT.includes(x.cat) ? x.cat : 'other', x.amount, pay, tcut('درخواست پرداخت: ' + x.title + (x.payee ? ' — ' + x.payee : ''), 300), me, now), bump(db)]); return { ok: true, expId: eid }; }
  if (op === 'pettyGive' || op === 'pettyBack') return once(db, req.sendId, async () => { if (!fin) return { ok: false, error: 'شارژ و برگشت تنخواه با مدیر یا حسابدار است.' };
    const amount = dm6Amt(req.amount), src = req.src === 'bank' ? 'bank' : 'cash', day = isDay(req.day) ? req.day : tehranDay(); if (!amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
    const e = await dm6DayErr(db, day, role, src === 'cash'); if (e) return { ok: false, error: e };
    if (op === 'pettyBack') { const b = await dm6PettyBal(db); if (amount > b.bal) return { ok: false, error: 'موجودی تنخواه ' + b.bal + ' تومان است.' }; }
    const id = uuid(); await db.batch([db.prepare('INSERT INTO dm6_petty (id,day,kind,src,amount,holder,note,by,at,del) VALUES (?,?,?,?,?,?,?,?,?,0)').bind(id, day, op === 'pettyGive' ? 'give' : 'back', src, amount, tcut(req.holder, 60), tcut(req.note, 300), me, now), bump(db)]); return { ok: true, id }; }, 'dm6petty');
  if (op === 'pettySpend') return once(db, req.sendId, async () => { if (!fin && role !== 'staff') return { ok: false, error: 'خرج از تنخواه با پذیرش، حسابدار یا مدیر است.' };
    const amount = dm6Amt(req.amount), day = isDay(req.day) ? req.day : tehranDay(), note = tcut(req.note, 300); if (!amount) return { ok: false, error: 'مبلغ را وارد کنید.' }; if (note.length < 3) return { ok: false, error: 'بنویسید خرج چه بود.' };
    const e = await dm6DayErr(db, day, role, false); if (e) return { ok: false, error: e }; const b = await dm6PettyBal(db); if (amount > b.bal) return { ok: false, error: 'موجودی تنخواه ' + b.bal + ' تومان است.' };
    const id = 'dm6p-' + uuid(); await db.batch([db.prepare("INSERT INTO exp (id,day,cat,amount,pay,note,by,at,del) VALUES (?,?,?,?,'petty',?,?,?,0)").bind(id, day, EXP_CAT.includes(req.cat) ? req.cat : 'other', amount, note, me, now), bump(db)]); return { ok: true, id }; }, 'dm6spend');
  if (op === 'pettyDel') { if (!fin) return { ok: false, error: 'حذف با مدیر یا حسابدار است.' }; const x = await db.prepare('SELECT * FROM dm6_petty WHERE id=? AND del=0').bind(String(req.pid || '')).first(); if (!x) return { ok: false, error: 'این ردیف پیدا نشد.' };
    const e = await dm6DayErr(db, x.day, role, x.src === 'cash'); if (e) return { ok: false, error: e }; if (x.kind === 'give') { const b = await dm6PettyBal(db); if (b.bal - x.amount < 0) return { ok: false, error: 'از این شارژ خرج شده است؛ حذف نمی‌شود.' }; }
    await db.batch([db.prepare('UPDATE dm6_petty SET del=1 WHERE id=?').bind(x.id), bump(db)]); return { ok: true }; }
  if (op === 'handOk') { if (!fin) return { ok: false, error: 'تأیید تحویل صندوق با مدیر یا حسابدار است.' }; const x = await db.prepare('SELECT * FROM dm6_hand WHERE day=?').bind(String(req.day || '')).first(); if (!x) return { ok: false, error: 'برای این روز صندوقی بسته نشده است.' };
    if (x.st !== 'wait') return { ok: false, error: 'تحویل این روز قبلاً تعیین تکلیف شده است.' };
    if ((me && x.by && me === x.by) || ((!me || !x.by) && role === x.role)) return { ok: false, error: 'تأیید تحویل باید با نفر دوم باشد، نه کسی که صندوق را بسته است.' };
    const note = tcut(req.note, 300); if (!req.ok && note.length < 3) return { ok: false, error: 'بنویسید چرا تحویل را نمی‌پذیرید.' };
    const r = await db.prepare("UPDATE dm6_hand SET st=?, okBy=?, okRole=?, okAt=?, okNote=? WHERE day=? AND st='wait'").bind(req.ok ? 'ok' : 'no', me, role, now, note, x.day).run(); if (!r.meta.changes) return { ok: false, error: 'وضعیت همین حالا عوض شد.' }; await bump(db).run(); return { ok: true, st: req.ok ? 'ok' : 'no' }; }
  if (op === 'docAdd') return once(db, req.sendId, async () => { const f = req.file || {}, data = String(f.data || ''), thumb = String(f.thumb || ''), title = tcut(req.title, 120), day = isDay(req.day) ? req.day : tehranDay();
    if (title.length < 3) return { ok: false, error: 'عنوان مدرک را بنویسید.' }; if (!FILE_MIME.includes(f.mime)) return { ok: false, error: 'فقط عکس (JPG، PNG) یا PDF.' };
    if (!data || data.length > 1900000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return { ok: false, error: 'فایل بیش از حد بزرگ است (حداکثر حدود ۱٫۴ مگابایت).' };
    if (thumb && (thumb.length > 60000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(thumb))) return { ok: false, error: 'پیش‌نمایش نامعتبر است.' };
    const n = await db.prepare('SELECT COUNT(*) n FROM dm6_doc WHERE del=0').first(); if (n && n.n >= 3000) return { ok: false, error: 'بایگانی پر است؛ مدارک قدیمی را حذف کنید.' };
    const id = uuid(); await db.batch([db.prepare('INSERT INTO dm6_doc (id,day,title,kind,ref,amount,mime,size,thumb,data,note,by,role,at,del) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)').bind(id, day, title, DM6_DOCK.includes(req.kind) ? req.kind : 'other', tcut(req.ref, 80), dm6Amt(req.amount), f.mime, Math.round(data.length * 3 / 4), thumb, data, tcut(req.note, 300), me, role, now), bump(db)]); return { ok: true, id }; }, 'dm6doc');
  if (op === 'docGet') { const d = await db.prepare('SELECT id, title, mime, data, role FROM dm6_doc WHERE id=? AND del=0').bind(String(req.did || '')).first(); if (!d || (!fin && d.role !== role)) return { ok: false, error: 'این مدرک پیدا نشد.' }; return { ok: true, file: { id: d.id, name: d.title, mime: d.mime, data: d.data } }; }
  if (op === 'docDel') { if (!fin) return { ok: false, error: 'حذف مدرک با مدیر یا حسابدار است.' }; const r = await db.prepare('UPDATE dm6_doc SET del=1 WHERE id=? AND del=0').bind(String(req.did || '')).run(); if (!r.meta.changes) return { ok: false, error: 'این مدرک پیدا نشد.' }; await bump(db).run(); return { ok: true }; }
  return { ok: false, error: 'دستور ناشناخته.' }; }
for (const A of [STAFF_ACTIONS, SURG_ACTIONS, INV_ACTIONS, ACC_ACTIONS, MGR_ACTIONS]) A.dm6 = 1; /* the action is open to these logins; dm6Route decides per operation */
/* arc6Route: the dm6 layer was folded into archive/036-arc6.js */
/* the cash drawer of a day: a float given from the drawer leaves it, a float returned comes back (received money and expenses are not changed) */
{ const _cd6 = cashDay; cashDay = async function (db, req) { const r = await _cd6.apply(this, arguments); try { if (r && r.ok) { await dm6Init(db);
      const p = (await db.prepare("SELECT kind, COALESCE(SUM(amount),0) s FROM dm6_petty WHERE day=? AND del=0 AND src='cash' GROUP BY kind").bind(r.day).all()).results, g = Number((p.find(x => x.kind === 'give') || {}).s) || 0, b = Number((p.find(x => x.kind === 'back') || {}).s) || 0;
      r.pettyOut = g; r.pettyIn = b; r.cashOut += g; r.expected = r.expected - g + b; } } catch (e) { console.error('dm6 cashDay', e && e.message); } return r; }; }
/* handle: the dm6 hand-over layer was folded into core/022-xl3.js */
