/* ---- dm8 (owner, 2026-11-25): demo — automations. Nothing here changes an amount that exists: an automation either only LISTS what needs
   attention (cheques near their date, cash days not closed, hand-overs not confirmed, debts with no payment for 30 days, stock under its minimum,
   the day's digest — all read from the same functions the reports use), or OPENS a request / a task that a person then decides on:
   a monthly recurring expense and a low-stock purchase become a «درخواست پرداخت» (dm6: manager approves → paid → one expense row);
   a debt idle for 30 days becomes the existing «collect» task for reception. ---- */
let DM8_READY = false, DM8_T = 0;
async function dm8Init(db) { if (DM8_READY) return; await dm6Init(db);
  await db.prepare('CREATE TABLE IF NOT EXISTS dm8_rec (id TEXT PRIMARY KEY, title TEXT, amount INTEGER, cat TEXT, payee TEXT, dom INTEGER, act INTEGER DEFAULT 1, last TEXT, by TEXT, at TEXT)').run(); DM8_READY = true; }
const DM8_MON = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
/* Gregorian day (YYYY-MM-DD) → Jalali { jy, jm, jd } */
const dm8J = day => { const p = String(day).split('-').map(Number), gy = p[0] - 1600, gm = p[1], gd = p[2], g = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334], gy2 = gm > 2 ? gy + 1 : gy;
  let days = 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) - 80 + gd + g[gm - 1], jy = 979 + 33 * Math.floor(days / 12053); days %= 12053; jy += 4 * Math.floor(days / 1461); days %= 1461;
  if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  return { jy, jm: days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30), jd: 1 + (days < 186 ? days % 31 : (days - 186) % 30) }; };
const dm8Ym = j => j.jy + '-' + String(j.jm).padStart(2, '0');
/* debts with no payment for `min` days or more — the debtors are exactly those of the finance reports (fx4Lists) */
async function dm8Idle(db, min) { const { debt } = await fx4Lists(db, 'accountant'); if (!debt.length) return [];
  const L = {}; (await db.prepare("SELECT plan, MAX(at) a FROM pays WHERE st IN ('ok','wait') GROUP BY plan").all()).results.forEach(x => { L[x.plan] = x.a; });
  const S = {}; (await db.prepare("SELECT plan, MIN(created) c FROM tasks WHERE kind IN ('week','suture','impr','collect') GROUP BY plan").all()).results.forEach(x => { S[x.plan] = x.c; });
  const now = Date.now(), out = [];
  for (const d of debt) { const since = L[d.id] || S[d.id] || ''; const t = Date.parse(since); if (!Number.isFinite(t)) continue; const days = Math.floor((now - t) / 864e5); if (days >= min) out.push({ id: d.id, name: d.name, rest: d.rest, days }); }
  return out.sort((a, b) => b.days - a.days); }
async function dm8Low(db) { try { return (await db.prepare('SELECT id, name, unit, min, qty FROM inv_items WHERE act=1 AND min>0 AND qty<=min AND EXISTS (SELECT 1 FROM inv_moves m WHERE m.item=inv_items.id) ORDER BY name LIMIT 200').all()).results; } catch (e) { return []; } }
/* what the automations open by themselves; safe to run any number of times */
async function dm8Tick(db, force) { if (!force && Date.now() - DM8_T < 600000) return; DM8_T = Date.now(); await dm8Init(db); const td = tehranDay(), j = dm8J(td), ym = dm8Ym(j), now = nowIso();
  try { for (const r of (await db.prepare('SELECT * FROM dm8_rec WHERE act=1').all()).results) { if (r.last === ym || j.jd < (Number(r.dom) || 1) || !(Number(r.amount) > 0)) continue;
      await db.batch([db.prepare("INSERT OR IGNORE INTO dm6_req (id,day,title,amount,cat,payee,note,by,role,at,st,decBy,decAt,decNote,paidBy,paidAt,pay,expId,upd) VALUES (?,?,?,?,?,?,?,'خودکار','auto',?,'open','','','','','','','',?)")
        .bind('rec-' + r.id + '-' + ym, td, tcut(r.title + ' — ' + DM8_MON[j.jm - 1] + ' ' + j.jy, 120), Number(r.amount), EXP_CAT.includes(r.cat) ? r.cat : 'other', tcut(r.payee, 80), 'هزینه‌ی تکراری ماهانه', now, now),
        db.prepare('UPDATE dm8_rec SET last=? WHERE id=?').bind(ym, r.id), bump(db)]); } } catch (e) { console.error('dm8 rec', e && e.message); }
  try { const low = await dm8Low(db); if (low.length) { const cut = new Date(Date.now() - 3 * 864e5).toISOString();
      const ex = await db.prepare("SELECT id FROM dm6_req WHERE id LIKE 'inv-%' AND (st IN ('open','ok') OR at>?) LIMIT 1").bind(cut).first();
      if (!ex) await db.batch([db.prepare("INSERT OR IGNORE INTO dm6_req (id,day,title,amount,cat,payee,note,by,role,at,st,decBy,decAt,decNote,paidBy,paidAt,pay,expId,upd) VALUES (?,?,?,0,'supply','',?,'خودکار','auto',?,'open','','','','','','','',?)")
        .bind('inv-' + td, td, 'خرید کالاهای زیر حداقل موجودی (' + low.length + ' قلم)', tcut(low.slice(0, 12).map(x => x.name + ' (موجودی ' + x.qty + '، حداقل ' + x.min + ')').join('؛ ') + (low.length > 12 ? '؛ …' : ''), 300), now, now), bump(db)]); } } catch (e) { console.error('dm8 low', e && e.message); }
  try { const idle = (await dm8Idle(db, 30)).slice(0, 20); if (idle.length) { const cut = new Date(Date.now() - 30 * 864e5).toISOString();
      for (const d of idle) { if (await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='collect' AND (done=0 OR created>?) LIMIT 1").bind(d.id, cut).first()) continue;
        await fx3Collect(db, d.id, 'بدهی ' + d.rest + ' تومان؛ ' + d.days + ' روز است پرداختی نداشته — تماس برای وصول'); } } } catch (e) { console.error('dm8 idle', e && e.message); } }
/* cash days (the last 7, not today) that had cash in or out and were not closed */
async function dm8Open(db) { const td = tehranDay(), from = addDays(-7), cut = new Date(Date.parse(from + 'T00:00:00+03:30')).toISOString(), D = new Set();
  (await db.prepare("SELECT at FROM pays WHERE kind='cash' AND st='ok' AND at>=?").bind(cut).all()).results.forEach(x => D.add(tehranDay(Date.parse(x.at))));
  (await db.prepare("SELECT day FROM exp WHERE del=0 AND pay='cash' AND day>=?").bind(from).all()).results.forEach(x => D.add(x.day));
  (await db.prepare('SELECT day FROM cash WHERE day>=?').bind(from).all()).results.forEach(x => D.delete(x.day)); D.delete(td);
  return [...D].filter(d => d >= from && d < td).sort(); }
async function dm8Rem(db) { await dm8Init(db); const td = tehranDay(), soon = addDays(3);
  const out = { today: td, chq: (await db.prepare("SELECT id, plan, name, amount, due, no, bank FROM pays WHERE kind='chq' AND st='wait' AND due<>'' AND due<=? ORDER BY due LIMIT 100").bind(soon).all()).results,
    cashOpen: await dm8Open(db), hands: (await db.prepare("SELECT day, counted, diff, by, role FROM dm6_hand WHERE st='wait' ORDER BY day").all()).results,
    idle: (await dm8Idle(db, 30)).slice(0, 100), low: await dm8Low(db), chqOut: [] };
  try { out.chqOut = (await db.prepare("SELECT id, no, bank, payee, amount, due FROM fin_chqo WHERE st='wait' AND due<>'' AND due<=? ORDER BY due LIMIT 100").bind(soon).all()).results; } catch (e) { }
  out.n = out.chqOut.length + out.chq.length + out.cashOpen.length + out.hands.length + out.idle.length + (out.low.length ? 1 : 0); return out; }
async function dm8Auto(db, role) { await dm8Tick(db, true); const out = Object.assign({ ok: true }, await dm8Rem(db)), td = out.today;
  out.rec = (await db.prepare('SELECT id, title, amount, cat, payee, dom, act, last FROM dm8_rec ORDER BY at').all()).results;
  /* the day's digest: money from the same report as «مالی» (m1Rep) and the same cash day as «صندوق روزانه» */
  const m = await m1Rep(db, { from: td, to: td }, 'manager'), c = await cashDay(db, { day: td }), R = await db.prepare("SELECT st, COUNT(*) n, COALESCE(SUM(amount),0) s FROM dm6_req WHERE st IN ('open','ok') GROUP BY st").all(), rq = k => R.results.find(x => x.st === k) || { n: 0, s: 0 };
  const Q = { doc: 0, consult: 0, surg: 0, und: 0 }; (await db.prepare("SELECT queue, COUNT(*) n FROM plans WHERE queue IN ('waiting','reviewing','consult','consulting','surgery','surgpart','undecided') GROUP BY queue").all()).results.forEach(x => { Q[x.queue === 'waiting' || x.queue === 'reviewing' ? 'doc' : x.queue === 'consult' || x.queue === 'consulting' ? 'consult' : x.queue === 'undecided' ? 'und' : 'surg'] += x.n; });
  out.dg = { rcv: m && m.ok ? m.rcv.total : 0, rcvBy: m && m.ok ? m.rcv.by : {}, chqWait: m && m.ok ? m.rcv.wait : 0, exp: m && m.ok ? m.exp.total : 0, debt: m && m.ok ? m.debt.total : 0, debtN: m && m.ok ? m.debt.n : 0,
    cash: c && c.ok ? { expected: c.expected, cashIn: c.cashIn, cashOut: c.cashOut, closed: c.closed ? 1 : 0 } : null,
    apToday: (await db.prepare("SELECT kind, st, COUNT(*) n FROM appts WHERE day=? AND st IN ('set','done','noshow') GROUP BY kind, st").bind(td).all()).results,
    apNext: (await db.prepare("SELECT kind, COUNT(*) n FROM appts WHERE day=? AND st='set' GROUP BY kind").bind(addDays(1)).all()).results, next: addDays(1),
    late: (await db.prepare('SELECT COUNT(*) n FROM tasks WHERE done=0 AND due<?').bind(td).first()).n, dueToday: (await db.prepare('SELECT COUNT(*) n FROM tasks WHERE done=0 AND due=?').bind(td).first()).n,
    queue: Q, reqOpen: rq('open'), reqOk: rq('ok') };
  return out; }
{ const _d8 = dm6Route; dm6Route = async function (db, req, role) { const op = String(req.op || ''), fin = role === 'manager' || role === 'accountant';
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
  const r = await _d8.apply(this, arguments);
  if (op === 'load' && r && r.ok && fin) { try { r.n = Object.assign(r.n || {}, { rem: (await dm8Rem(db)).n }); } catch (e) { console.error('dm8 rem', e && e.message); } }
  return r; }; }
/* the automations also run, at most every ten minutes, whenever somebody is working */
{ const _h8 = handle; handle = async function (req, env) { const r = await _h8.apply(this, arguments); try { if (env && env.DB && req && req._role && r && r.ok !== false && req.action !== 'dm6') await dm8Tick(env.DB, false); } catch (e) { console.error('dm8 tick', e && e.message); } return r; }; }
