// Golden safety net (hot co §5.1). Records one bundle's behaviour on fake data with a fixed clock:
//   every role × desktop/phone × every tile (+ the first rows each tile opens): screenshot, the requests the UI sends,
//   page errors, console errors and CAUGHT exceptions (DevTools Debugger.setPauseOnExceptions 'all'), and at the end the whole
//   database table by table (counts, money sums, rows; only ids/timestamps/tokens normalised, never numbers), and the visible text
//   of the page at every screenshot (texts.json; clock times hh:mm masked, nothing else). summary.json (complete: true) comes last.
// usage: WORKER=<bundle> node tests/golden/snap.mjs <label> [roles]     → tests/golden/out/<label>/
// compare two runs: node tests/golden/cmp.mjs <labelA> <labelB>
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { deterministic, assertOwnServer, BROWSER_CLOCK, watch, tracker, dumpDb, normTrace, moneySums, normText } from './common.mjs';
const PORT = await deterministic(); // fixed clock 2026-11-15 10:00 Tehran (also the server's), seeded random and uuids — see common.mjs
const label = process.argv[2]; if (!label) { console.log('usage: WORKER=<bundle> node snap.mjs <label> [roles]'); process.exit(2); }
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out', label); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const { h, W, PW, login } = await import('../dm5/lib.mjs'); const { seed } = await import('../dm5/seed.mjs');
assertOwnServer(h, PORT); const R = await seed(); console.log('seeded', Object.keys(R).length, 'scenarios');
const ROLES = (process.argv[3] || 'staff,doctor,consultant,surgery,manager,accountant,inventory').split(',');
const VIEWS = [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]];
const PICK = skip => { const re = new RegExp(skip); const vis = e => !!(e.offsetParent || e.getClientRects().length) && !e.closest('[hidden]') && !e.closest('#tiles,.appbar,#nav,#dm4Nav');
  window.__C = [...document.querySelectorAll('[data-id],[data-open],[data-sd] button,.qc,.list>li,.list>.card,.list>button,[data-tk],[data-aid],.seg button,.chips .chip')].filter(vis).filter(e => !re.test(e.innerText || '')).slice(0, 4); return window.__C.length };
// device drafts (implantM4A6:*, implantM4Bd:*) are written by 3-4 s timers while a form is open and offered back («restore?»)
// when a form opens: whether one exists depends on timer phase, not on the bundle. snap only reads, so it never keeps them.
const NO_DEVICE_DRAFTS = `(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/^implantM4(A6|Bd):/.test(String(k))) return; return o.call(this, k, v) } })();`;
const SKIP = /خروج|حذف|پاک|انصراف|لغو|ترخیص|ثبت|ذخیره|چاپ|PDF|اکسل|تأیید|بستن صندوق|ارسال|نیامد|انجام شد/;
const trace = []; const ev = (o) => trace.push(o); let shotN = 0; const texts = {}, used = new Set();
for (const role of ROLES) for (const [vn, vp] of VIEWS) {
  const pg = await login(role); const T = tracker(pg); await pg.setViewportSize(vp); await pg.addInitScript(BROWSER_CLOCK); await pg.addInitScript(NO_DEVICE_DRAFTS); await pg.reload({ waitUntil: 'load' }); await W(1800);
  let where = role + '/' + vn;
  // the reload may show the login again (password not remembered) → log in like the harness does
  if (await pg.$('#lg_pw') && await pg.isVisible('#lg_pw').catch(() => false)) { await pg.click(`.role[data-lrole="${role}"]`).catch(() => { }); await pg.fill('#lg_pw', PW[role]); await pg.keyboard.press('Enter'); await W(1800); }
  const cdp = await watch(pg, ev, () => where);
  // shot names are role-view-tile[-row], no running counter: one skipped click cannot rename every later file
  // the page has stopped changing: same innerText and same pressed / selected buttons for 3 reads 200 ms apart (at most 8 s)
  const stable = () => pg.evaluate(async () => { const W = ms => new Promise(r => setTimeout(r, ms)); const sig = () => document.body.innerText + ' --pressed-- ' + [...document.querySelectorAll('[aria-pressed="true"],[aria-selected="true"],.on,.active,.sel,:checked')].map(e => e.tagName + (e.textContent || '').trim().slice(0, 20)).join('|');
      const frame = () => Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), W(300)]);
      let last = null, same = 0; for (let i = 0; i < 40 && same < 3; i++) { await frame(); const t = sig(); same = t === last ? same + 1 : 0; last = t; await W(200) } }).catch(() => { });
  // one shot may take at most 90 s: a page that hangs (it has happened once) is recorded as shotfail and the run goes on
  // (the missing screenshot then fails cmp as «only in A»; it is never noise)
  const shot = name => Promise.race([shot0(name), new Promise((_, j) => setTimeout(() => j(new Error('timed out after 90 s (page hung)')), 90000))]).catch(e => ev({ k: 'shotfail', where, msg: 'shot ' + name + ': ' + e.message.slice(0, 120) }));
  const shot0 = async name => { shotN++; const base = (role + '-' + vn + '-' + name).replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 80); let f = base + '.png'; for (let i = 2; used.has(f); i++) f = base + '~' + i + '.png'; used.add(f);
    await T.settle(150, 500);
    // the app bar pill says «ذخیره شد» for 4 s after a form was left (renderConnectionStatus, UX_NP.until): wait that window out and redraw the
    // pill, so the screen shows its steady state and not whatever moment the 4 s timer was at (it shifts the whole layout)
    await pg.waitForFunction(() => typeof UX_NP === 'undefined' || Date.now() >= UX_NP.until, null, { timeout: 6000, polling: 100 }).catch(() => { });
    await pg.evaluate(() => { try { if (typeof renderConnectionStatus === 'function') renderConnectionStatus() } catch (e) { } }).catch(() => { });
    // data the page loads by timer, not by the action (x2 found these differing between two runs of one bundle):
    //  - the queue (pollQueue): a page could show the patient list from before the last queueOpen (still «منتظر پزشک»), depending on
    //    the poll phase → fetch it now (forced, ver '') and wait for it; 'queue' is a poll, so it is not part of the compared requests
    //  - the inventory (pollInventory): the inventory home KPIs were 0 until the first timer poll → load once (inventory role, not loaded yet)
    //  - the lab list in the background (refreshLabFollowups, staff / manager, at most every 20 s on activity): where it landed moved its audit
    //    row (the audit log records it) and the manager's audit screen between runs → loaded once at the first shot, then held
    //    (LB1.at in the far future; opening the lab tile still loads it the normal way)
    //  - the accountant's section menu (#dm4Nav): a list that lands late redraws the view without it → draw it when it is missing
    await pg.evaluate(async () => { const W = ms => new Promise(r => setTimeout(r, ms)); await Promise.race([W(15000), (async () => {
      try { if (typeof pollQueue === 'function' && typeof ROLE !== 'undefined' && ROLE) { for (let i = 0; i < 50 && QBUSY; i++) await W(100); await pollQueue(true) } } catch (e) { }
      try { if (typeof pollInventory === 'function' && typeof INV !== 'undefined' && ROLE === 'inventory' && !INV.ver) { for (let i = 0; i < 50 && INV.busy; i++) await W(100); if (!INV.ver) await pollInventory(true) } } catch (e) { }
      try { if (typeof refreshLabFollowups === 'function' && typeof LB1 !== 'undefined' && LB1_T[ROLE]) { if (!LB1.d && !LB1.busy) { LB1.at = 0; refreshLabFollowups(); for (let i = 0; i < 100 && !LB1.d; i++) await W(100) } LB1.at = Date.now() + 1e9 } } catch (e) { }
      try { if (typeof findOpenFinanceView === 'function' && findOpenFinanceView() && !(document.getElementById('dm4Nav') || {}).isConnected) renderFinanceSideMenu() } catch (e) { } })()]) }).catch(() => { });
    await T.settle(100, 400);
    // and the page must have stopped changing (same innerText and same pressed / selected buttons for 3 reads 200 ms apart;
    // at most 8 s): parts drawn by timers after the last request (the accountant's section header, a segment button's pressed
    // state redrawn when its list arrives) are then always in, never half drawn
    await stable();
    await pg.screenshot({ path: path.join(OUT, 'shots', f), fullPage: false, animations: 'disabled', caret: 'hide' }).catch(e => ev({ k: 'shotfail', where, msg: e.message.slice(0, 120) }));
    // the visible text of the page at that moment (compared exactly by cmp.mjs; never noise): money figures drawn only in the page show up here
    // read after two animation frames: the app rewrites some words in a requestAnimationFrame (flushTextTidyQueue: انکاوری → آنکاوری),
    // so a list redrawn by a poll just before the read would otherwise be caught with the raw words; then the word fixes still
    // queued (MutationObserver → requestAnimationFrame) are applied now (flushTextTidyQueue), else a title set a moment before the read
    // stays «انکاوری» in one run and «آنکاوری» in the other
    texts[f] = normText(await pg.evaluate(async () => { await Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), new Promise(r => setTimeout(r, 500))]); await new Promise(r => setTimeout(r, 0)); try { if (typeof flushTextTidyQueue === 'function') flushTextTidyQueue() } catch (e) { } return document.body.innerText }).catch(e => 'TEXT FAILED: ' + e.message.slice(0, 80))); };
  await shot('home');
  const tiles = await pg.evaluate(() => typeof tileList === 'function' ? tileList().map(t => t.k) : []).catch(() => []);
  for (const t of tiles) { where = role + '/' + vn + '/' + t;
    await pg.evaluate(k => { try { dirty = false; goTile(k) } catch (e) { console.error('goTile ' + k + ' ' + e.message) } }, t).catch(e => ev({ k: 'eval', where, msg: e.message.slice(0, 120) })); await W(900); await shot(t);
    const back = async () => { await pg.evaluate(k => { try { dirty = false; goTile(k) } catch (e) { } }, t).catch(() => { }); await W(600); await T.settle(200, 700); await stable(); return pg.evaluate(PICK, SKIP.source).catch(() => 0) };
    // rows are collected from a page that has stopped changing (x2: a list redrawn just after the collect lost row 2 in one run)
    await stable(); const n = await pg.evaluate(PICK, SKIP.source).catch(() => 0);
    for (let i = 0; i < n; i++) {
      // the row to click must still be on the page; if the previous row re-drew the tile (or opened a form), go back to the tile
      // and collect the rows again, so whether row i is clicked never depends on how fast the previous one re-drew
      if (!await pg.evaluate(i => !!(window.__C && window.__C[i] && window.__C[i].isConnected), i).catch(() => false)) await back();
      // device drafts the app saves every 3-4 s while a form is open (implantM4A6:, implantM4Bd:) would come back as a «restore?»
      // question on a later row depending on whether the timer fired before the form was left: mark the open paper file clean
      // (like dirty = false for the plan form, so the timer has nothing to save) and clear them before every row
      await pg.evaluate(() => { try { if (typeof A6 !== 'undefined' && A6) A6.dirty = false } catch (e) { } try { Object.keys(localStorage).filter(k => /^implantM4(A6|Bd):/.test(k)).forEach(k => localStorage.removeItem(k)) } catch (e) { } }).catch(() => { });
      const lab = await pg.evaluate(i => { const e = window.__C[i]; if (!e || !e.isConnected) return ''; const s = (e.innerText || '').replace(/\s+/g, ' ').slice(0, 30); e.click(); return s || 'item' }, i).catch(() => '');
      if (!lab) { ev({ k: 'shotfail', where: role + '/' + vn + '/' + t + '/' + i, msg: 'row ' + i + ' not on the page after going back to the tile' }); continue; }
      where = role + '/' + vn + '/' + t + '/' + i; await W(700); await shot(t + '-' + i);
      await pg.evaluate(() => { try { document.querySelectorAll('.sheet:not([hidden]) [data-close],.sheet:not([hidden]) .x,.sheet:not([hidden]) .shx').forEach(b => b.click()); dirty = false } catch (e) { } }).catch(() => { }); await pg.keyboard.press('Escape').catch(() => { });
      // back to the tile after a row opened a form; wait for its lists (settle), else the rows collected next may be half drawn
      const inForm = await pg.evaluate(() => !document.getElementById('viewForm').hidden || !document.getElementById('viewSurg').hidden).catch(() => false);
      if (inForm) await back(); } }
  await cdp.detach().catch(() => { }); await pg.context().close(); console.log(role, vn, 'tiles', tiles.length, 'shots so far', shotN);
}
// ---- the database, table by table
const db = dumpDb(h);
fs.writeFileSync(path.join(OUT, 'db.json'), JSON.stringify(db, null, 1));
fs.writeFileSync(path.join(OUT, 'trace.json'), JSON.stringify(normTrace(trace), null, 1));
fs.writeFileSync(path.join(OUT, 'texts.json'), JSON.stringify(texts, null, 1));
// summary.json is written LAST and says complete: cmp.mjs refuses a run without it (a run that died after the DB dump)
const sums = moneySums(db);
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ label, worker: process.env.WORKER, workerMd5: crypto.createHash('md5').update(fs.readFileSync(process.env.WORKER)).digest('hex'), complete: true, shots: shotN,
  errors: trace.filter(e => e.k !== 'req').length, requests: trace.filter(e => e.k === 'req').length, tables: Object.fromEntries(Object.entries(db).map(([k, v]) => [k, v.count])), money: sums }, null, 1));
console.log('GOLDEN', label, 'shots', shotN, 'requests', trace.filter(e => e.k === 'req').length, 'errors', trace.filter(e => e.k !== 'req').length, '→', OUT);
await h.stop(); process.exit(0);
