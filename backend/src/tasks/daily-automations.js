/* ---- dm8 (owner, 2026-11-25): demo — automations. Nothing here changes an amount that exists: an automation either only LISTS what needs
   attention (cheques near their date, cash days not closed, hand-overs not confirmed, debts with no payment for 30 days, stock under its minimum,
   the day's digest — all read from the same functions the reports use), or OPENS a request / a task that a person then decides on:
   a monthly recurring expense and a low-stock purchase become a «درخواست پرداخت» (dm6: manager approves → paid → one expense row);
   a debt idle for 30 days becomes the existing «collect» task for reception. ---- */
let DM8_READY = false, DM8_T = 0;
async function initRecurringExpenseTable(db) { if (DM8_READY) return; await initPaymentRequestTables(db);
  await db.prepare('CREATE TABLE IF NOT EXISTS dm8_rec (id TEXT PRIMARY KEY, title TEXT, amount INTEGER, cat TEXT, payee TEXT, dom INTEGER, act INTEGER DEFAULT 1, last TEXT, by TEXT, at TEXT)').run(); DM8_READY = true; }
const DM8_MON = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
/* Gregorian day (YYYY-MM-DD) → Jalali { jy, jm, jd } */
const dm8J = day => { const p = String(day).split('-').map(Number), gy = p[0] - 1600, gm = p[1], gd = p[2], g = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334], gy2 = gm > 2 ? gy + 1 : gy;
  let days = 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) - 80 + gd + g[gm - 1], jy = 979 + 33 * Math.floor(days / 12053); days %= 12053; jy += 4 * Math.floor(days / 1461); days %= 1461;
  if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  return { jy, jm: days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30), jd: 1 + (days < 186 ? days % 31 : (days - 186) % 30) }; };
const dm8Ym = j => j.jy + '-' + String(j.jm).padStart(2, '0');
/* debts with no payment for `min` days or more — the debtors are exactly those of the finance reports (listDebtorsAndCreditors) */
async function listIdleDebts(db, min) { const { debt } = await listDebtorsAndCreditors(db, 'accountant'); if (!debt.length) return [];
  const L = {}; (await db.prepare("SELECT plan, MAX(at) a FROM pays WHERE st IN ('ok','wait') GROUP BY plan").all()).results.forEach(x => { L[x.plan] = x.a; });
  const S = {}; (await db.prepare("SELECT plan, MIN(created) c FROM tasks WHERE kind IN ('week','suture','impr','collect') GROUP BY plan").all()).results.forEach(x => { S[x.plan] = x.c; });
  const now = Date.now(), out = [];
  for (const d of debt) { const since = L[d.id] || S[d.id] || ''; const t = Date.parse(since); if (!Number.isFinite(t)) continue; const days = Math.floor((now - t) / 864e5); if (days >= min) out.push({ id: d.id, name: d.name, rest: d.rest, days }); }
  return out.sort((a, b) => b.days - a.days); }
async function listLowStockItems(db) { try { return (await db.prepare('SELECT id, name, unit, min, qty FROM inv_items WHERE act=1 AND min>0 AND qty<=min AND EXISTS (SELECT 1 FROM inv_moves m WHERE m.item=inv_items.id) ORDER BY name LIMIT 200').all()).results; } catch (e) { return []; } }
/* what the automations open by themselves; safe to run any number of times */
async function runDailyAutomations(db, force) { if (!force && Date.now() - DM8_T < 600000) return; DM8_T = Date.now(); await initRecurringExpenseTable(db); const td = tehranDay(), j = dm8J(td), ym = dm8Ym(j), now = nowIso();
  try { for (const r of (await db.prepare('SELECT * FROM dm8_rec WHERE act=1').all()).results) { if (r.last === ym || j.jd < (Number(r.dom) || 1) || !(Number(r.amount) > 0)) continue;
      await db.batch([db.prepare("INSERT OR IGNORE INTO dm6_req (id,day,title,amount,cat,payee,note,by,role,at,st,decBy,decAt,decNote,paidBy,paidAt,pay,expId,upd) VALUES (?,?,?,?,?,?,?,'خودکار','auto',?,'open','','','','','','','',?)")
        .bind('rec-' + r.id + '-' + ym, td, tcut(r.title + ' — ' + DM8_MON[j.jm - 1] + ' ' + j.jy, 120), Number(r.amount), EXP_CAT.includes(r.cat) ? r.cat : 'other', tcut(r.payee, 80), 'هزینه‌ی تکراری ماهانه', now, now),
        db.prepare('UPDATE dm8_rec SET last=? WHERE id=?').bind(ym, r.id), bump(db)]); } } catch (e) { console.error('dm8 rec', e && e.message); }
  try { const low = await listLowStockItems(db); if (low.length) { const cut = new Date(Date.now() - 3 * 864e5).toISOString();
      const ex = await db.prepare("SELECT id FROM dm6_req WHERE id LIKE 'inv-%' AND (st IN ('open','ok') OR at>?) LIMIT 1").bind(cut).first();
      if (!ex) await db.batch([db.prepare("INSERT OR IGNORE INTO dm6_req (id,day,title,amount,cat,payee,note,by,role,at,st,decBy,decAt,decNote,paidBy,paidAt,pay,expId,upd) VALUES (?,?,?,0,'supply','',?,'خودکار','auto',?,'open','','','','','','','',?)")
        .bind('inv-' + td, td, 'خرید کالاهای زیر حداقل موجودی (' + low.length + ' قلم)', tcut(low.slice(0, 12).map(x => x.name + ' (موجودی ' + x.qty + '، حداقل ' + x.min + ')').join('؛ ') + (low.length > 12 ? '؛ …' : ''), 300), now, now), bump(db)]); } } catch (e) { console.error('dm8 low', e && e.message); }
  try { const idle = (await listIdleDebts(db, 30)).slice(0, 20); if (idle.length) { const cut = new Date(Date.now() - 30 * 864e5).toISOString();
      for (const d of idle) { if (await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='collect' AND (done=0 OR created>?) LIMIT 1").bind(d.id, cut).first()) continue;
        await addCollectionTask(db, d.id, 'بدهی ' + d.rest + ' تومان؛ ' + d.days + ' روز است پرداختی نداشته — تماس برای وصول'); } } } catch (e) { console.error('dm8 idle', e && e.message); } }
/* cash days (the last 7, not today) that had cash in or out and were not closed */
async function listUnclosedCashDays(db) { const td = tehranDay(), from = addDays(-7), cut = new Date(Date.parse(from + 'T00:00:00+03:30')).toISOString(), D = new Set();
  (await db.prepare("SELECT at FROM pays WHERE kind='cash' AND st='ok' AND at>=?").bind(cut).all()).results.forEach(x => D.add(tehranDay(Date.parse(x.at))));
  (await db.prepare("SELECT day FROM exp WHERE del=0 AND pay='cash' AND day>=?").bind(from).all()).results.forEach(x => D.add(x.day));
  (await db.prepare('SELECT day FROM cash WHERE day>=?').bind(from).all()).results.forEach(x => D.delete(x.day)); D.delete(td);
  return [...D].filter(d => d >= from && d < td).sort(); }
async function loadDailyReminders(db) { await initRecurringExpenseTable(db); const td = tehranDay(), soon = addDays(3);
  const out = { today: td, chq: (await db.prepare("SELECT id, plan, name, amount, due, no, bank FROM pays WHERE kind='chq' AND st='wait' AND due<>'' AND due<=? ORDER BY due LIMIT 100").bind(soon).all()).results,
    cashOpen: await listUnclosedCashDays(db), hands: (await db.prepare("SELECT day, counted, diff, by, role FROM dm6_hand WHERE st='wait' ORDER BY day").all()).results,
    idle: (await listIdleDebts(db, 30)).slice(0, 100), low: await listLowStockItems(db), chqOut: [] };
  try { out.chqOut = (await db.prepare("SELECT id, no, bank, payee, amount, due FROM fin_chqo WHERE st='wait' AND due<>'' AND due<=? ORDER BY due LIMIT 100").bind(soon).all()).results; } catch (e) { }
  out.n = out.chqOut.length + out.chq.length + out.cashOpen.length + out.hands.length + out.idle.length + (out.low.length ? 1 : 0); return out; }
async function loadAutomationsOverview(db, role) { await runDailyAutomations(db, true); const out = Object.assign({ ok: true }, await loadDailyReminders(db)), td = out.today;
  out.rec = (await db.prepare('SELECT id, title, amount, cat, payee, dom, act, last FROM dm8_rec ORDER BY at').all()).results;
  /* the day's digest: money from the same report as «مالی» (getFinanceReport) and the same cash day as «صندوق روزانه» */
  const m = await getFinanceReport(db, { from: td, to: td }, 'manager'), c = await getCashDay(db, { day: td }), R = await db.prepare("SELECT st, COUNT(*) n, COALESCE(SUM(amount),0) s FROM dm6_req WHERE st IN ('open','ok') GROUP BY st").all(), rq = k => R.results.find(x => x.st === k) || { n: 0, s: 0 };
  const Q = { doc: 0, consult: 0, surg: 0, und: 0 }; (await db.prepare("SELECT queue, COUNT(*) n FROM plans WHERE queue IN ('waiting','reviewing','consult','consulting','surgery','surgpart','undecided') GROUP BY queue").all()).results.forEach(x => { Q[x.queue === 'waiting' || x.queue === 'reviewing' ? 'doc' : x.queue === 'consult' || x.queue === 'consulting' ? 'consult' : x.queue === 'undecided' ? 'und' : 'surg'] += x.n; });
  out.dg = { rcv: m && m.ok ? m.rcv.total : 0, rcvBy: m && m.ok ? m.rcv.by : {}, chqWait: m && m.ok ? m.rcv.wait : 0, exp: m && m.ok ? m.exp.total : 0, debt: m && m.ok ? m.debt.total : 0, debtN: m && m.ok ? m.debt.n : 0,
    cash: c && c.ok ? { expected: c.expected, cashIn: c.cashIn, cashOut: c.cashOut, closed: c.closed ? 1 : 0 } : null,
    apToday: (await db.prepare("SELECT kind, st, COUNT(*) n FROM appts WHERE day=? AND st IN ('set','done','noshow') GROUP BY kind, st").bind(td).all()).results,
    apNext: (await db.prepare("SELECT kind, COUNT(*) n FROM appts WHERE day=? AND st='set' GROUP BY kind").bind(addDays(1)).all()).results, next: addDays(1),
    late: (await db.prepare('SELECT COUNT(*) n FROM tasks WHERE done=0 AND due<?').bind(td).first()).n, dueToday: (await db.prepare('SELECT COUNT(*) n FROM tasks WHERE done=0 AND due=?').bind(td).first()).n,
    queue: Q, reqOpen: rq('open'), reqOk: rq('ok') };
  return out; }
/* routePaymentRequests: the dm8 wrapper was folded into finance/138-dm6.js */
/* handle: the dm8 tick layer was folded into core/022-xl3.js */
