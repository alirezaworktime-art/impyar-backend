// t-dm4 (dm6 edition: + «کنترل و تأیید», the accountant has «صندوق روزانه و هزینه‌ها»): one «مالی» section. WORKER=<dm4 bundle> node t-dm4.mjs [shots dir]
const { h, b, W, PW, login } = await import(process.env.EX || '../ex.mjs');
import fs from 'node:fs';
const shots = process.argv[2]; if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++ };
await h.call('manager', 'userSave', { u: { name: 'حسابدار', role: 'accountant', pw: 'tacc1xxxxx' } }); PW.accountant = 'tacc1xxxxx';
const st = pg => pg.evaluate(() => { const vis = id => { const e = document.getElementById(id); return !!e && !e.hidden };
  const N = document.getElementById('dm4Nav'); return { view: ['viewM1', 'viewDr', 'viewFin', 'viewAcc', 'viewDm6'].filter(vis).join(','), nav: !!N && !!N.offsetParent, navIn: N && N.parentNode ? N.parentNode.id : '',
    cur: N ? [...N.querySelectorAll('.fnb[aria-current="true"]')].map(x => x.dataset.dm4).join(',') : '', sec: FIN.sec, m1: M1.sec, h2: [...document.querySelectorAll('#finMain h2')].map(x => x.textContent.trim()).join('|'),
    tiles: [...document.querySelectorAll('#tiles .htile')].map(x => x.dataset.tile).join(','), tcur: [...document.querySelectorAll('#tiles .htile[aria-current="true"]')].map(x => x.dataset.tile).join(','),
    keys: N ? [...N.querySelectorAll('[data-dm4]')].map(x => x.dataset.dm4).join(',') : '', ttl: (document.querySelector('.appbar h1,.appbar .ttl,#appTtl') || {}).textContent || '',
    empty: [...document.querySelectorAll('#finB .empty')].map(x => x.textContent.trim()).join('|') } });
const WANT = { manager: 'q,m1,dash,inv,users,cal,pros,set,lb,arch,lev,dm8', accountant: 'm1,inv,arch,dm8' };
const VIEW = k => k.startsWith('m1:') ? 'viewM1' : k.startsWith('x:') ? 'viewDm6' : k === 'dr' ? 'viewDr' : k === 'acc' ? 'viewAcc' : 'viewFin';
for (const role of ['manager', 'accountant']) { const pg = await login(role); const E = []; pg.on('pageerror', e => E.push(e.message.slice(0, 120))); pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) E.push('console: ' + m.text().slice(0, 120)) }); await W(1200);
  let s = await st(pg); ok(s.tiles === WANT[role], role + ': tiles = ' + s.tiles);
  await pg.click('#tiles [data-tile="m1"]'); await W(900); s = await st(pg);
  ok(s.view === 'viewM1' && s.nav && s.navIn === 'viewM1' && s.cur === 'm1:rcv' && s.tcur === 'm1', role + ': «مالی» opens the summary with the menu ' + JSON.stringify([s.view, s.navIn, s.cur, s.tcur]));
  ok(!(await pg.evaluate(() => { const e = document.querySelector('.m1links'); return e && e.offsetParent })), role + ': old shortcut buttons hidden');
  const keys = s.keys.split(','); ok(role === 'manager' ? ['acc', 'm43'].every(k => keys.includes(k)) && !keys.includes('dr') /* dm9: a tab of «سهم پزشکان» */ : keys.includes('acc') && !['dr', 'm43'].some(k => keys.includes(k)), role + ': manager-only items ' + (role === 'manager' ? 'present' : 'absent (the accountant has «صندوق روزانه و هزینه‌ها» since dm6)'));
  ok(keys.length === new Set(keys).size && keys.length === (role === 'manager' ? 34 : 33), role + ': menu items ' + keys.length);
  if (shots) await pg.screenshot({ path: `${shots}/${role}-m1.png` });
  for (const k of keys) { if (k === 'm43') continue; const E0 = E.length;
    await pg.evaluate(k => { const b = document.querySelector('#dm4Nav [data-dm4="' + k + '"]'); const d = b.closest('details'); if (d) d.open = true; b.click() }, k); await W(k.startsWith('f:') || k === 'chq7' ? 900 : 700); s = await st(pg);
    ok(s.view === VIEW(k) && s.nav && s.navIn === VIEW(k) && s.cur === k && s.tcur === 'm1' && E.length === E0 && !/خطا|مجاز نیست|دسترسی/.test(s.empty), `${role}: ${k} → ${s.view} cur=${s.cur} tile=${s.tcur}${s.h2 ? ' «' + s.h2 + '»' : ''}${s.empty ? ' [' + s.empty.slice(0, 60) + ']' : ''}${E.length > E0 ? ' ERR ' + E.slice(E0).join(' ; ') : ''}`);
    if (shots && ['f:inv', 'acc', 'dr', 'f:xform', 'f:bank'].includes(k)) await pg.screenshot({ path: `${shots}/${role}-${k.replace(':', '_')}.png` }) }
  if (role === 'manager') { await pg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="m43"]').click()); await W(900);
    ok((await pg.evaluate(() => [...document.querySelectorAll('.sheet:not([hidden]),dialog[open],.modal:not([hidden])')].length + (/تعرفه/.test(document.body.innerText) ? 1 : 0))) > 0, 'manager: «تعرفه و سهم پزشکان» opens'); await pg.keyboard.press('Escape'); await W(300) }
  // old in-page paths still work: the m1 cards switch the section and the menu follows
  await pg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="m1:rcv"]').click()); await W(800);
  await pg.evaluate(() => { const c = document.querySelector('[data-m1sec="debt"]'); if (c) c.click() }); await W(400); s = await st(pg); ok(s.cur === 'm1:debt', role + ': card «بدهی» → menu follows (' + s.cur + ')');
  // other tiles: the menu is gone, the view is normal
  await pg.click('#tiles [data-tile="inv"]'); await W(900); s = await st(pg); ok(!s.nav && s.view === '' && s.tcur === 'inv', role + ': other tile → no finance menu ' + JSON.stringify([s.view, s.tcur]));
  // reload keeps working (saved tile = a hidden old tile)
  await pg.evaluate(() => document.querySelector('#tiles [data-tile="m1"]').click()); await W(700); await pg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="f:rcv"]').click()); await W(900);
  await pg.reload({ waitUntil: 'load' }); await W(2500); s = await st(pg); ok(s.tiles === WANT[role], role + ': after reload the tiles are the same');
  await pg.click('#tiles [data-tile="m1"]'); await W(900); s = await st(pg); ok(s.view === 'viewM1' && s.nav && s.tcur === 'm1', role + ': after reload «مالی» opens with the menu ' + JSON.stringify([s.view, s.cur]));
  // phone width
  await pg.setViewportSize({ width: 390, height: 800 }); await W(500);
  const ph = await pg.evaluate(() => { const N = document.getElementById('dm4Nav'), bd = N.querySelector('.dm4bd'), tg = N.querySelector('.dm4tg'); return { tg: !!tg.offsetParent, bd: !!bd.offsetParent, sw: document.documentElement.scrollWidth, w: innerWidth } });
  ok(ph.tg && !ph.bd && ph.sw <= ph.w + 2, role + ': phone → menu folded under one button, no sideways scroll ' + JSON.stringify(ph));
  await pg.click('#dm4Nav .dm4tg'); await W(300); ok(await pg.evaluate(() => !!document.querySelector('#dm4Nav .dm4bd').offsetParent), role + ': phone → button opens the menu');
  if (shots) await pg.screenshot({ path: `${shots}/${role}-phone.png` });
  await pg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="f:inv"]').click()); await W(900); s = await st(pg); ok(s.cur === 'f:inv' && !(await pg.evaluate(() => !!document.querySelector('#dm4Nav .dm4bd').offsetParent)), role + ': phone → choosing closes the menu');
  ok(E.length === 0, role + ': no page errors ' + JSON.stringify(E)); await pg.context().close() }
// other roles are untouched
for (const role of ['staff', 'consultant']) { const pg = await login(role); await W(800); const s = await st(pg); ok(!s.nav && !s.keys, role + ': no finance menu'); await pg.context().close() }
console.log(bad ? 'FAILED ' + bad : 'ALL OK'); await h.stop(); process.exit(bad ? 1 : 0);
