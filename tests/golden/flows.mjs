// Golden write paths (hot co §5.1). snap.mjs never presses save / confirm / pay / close-till / cancel / discharge; this script
// does, through the real page, on the same seeded database, fixed clock and seeded random / uuids as snap.mjs:
//   doctor makes a plan → consultant prices it, saves the draft, confirms it → reception takes a payment, cancels a booking,
//   discharges a patient, marks lab work arrived, asks for a payment request → doctor (surgery role) records an impression
//   (a new lab order) → inventory records a stock count (movement) → accountant registers a refund, pays it, adds an expense,
//   closes the cash till → manager approves the request.
// Per step it records the requests the UI sends, page errors, console errors, dialogs and CAUGHT exceptions (DevTools
// Debugger.setPauseOnExceptions 'all'), the app's question sheets it answered (k 'ask'; '(no question sheet)' when none came),
// a money fingerprint of the database, and whether the step's own request was sent AND answered ok. A step's own request is
// matched as action:op when the action has ops (lb:arrived, dm6:reqNew, dm6:reqDec): opening those screens already sends
// lb:list / dm6:load, which must not count as the step's write.
// At the end: the whole database in snap.mjs's normalised format (counts, money sums, rows; numbers never masked).
// usage: WORKER=<bundle> node tests/golden/flows.mjs <label>        → tests/golden/out/<label>.flows/
//        node tests/golden/cmp.mjs <A> <B>   compares <A>.flows with <B>.flows too (when both exist)
// Exit 0 = ran, every step ok; 4 = ran, but a step is broken (summary.json "broken": own request not sent, or its last answer
// was not ok) — fix the flow or the bundle, a broken step protects nothing; 2 = usage; 3 = server did not start.
// summary.json (complete: true) is written last.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { deterministic, assertOwnServer, BROWSER_CLOCK, watch, tracker, isPoll, actKey, dumpDb, normTrace, moneySums } from './common.mjs';
const PORT = await deterministic();
const label = process.argv[2]; if (!label) { console.log('usage: WORKER=<bundle> node flows.mjs <label>'); process.exit(2); }
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out', label + '.flows'); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const { h, W, PW, X } = await import('../dm5/lib.mjs'); const { seed } = await import('../dm5/seed.mjs');
assertOwnServer(h, PORT); const R = await seed(); console.log('seeded', Object.keys(R).length, 'scenarios');
const T0 = Date.now(), trace = [], ev = o => trace.push(o); let where = 'start';
// ---- one page per role, with the fixed clock in the page and the recorders on
const PG = {}, TR = new Map();
async function page(role) { if (PG[role]) return PG[role];
  // log in like ex.mjs login(), but with the fixed clock from the first page load and patient waits (a slow first load is retried)
  const cx = await X.b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fa-IR' }); await cx.addInitScript(BROWSER_CLOCK); const pg = await cx.newPage();
  for (let i = 0; i < 3; i++) { try { await pg.goto(h.url, { waitUntil: 'load', timeout: 30000 }); await pg.waitForSelector(`.role[data-lrole="${role}"]`, { state: 'visible', timeout: 20000 }); break } catch (e) { if (i === 2) throw e } }
  await pg.click(`.role[data-lrole="${role}"]`); await W(200); await pg.fill('#lg_pw', PW[role]); await pg.keyboard.press('Enter');
  await pg.waitForSelector('#tiles', { state: 'visible', timeout: 20000 }).catch(() => { }); await W(1500);
  // every event carries the role of the page it came from: a step counts only its own page's requests as «sent»
  await watch(pg, o => ev({ ...o, role }), () => where); TR.set(pg, tracker(pg));
  // the server's answer to each request the UI sent: ok, or the error text (kept with the request in the trace)
  pg.on('request', r => { if (r.method() === 'POST') { for (let i = trace.length - 1; i >= 0 && i >= trace.length - 20; i--) if (trace[i].k === 'req' && trace[i].role === role && !trace[i]._r) { trace[i]._r = r; break } } });
  const done = async (r, failed) => { const e = trace.find(x => x._r === r); if (!e) return;
    let res = failed ? 'failed' : ''; if (!failed) try { const j = await (await r.response()).json(); res = j && j.ok === false ? 'error: ' + String(j.error || '').slice(0, 160) : 'ok' } catch (x) { res = 'unreadable' } e.res = res };
  pg.on('requestfinished', r => done(r, false)); pg.on('requestfailed', r => done(r, true));
  await pg.evaluate(() => { try { const b = document.getElementById('dm9BanNo'); if (b && b.offsetParent) b.click() } catch (e) { } }); await settle(pg); return PG[role] = pg }
// wait until the page has had no UI request in flight for 700 ms (at most 12 s) — common.mjs tracker()
const settle = (pg, min = 400) => TR.get(pg).settle(min);
const note = msg => ev({ k: 'flow', where, msg });
// UI helpers: click / fill a visible element (waits up to 6 s); a missing element is recorded, never thrown past the step
async function click(pg, sel) { await pg.waitForSelector(sel, { state: 'visible', timeout: 6000 }); await pg.click(sel, { timeout: 6000 }); await settle(pg, 250) }
async function fill(pg, sel, v) { await pg.waitForSelector(sel, { state: 'visible', timeout: 6000 }); await pg.fill(sel, String(v)) }
// the app's own question sheet (askInDialog, #uxAskSh): wait up to 5 s for it and press the button whose text matches
async function yes(pg, re) { for (let i = 0; i < 25; i++) { const ok = await pg.evaluate(src => { const s = document.getElementById('uxAskSh'); if (!s || s.hidden) return false; const re = new RegExp(src); const b = [...s.querySelectorAll('button')].find(x => x.offsetParent && re.test(x.textContent)); if (b) { b.click(); return b.textContent.trim() || 'yes' } return false }, re.source); if (ok) { ev({ k: 'ask', where, msg: ok }); await settle(pg); return true } await W(200) } note('no question sheet matching ' + re.source); return false }
// close whatever sheet a previous step left open
const tidy = async pg => { await pg.evaluate(() => { try { document.querySelectorAll('.sheet:not([hidden]) [data-close],.sheet:not([hidden]) .x,.sheet:not([hidden]) .shx,#pfSheet:not([hidden]) #pfClose').forEach(b => b.click()); dirty = false } catch (e) { } }).catch(() => { }); await pg.keyboard.press('Escape').catch(() => { }); await W(200) };
// a question sheet that may or may not come: press its first (confirming) button, record which it was
async function maybeYes(pg) { await W(500); const t = await pg.evaluate(() => { const s = document.getElementById('uxAskSh'); if (!s || s.hidden) return ''; const b = [...s.querySelectorAll('button')].find(x => x.offsetParent); if (!b) return ''; b.click(); return b.textContent.trim() }); ev({ k: 'ask', where, msg: t || '(no question sheet)' }); if (t) await settle(pg) }
const nav = async (pg, tile) => { await pg.evaluate(k => { try { dirty = false; goTile(k) } catch (e) { console.error('goTile ' + k + ' ' + e.message) } }, tile); await settle(pg, 600) };
const file = async (pg, id, tab) => { await pg.evaluate(([id, tab]) => openPatientFile(id, '', tab), [id, tab]); await settle(pg, 600) };
const money = () => { const one = q => { try { return h.sql(q)[0] } catch (e) { return { err: e.message.slice(0, 60) } } };
  return { pays: one("select count(*) n, coalesce(sum(amount),0) s from pays where st<>'del'"), plans: one('select count(*) n, coalesce(sum(total),0) s from plans'), refunds: one('select count(*) n, coalesce(sum(amount),0) s, coalesce(sum(st=\'paid\'),0) paid from refunds'),
    exp: one('select count(*) n, coalesce(sum(amount),0) s from exp where del=0'), cash: one('select count(*) n, coalesce(sum(counted),0) c from cash'), labs: one('select count(*) n from labs'), moves: one('select count(*) n, coalesce(sum(delta),0) d from inv_moves'),
    req: one("select count(*) n, coalesce(sum(amount),0) s, group_concat(st) st from (select amount, st from dm6_req order by st)"),
    queues: one("select group_concat(q || ':' || n) g from (select coalesce(queue,'') q, count(*) n from plans group by q order by q)"), tasks: one('select count(*) n, coalesce(sum(done),0) done from tasks') } };
const STEPS = [];
async function step(name, role, expect, fn, opt = {}) { where = name; const n0 = trace.length, t = Date.now(); let pg;
  try { pg = await page(role); if (!opt.keep) await tidy(pg); await fn(pg); await settle(pg) } catch (e) { note('step failed: ' + String(e.message).split('\n')[0].slice(0, 200)); if (pg) await pg.screenshot({ path: path.join(OUT, 'failed-' + name.replace(/\W+/g, '_') + '.png') }).catch(() => { }) }
  const mine = trace.slice(n0).filter(e => e.where === name && e.role === role), own = mine.filter(e => e.k === 'req' && !isPoll(e.body)), sent = own.map(e => actKey(e.body));
  // the server's answer to the LAST own request of each expected kind must be ok (prosSess may first get SAMEDAY, then ok after the question)
  const last = a => own.filter(e => actKey(e.body) === a).at(-1), notOk = expect.filter(a => last(a) && last(a).res !== 'ok').map(a => a + ' => ' + last(a).res);
  const s = { step: name, role, expect, sent: expect.filter(a => sent.includes(a)), missing: expect.filter(a => !sent.includes(a)), notOk, errors: mine.filter(e => e.k !== 'req').length, money: money() };
  const broken = s.missing.length || s.notOk.length;
  STEPS.push(s); console.log((broken ? 'BROKEN ' : 'ok     ') + name.padEnd(34) + String(Date.now() - t).padStart(6) + ' ms  ' + (broken ? 'missing ' + s.missing.join(',') + ' not ok ' + s.notOk.join(',') : sent.join(',')).slice(0, 160)) }
// ================= the flows =================
const WAIT = R.wait; // «ص۱ منتظر پزشک»: accepted by reception, waiting for the plan doctor
await step('doctor/plan-create', 'doctor', ['toConsult'], async pg => { await nav(pg, 'plan');
  await click(pg, `[data-id="${WAIT}"],[data-open="${WAIT}"],[data-qopen="${WAIT}"]`).catch(async () => { await pg.evaluate(id => { const e = [...document.querySelectorAll('#viewQueue [data-id],#viewQueue .qc,#viewQueue li')].find(x => x.offsetParent && /ص۱ منتظر پزشک/.test(x.innerText)); if (e) e.click() }, WAIT); await settle(pg) });
  for (const k of ['LR6', 'LL6']) await click(pg, `[data-sid="imp"][data-k="${k}"]`);
  await click(pg, '#confirmBtn') });
const openCons = async pg => { await nav(pg, 'cons'); await pg.evaluate(() => { const e = [...document.querySelectorAll('[data-id],[data-open],[data-qopen],.qc,.list>li,.list>.card')].find(x => x.offsetParent && /ص۱ منتظر پزشک/.test(x.innerText)); if (e) e.click() }); await settle(pg, 800); await pg.waitForSelector('#bp_imp_ir', { state: 'visible', timeout: 8000 }) };
await step('consultant/plan-price-save', 'consultant', ['save'], async pg => { await openCons(pg);
  for (const [k, v] of Object.entries({ ir: 13000000, ko: 18000000, it: 20000000, sw: 25000000 })) await fill(pg, '#bp_imp_' + k, v);
  await click(pg, '[data-brand="ir"]'); await click(pg, '#saveBtn') });
await step('consultant/plan-confirm', 'consultant', ['confirm'], async pg => { // the form stays open after «ذخیره پیش‌نویس»
  if (!await pg.isVisible('#confirmBtn')) await openCons(pg);
  await click(pg, '#confirmBtn'); await click(pg, '[data-out="book"]'); await click(pg, '#sgnSkip'); await settle(pg, 1500) }, { keep: 1 });
await step('staff/payment-cash', 'staff', ['payAdd'], async pg => { await file(pg, WAIT, 'pay');
  await click(pg, '#pfSheet [data-pysug^="cash|s|"]'); await click(pg, '#pyAdd'); await click(pg, '#pfClose') });
await step('consultant/payment-typed', 'consultant', ['payAdd'], async pg => { await file(pg, WAIT, 'pay');
  await click(pg, '#pfSheet [data-pyk="cash"]'); await click(pg, '#pfSheet [data-pyp="p"]'); await fill(pg, '#py_amount', '1250000'); await fill(pg, '#py_note', 'پیش‌پرداخت پروتز'); await click(pg, '#pyAdd'); await click(pg, '#pfClose') });
await step('staff/booking-cancel', 'staff', ['bookLost'], async pg => { await nav(pg, 'surg');
  await click(pg, `[data-booklost="${R.book}"]`); await maybeYes(pg) });
await step('staff/discharge', 'staff', ['discharge'], async pg => { await nav(pg, 'sdone');
  await click(pg, `[data-fxsdset="${R.less}"]`); await click(pg, `[data-sdgo="${R.less}"]`); await yes(pg, /بله، ترخیص/) });
await step('staff/lab-arrived', 'staff', ['lb:arrived'], async pg => { await nav(pg, 'lb');
  await click(pg, '[data-lb1ok]'); await maybeYes(pg) });
await step('staff/payment-request', 'staff', ['dm6:reqNew'], async pg => { await nav(pg, 'dm6');
  await fill(pg, '#dm6r_t', 'خرید گاز استریل'); await fill(pg, '#dm6r_a', '1200000'); await click(pg, '#dm6rGo') });
await step('surgery/impression-lab-order', 'surgery', ['prosSess'], async pg => { await nav(pg, 'pros');
  await click(pg, `[data-l5="${R.heal}"]`); await settle(pg, 800); await click(pg, '[data-l5w="impr"]');
  for (const k of ['LR6', 'LL6']) await click(pg, `[data-pk4t="${k}"]`);
  await click(pg, '#l5Save'); await yes(pg, /بله، امروز قالب گرفته شد/); await settle(pg, 800) });
await step('inventory/stock-count', 'inventory', ['invCount'], async pg => { await nav(pg, 'cnt');
  await fill(pg, 'input[data-i2c]', '5'); await fill(pg, '#i2CntNote', 'انبارگردانی ماه'); await fill(pg, '#i2CntBy', 'انباردار'); await click(pg, '#i2CntSave'); await maybeYes(pg) });
const accView = async pg => { await nav(pg, 'm1'); await pg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="acc"]').click()); await settle(pg, 1200) };
await step('accountant/refund', 'accountant', ['fx4Refund'], async pg => { await accView(pg);
  await click(pg, `[data-fx4rf="${R.lostPaid}"]`); await fill(pg, '#fx4_rfn', 'انصراف بیمار؛ پیش‌پرداخت برگشت داده شود'); await click(pg, '#fx4RfGo') });
await step('accountant/refund-pay', 'accountant', ['refundPay'], async pg => {
  for (const t of await pg.evaluate(() => tileList().map(t => t.k))) { if (await pg.$('[data-rfpay][data-rfm="cash"]:visible')) break; await nav(pg, t) }
  await click(pg, '[data-rfpay][data-rfm="cash"]'); await maybeYes(pg) });
await step('accountant/expense', 'accountant', ['expAdd'], async pg => { await accView(pg);
  await fill(pg, '#ae_amt', '450000'); await fill(pg, '#ae_note', 'آب معدنی'); await click(pg, '#aeAdd') });
await step('accountant/close-till', 'accountant', ['cashClose'], async pg => { await accView(pg);
  const exp = await h.call('manager', 'cashDay', { day: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date()) });
  await fill(pg, '#ac_cnt', String(exp.expected)); await fill(pg, '#ac_note', 'شمرده شد'); await click(pg, '#acClose'); await yes(pg, /بله/) });
await step('manager/approve-request', 'manager', ['dm6:reqDec'], async pg => { await nav(pg, 'm1');
  await pg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="x:req"]').click()); await settle(pg, 1000);
  await click(pg, '[data-dm6a="ok"]'); await maybeYes(pg) });
// ================= results =================
for (const pg of Object.values(PG)) await pg.context().close().catch(() => { });
const db = dumpDb(h), broken = STEPS.filter(s => s.missing.length || s.notOk.length).map(s => s.step);
fs.writeFileSync(path.join(OUT, 'db.json'), JSON.stringify(db, null, 1));
fs.writeFileSync(path.join(OUT, 'trace.json'), JSON.stringify(normTrace(trace.map(({ _r, ...e }) => e)).map(e => e.body ? { ...e, body: JSON.parse(JSON.stringify(e.body, (k, v) => typeof v === 'string' && v.length > 4000 ? '#blob' : v)) } : e), null, 1));
fs.writeFileSync(path.join(OUT, 'steps.json'), JSON.stringify(STEPS, null, 1));
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ label, kind: 'flows', worker: process.env.WORKER, workerMd5: crypto.createHash('md5').update(fs.readFileSync(process.env.WORKER)).digest('hex'), complete: true, steps: STEPS.length, broken,
  errors: trace.filter(e => e.k !== 'req').length, requests: trace.filter(e => e.k === 'req').length, seconds: Math.round((Date.now() - T0) / 1000), tables: Object.fromEntries(Object.entries(db).map(([k, v]) => [k, v.count])), money: moneySums(db) }, null, 1));
console.log('FLOWS', label, 'steps', STEPS.length, 'broken', broken.length ? broken.join(',') : 0, 'requests', trace.filter(e => e.k === 'req').length, 'errors', trace.filter(e => e.k !== 'req').length, '→', OUT);
await h.stop(); process.exit(broken.length ? 4 : 0);
