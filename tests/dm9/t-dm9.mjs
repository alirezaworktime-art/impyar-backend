// t-dm9: the start guide for every cartable, and the duplicate finance pages under one menu item with tabs.
// WORKER=<dm9 bundle> node t-dm9.mjs [shots dir]
import fs from 'node:fs';
const { h, W, PW, login, mk, pay } = await import('../dm5/lib.mjs');
const shots = process.argv[2]; if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++ };
await h.call('manager', 'userSave', { u: { name: 'حسابدار', role: 'accountant', pw: 'tacc1xxxxx' } }); PW.accountant = 'tacc1xxxxx';
const p1 = await mk('بیمار الف'); await pay(p1, 26000000);
const E = [], vis = () => [...document.querySelectorAll('section[id^="view"]')].filter(e => !e.hidden).map(e => e.id).join(',');
const WANT = { staff: 7, doctor: 4, consultant: 4, surgery: 5, manager: 6, accountant: 4, inventory: 5 };
for (const role of Object.keys(WANT)) { const pg = await login(role); pg.on('pageerror', e => E.push(role + ': ' + e.message)); await W(1300);
  let s = await pg.evaluate(() => ({ help: !!document.getElementById('dm9Help') && !document.getElementById('dm9Help').hidden, ban: !!document.getElementById('dm9Ban'), sheet: !!document.querySelector('#dm9Sheet:not([hidden])') }));
  ok(s.help && s.ban && !s.sheet, role + ': «راهنما» button and the one-time line are there; nothing pops up by itself');
  await pg.click('#dm9BanGo'); await W(500);
  s = await pg.evaluate(() => ({ n: document.querySelectorAll('#dm9Sheet [data-dm9go]').length, tx: document.getElementById('dm9Sheet').innerText, ban: !!document.getElementById('dm9Ban'), keys: [...document.querySelectorAll('#dm9Sheet [data-dm9go]')].map(b => b.dataset.dm9go) }));
  ok(s.n === WANT[role] && !s.ban && !/undefined|null/.test(s.tx), role + ': the guide lists ' + s.n + ' steps; the line is gone'); if (shots && (role === 'staff' || role === 'manager')) await pg.screenshot({ path: `${shots}/guide-${role}.png` });
  await pg.click('#dm9GClose'); await W(300); let good = 0; const badk = [], opened = [];
  for (const k of s.keys) { await pg.click('#dm9Help'); await W(350); await pg.click(`#dm9Sheet [data-dm9go="${k}"]`); await W(1300);
    const r = await pg.evaluate(k => ({ sheet: !!document.querySelector('#dm9Sheet:not([hidden])'), other: [...document.querySelectorAll('.sheet:not([hidden])')].map(x => x.id).join(','), tile: document.body.dataset.tile || '', toast: (document.querySelector('.toast.bad,.toast.err') || {}).textContent || '' }), k);
    if (r.other) { opened.push(k + '=' + r.other); await pg.keyboard.press('Escape'); await W(400); await pg.evaluate(() => document.querySelectorAll('.sheet:not([hidden])').forEach(x => { x.hidden = true })) }
    const want = k.slice(0, 3) === 'd4:' ? 'm1' : (role === 'manager' || role === 'accountant') && ['m43', 'dm8'].includes(k) ? 'm1' : k;
    if (!r.sheet && !r.toast && (r.tile === want || r.other || (k === 'new' && await pg.evaluate(() => !document.getElementById('viewForm').hidden)) || (k === 'm43' && r.tile))) good++; else badk.push(k + '→' + r.tile + (r.toast ? ' ' + r.toast : '')) }
  ok(good === s.keys.length, role + ': every «باز کن» opens its section' + (badk.length ? ' — ' + badk.join(' | ') : '') + (opened.length ? ' (opens a sheet: ' + opened.join(', ') + ')' : ''));
  await pg.reload({ waitUntil: 'load' }); try { await pg.waitForSelector('#dm9Help', { state: 'attached', timeout: 15000 }) } catch (e) { } await W(800); ok(await pg.evaluate(() => !document.getElementById('dm9Ban') && !!document.getElementById('dm9Help')), role + ': after a reload the line stays away, the button stays');
  await pg.context().close() }
// ---- finance: one menu item per group, tabs above the page
for (const role of ['manager', 'accountant']) { const pg = await login(role); pg.on('pageerror', e => E.push(role + ': ' + e.message)); await W(1200); await pg.click('#tiles [data-tile="m1"]'); await W(1500);
  const st = () => pg.evaluate(() => ({ keys: [...document.querySelectorAll('#dm4Nav [data-dm4]')].map(b => b.dataset.dm4), cur: (document.querySelector('#dm4Nav [aria-current="true"]') || { dataset: {} }).dataset.dm4 || '', curL: (document.querySelector('#dm4Nav [aria-current="true"]') || {}).textContent || '', tabs: [...document.querySelectorAll('#dm9Tabs [data-dm4]')].map(b => b.dataset.dm4 + (b.getAttribute('aria-current') === 'true' ? '*' : '')).join(','), note: (document.querySelector('#dm9Tabs p') || {}).textContent || '', view: [...document.querySelectorAll('section[id^="view"]')].filter(e => !e.hidden).map(e => e.id).join(','), tabsIn: (document.getElementById('dm9Tabs') || { parentNode: {} }).parentNode.id || '' }));
  let s = await st(); const mg = role === 'manager';
  ok(s.keys.length === new Set(s.keys).size && s.keys.length === (mg ? 34 : 33) && !s.keys.includes('f:doc') && !s.keys.includes('chq7') && !s.keys.includes('f:prof') && !s.keys.includes('dr') && s.tabs === '', role + ': the menu has ' + s.keys.length + ' items, the duplicates are gone; no tabs on an ordinary page');
  const go = async k => { await pg.evaluate(k => document.querySelector(`#dm4Nav [data-dm4="${k}"], #dm9Tabs [data-dm4="${k}"]`).click(), k); await W(1800); return st() };
  s = await go('m1:docs'); ok(s.view === 'viewM1' && s.cur === 'm1:docs' && s.curL === 'سهم پزشکان' && s.tabs === (mg ? 'm1:docs*,f:doc,dr' : 'm1:docs*,f:doc') && s.tabsIn === 'viewM1' && /بازه/.test(s.note), role + ': «سهم پزشکان» opens «سهم این دوره» with tabs ' + s.tabs);
  const t1 = await pg.evaluate(() => document.getElementById('m1Root') ? document.getElementById('m1Root').innerText.length : document.getElementById('viewM1').innerText.length);
  s = await go('f:doc'); ok(s.view === 'viewFin' && s.cur === 'm1:docs' && /f:doc\*/.test(s.tabs) && s.tabsIn === 'viewFin' && /مانده/.test(s.note) && await pg.evaluate(() => /مانده‌ی سهم پزشکان و همکاران/.test(document.getElementById('viewFin').innerText)), role + ': tab «مانده و پرداخت» shows the ledger page; the menu stays on «سهم پزشکان»'); if (shots && mg) await pg.screenshot({ path: `${shots}/tabs-doc.png` });
  if (mg) { s = await go('dr'); ok(s.view === 'viewDr' && s.cur === 'm1:docs' && /dr\*/.test(s.tabs) && s.tabsIn === 'viewDr', 'manager: tab «کارکرد و تسویه» shows the doctors\' report') }
  s = await go('m1:docs'); ok(s.view === 'viewM1' && /m1:docs\*/.test(s.tabs) && t1 > 0, role + ': back to the first tab');
  s = await go('f:rcv'); ok(s.view === 'viewFin' && s.cur === 'f:rcv' && s.tabs === 'f:rcv*,chq7', role + ': «دریافت‌ها و چک‌ها» has two tabs');
  s = await go('chq7'); ok(s.view === 'viewFin' && s.cur === 'f:rcv' && s.tabs === 'f:rcv,chq7*' && await pg.evaluate(() => DM4.chq === true && !!document.getElementById('chqDue')), role + ': tab «چک‌های سررسید» filters the same page');
  s = await go('f:rcv'); ok(s.tabs === 'f:rcv*,chq7' && await pg.evaluate(() => !DM4.chq), role + ': and back to all receipts');
  s = await go('m1:pl'); ok(s.view === 'viewM1' && s.cur === 'm1:pl' && s.tabs === 'm1:pl*,f:prof', role + ': «سود و زیان» has two tabs');
  s = await go('f:prof'); ok(s.view === 'viewFin' && s.cur === 'm1:pl' && s.tabs === 'm1:pl,f:prof*', role + ': tab «سود هر بیمار و پزشک»');
  s = await go('m1:debt'); ok(s.view === 'viewM1' && s.tabs === '' && s.cur === 'm1:debt', role + ': an ordinary page again has no tabs');
  s = await go('x:auto'); ok(s.view === 'viewDm6' && s.tabs === '', role + ': «خلاصه‌ی روز» has no tabs');
  await pg.context().close() }
ok(E.length === 0, 'no page errors' + (E.length ? ': ' + E.join(' | ') : ''));
console.log(bad ? 'FAILED ' + bad : 'ALL OK'); process.exit(bad ? 1 : 0);
