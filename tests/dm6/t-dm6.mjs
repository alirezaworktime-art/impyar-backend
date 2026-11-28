// t-dm6: درخواست و تأیید پرداخت، تنخواه، تحویل صندوق با نفر دوم، بایگانی مدارک — and the patients' money is not touched.
// WORKER=<dm6 bundle or later> node t-dm6.mjs [shots dir]
import fs from 'node:fs';
const { h, W, PW, login, mk, pay, sid, day, pays } = await import('../dm5/lib.mjs');
const shots = process.argv[2]; if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++ };
await h.call('manager', 'userSave', { u: { name: 'حسابدار', role: 'accountant', pw: 'tacc1xxxxx' } }); PW.accountant = 'tacc1xxxxx';
const D = (role, body) => h.call(role, 'dm6', body), T = day(0);
const books = async () => { await h.call('accountant', 'finSync', {}); const m = await h.call('manager', 'm1Rep', { from: day(-1), to: day(1) }), c = await h.call('manager', 'cashDay', { day: T }), tr = await h.call('accountant', 'finTrial', { from: day(-400), to: day(1) });
  const acc = k => { const r = tr.rows.find(x => x.acc === k) || { dr: 0, cr: 0, odr: 0, ocr: 0 }; return r.dr + r.odr - r.cr - r.ocr }; return { rcv: m.rcv.total, debt: m.debt.total, exp: m.exp.total, cashIn: c.cashIn, cashOut: c.cashOut, expected: c.expected, bal: tr.rows.reduce((a, r) => a + r.dr + r.odr - r.cr - r.ocr, 0), a1101: acc('1101'), a1102: acc('1102'), a1106: acc('1106') } };
// patients' money first
const p1 = await mk('بیمار الف'), p2 = await mk('بیمار ب'); await pay(p1, 26000000); await pay(p2, 10000000);
const B0 = await books(); ok(B0.rcv === 36e6 && B0.expected === 36e6 && B0.bal === 0, 'start: received 36,000,000, drawer 36,000,000, books balanced');
// ---- 1. payment requests
let r = await D('doctor', { op: 'load' }); ok(!r.ok, 'the plan doctor has no access');
r = await D('staff', { op: 'reqNew', title: 'خرید گاز استریل', amount: '۱٬۲۰۰٬۰۰۰', cat: 'supply', payee: 'داروخانه', sendId: 's1' }); const rid = r.id; ok(r.ok && rid, 'reception asks for a payment');
ok((await D('staff', { op: 'reqNew', title: 'خرید گاز استریل', amount: 1200000, sendId: 's1' })).id === rid, 'the same send twice is one request');
ok(!(await D('staff', { op: 'reqNew', title: 'x', amount: 5 })).ok && !(await D('staff', { op: 'reqNew', title: 'بدون مبلغ', amount: 0 })).ok, 'a request needs a title and an amount');
ok(!(await D('staff', { op: 'reqDec', rid, ok: 1 })).ok && !(await D('accountant', { op: 'reqDec', rid, ok: 1 })).ok, 'only the manager approves');
ok(!(await D('accountant', { op: 'reqPay', rid, pay: 'cash' })).ok, 'not paid before approval');
ok((await books()).exp === B0.exp, 'an open request is not an expense');
ok((await D('consultant', { op: 'load' })).reqs.length === 0 && (await D('staff', { op: 'load' })).reqs.length === 1 && (await D('manager', { op: 'load' })).n.open === 1, 'each cartable sees its own requests; the manager sees all');
r = await D('manager', { op: 'reqDec', rid, ok: 1 }); ok(r.ok && r.st === 'ok' && !(await D('manager', { op: 'reqDec', rid, ok: 0, note: 'دوباره' })).ok, 'approved once');
ok(!(await D('staff', { op: 'reqPay', rid, pay: 'cash' })).ok && !(await D('accountant', { op: 'reqPay', rid, pay: '' })).ok, 'reception cannot pay; a method is needed');
r = await D('accountant', { op: 'reqPay', rid, pay: 'cash' }); const B1 = await books();
ok(r.ok && B1.exp === B0.exp + 1.2e6 && B1.cashOut === B0.cashOut + 1.2e6 && B1.expected === B0.expected - 1.2e6 && B1.bal === 0, 'paid in cash → one expense of 1,200,000, the drawer goes down by it, books balanced');
r = await D('accountant', { op: 'reqPay', rid, pay: 'cash' }); ok(r.ok && r.dup && (await books()).exp === B1.exp && h.sql("select count(*) n from exp where id like 'dm6r-%'")[0].n === 1, 'paying twice does not add a second expense');
const r2 = (await D('consultant', { op: 'reqNew', title: 'هدیه‌ی معرف', amount: 500000 })).id; ok(!(await D('manager', { op: 'reqDec', rid: r2, ok: 0 })).ok && (await D('manager', { op: 'reqDec', rid: r2, ok: 0, note: 'لازم نیست' })).ok, 'rejecting needs a reason');
const r3 = (await D('inventory', { op: 'reqNew', title: 'خرید قفسه', amount: 900000 })).id; ok(!(await D('staff', { op: 'reqCancel', rid: r3 })).ok && (await D('inventory', { op: 'reqCancel', rid: r3 })).ok && !(await D('manager', { op: 'reqDec', rid: r3, ok: 1 })).ok, 'the asker cancels an open request; a cancelled one cannot be approved');
ok((await books()).exp === B1.exp, 'rejected / cancelled requests are not expenses');
// ---- 2. petty cash
ok(!(await D('staff', { op: 'pettyGive', amount: 2e6 })).ok && !(await D('staff', { op: 'pettySpend', amount: 1000, note: 'چای و قند' })).ok, 'reception cannot charge the float; nothing can be spent from an empty float');
r = await D('manager', { op: 'pettyGive', amount: 2000000, src: 'cash', holder: 'خانم نمونه', sendId: 'g1' }); await D('manager', { op: 'pettyGive', amount: 2000000, src: 'cash', sendId: 'g1' }); const gid = r.id; let B2 = await books();
ok(r.ok && B2.expected === B1.expected - 2e6 && B2.exp === B1.exp && B2.rcv === B1.rcv && B2.a1102 === 2e6 && B2.bal === 0, 'float 2,000,000 from the drawer: drawer −2,000,000, no expense, account 1102 = 2,000,000 (sent twice = once)');
r = await D('staff', { op: 'pettySpend', amount: 300000, cat: 'supply', note: 'آب معدنی و دستمال' }); let B3 = await books();
ok(r.ok && B3.exp === B2.exp + 3e5 && B3.expected === B2.expected && B3.a1102 === 1.7e6 && B3.bal === 0 && (await D('staff', { op: 'load' })).petty.bal === 1.7e6, 'spend 300,000 from the float: expense +300,000, drawer unchanged, float 1,700,000');
ok(!(await D('staff', { op: 'pettySpend', amount: 1800000, note: 'بیشتر از موجودی' })).ok && !(await D('manager', { op: 'pettyBack', amount: 1800000 })).ok, 'cannot spend or return more than the float holds');
ok(!(await D('manager', { op: 'pettyDel', pid: gid })).ok, 'a charge that was spent from cannot be deleted');
r = await D('accountant', { op: 'pettyBack', amount: 700000, src: 'cash' }); let B4 = await books(); ok(r.ok && B4.expected === B3.expected + 7e5 && B4.a1102 === 1e6 && B4.exp === B3.exp && B4.bal === 0, 'return 700,000 to the drawer: drawer +700,000, float 1,000,000');
const r4 = (await D('staff', { op: 'reqNew', title: 'تعمیر شیر آب', amount: 400000, cat: 'equip' })).id; await D('manager', { op: 'reqDec', rid: r4, ok: 1 });
ok(!(await D('manager', { op: 'reqPay', rid: (await D('staff', { op: 'reqNew', title: 'خرید بزرگ', amount: 5e6 }).then(async x => { await D('manager', { op: 'reqDec', rid: x.id, ok: 1 }); return x })).id, pay: 'petty' })).ok, 'a request larger than the float is not paid from it');
r = await D('manager', { op: 'reqPay', rid: r4, pay: 'petty' }); let B5 = await books(); ok(r.ok && B5.exp === B4.exp + 4e5 && B5.expected === B4.expected && B5.a1102 === 6e5 && B5.bal === 0, 'a request paid from the float: expense +400,000, drawer unchanged, float 600,000');
r = await D('manager', { op: 'pettyGive', amount: 1000000, src: 'bank' }); let B6 = await books(); ok(r.ok && B6.expected === B5.expected && B6.a1102 === 1.6e6 && B6.a1101 === B5.a1101 && B6.bal === 0, 'float charged from the bank does not touch the drawer');
ok((await D('manager', { op: 'pettyDel', pid: r.id })).ok && (await books()).a1102 === 6e5, 'an unspent charge can be deleted; the books follow');
// ---- 3. cash hand-over with a second person (the accountant closes the day; the manager cannot — as before)
ok(!(await h.call('manager', 'cashClose', { day: T, counted: '0' })).ok, 'the manager still cannot close the cash day (reports only)');
r = await h.call('accountant', 'cashClose', { day: T, counted: String(B6.expected), note: 'شمردم', by: 'حسابدار' }); let L = await D('manager', { op: 'load' });
ok(r.ok && r.diff === 0 && L.hands.length === 1 && L.hands[0].st === 'wait' && L.hands[0].counted === B6.expected && L.hands[0].expected === B6.expected && L.n.hand === 1, 'closing the cash day opens a hand-over (counted = expected = ' + B6.expected + ')');
ok(!(await D('accountant', { op: 'handOk', day: T, ok: 1 })).ok && !(await D('staff', { op: 'handOk', day: T, ok: 1 })).ok, 'the person who closed it (and reception) cannot confirm');
ok(!(await D('manager', { op: 'handOk', day: T, ok: 0 })).ok, 'refusing needs a reason');
r = await D('manager', { op: 'handOk', day: T, ok: 1 }); ok(r.ok && (await D('accountant', { op: 'load' })).hands[0].st === 'ok' && !(await D('manager', { op: 'handOk', day: T, ok: 1 })).ok, 'the manager (second person) confirms once');
r = await h.call('accountant', 'cashClose', { day: T, counted: String(B6.expected - 50000), by: 'حسابدار' }); L = await D('manager', { op: 'load' }); ok(r.ok && r.diff === -50000 && L.hands[0].st === 'wait' && L.hands[0].diff === -50000, 'closing again asks for a new confirmation, with the shortage');
ok((await D('manager', { op: 'handOk', day: T, ok: 0, note: 'پنجاه هزار کم است' })).ok, 'the manager refuses the short hand-over');
// ---- 4. document archive
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
r = await D('staff', { op: 'docAdd', title: 'فاکتور گاز استریل', kind: 'buy', amount: 1200000, file: { mime: 'image/png', data: png, thumb: 'data:image/png;base64,' + png } }); const did = r.id;
ok(r.ok && !(await D('staff', { op: 'docAdd', title: 'بد', file: { mime: 'text/html', data: png } })).ok && !(await D('staff', { op: 'docAdd', title: 'بدون فایل', file: { mime: 'image/png', data: '' } })).ok, 'a photo is archived; other file types and empty files are refused');
ok((await D('manager', { op: 'load' })).docs.length === 1 && (await D('consultant', { op: 'load' })).docs.length === 0 && (await D('accountant', { op: 'docGet', did })).file.data === png && !(await D('consultant', { op: 'docGet', did })).ok, 'manager and accountant see every document; another cartable does not');
ok(!(await D('staff', { op: 'docDel', did })).ok && (await D('accountant', { op: 'docDel', did })).ok && (await D('manager', { op: 'load' })).docs.length === 0, 'only manager / accountant delete a document');
// ---- 5. the patients' money is exactly as before
const B9 = await books(); ok(B9.rcv === B0.rcv && B9.debt === B0.debt && B9.cashIn === B0.cashIn && B9.a1106 === B0.a1106 && h.sql("select coalesce(sum(amount),0) s from pays where st='ok'")[0].s === 36e6, 'patients: received, debts and account 1106 unchanged');
ok(B9.exp === 1.2e6 + 3e5 + 4e5 && h.sql("select count(*) n from exp where del=0")[0].n === 3, 'expenses = the three payments made (1,900,000)');
// ---- 6. the page
const E = []; const mg = await login('manager'); mg.on('pageerror', e => E.push('manager: ' + e.message)); await W(1000); await mg.click('#tiles [data-tile="m1"]'); await W(1200);
for (const k of ['x:req', 'x:petty', 'x:hand', 'x:doc']) { await mg.evaluate(k => document.querySelector('#dm4Nav [data-dm4="' + k + '"]').click(), k); await W(1100);
  const s = await mg.evaluate(() => ({ vis: !document.getElementById('viewDm6').hidden, nav: document.getElementById('dm4Nav').parentNode.id, cur: (document.querySelector('#dm4Nav .fnb[aria-current="true"]') || {}).dataset.dm4, h2: document.querySelector('#dm6Root h2').textContent, tx: document.getElementById('dm6Root').innerText, bad: /undefined|NaN|\bpetty\b|\[object/.test(document.getElementById('dm6Root').innerText) }));
  ok(s.vis && s.nav === 'viewDm6' && s.cur === k && !s.bad, 'manager: «' + s.h2 + '» opens inside «مالی»'); if (shots) await mg.screenshot({ path: `${shots}/mgr-${k.slice(2)}.png` });
  if (k === 'x:req') ok(/خرید گاز استریل/.test(s.tx) && /پرداخت شد/.test(s.tx) && /رد شد/.test(s.tx) && /لغو شد/.test(s.tx), 'manager: the list shows the requests and their states');
  if (k === 'x:petty') ok(/۶۰۰٬۰۰۰/.test(s.tx) && /آب معدنی/.test(s.tx) && /شارژ تنخواه/.test(s.tx), 'manager: float 600,000 and its movements');
  if (k === 'x:hand') ok(/پذیرفته نشد/.test(s.tx) && /پنجاه هزار کم است/.test(s.tx), 'manager: the hand-over and its result') }
ok(/\(۱\)/.test(await mg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="x:req"]').textContent)), 'manager: the menu shows how many requests wait (1)');
await mg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="acc"]').click()); await W(1500); const acc = await mg.evaluate(() => document.getElementById('viewAcc').innerText); ok(!/\bpetty\b|undefined/.test(acc) && /تنخواه/.test(acc), '«صندوق روزانه و هزینه‌ها» names the float in Persian'); if (shots) await mg.screenshot({ path: `${shots}/mgr-acc.png`, fullPage: true });
await mg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="m1:pl"]').click()); await W(1200); ok(!/\bpetty\b|undefined/.test(await mg.evaluate(() => document.getElementById('viewM1').innerText)), '«سود و زیان» shows no raw code');
const ac = await login('accountant'); ac.on('pageerror', e => E.push('accountant: ' + e.message)); await W(1000); await ac.click('#tiles [data-tile="m1"]'); await W(1200); await ac.evaluate(() => document.querySelector('#dm4Nav [data-dm4="acc"]').click()); await W(1800);
{ const s = await ac.evaluate(() => ({ vis: !document.getElementById('viewAcc').hidden, nav: document.getElementById('dm4Nav').parentNode.id, close: !!document.getElementById('acClose'), tx: document.getElementById('viewAcc').innerText })); ok(s.vis && s.nav === 'viewAcc' && s.close && !/undefined|خطا|ممکن نیست/.test(s.tx), 'accountant: «صندوق روزانه و هزینه‌ها» opens with the «بستن صندوق» button'); if (shots) await ac.screenshot({ path: `${shots}/acc-cash.png`, fullPage: true });
  await ac.fill('#ac_cnt', String(B6.expected)); await ac.click('#acClose'); await W(600); await ac.evaluate(() => { const b = [...document.querySelectorAll('#uxAskSh button')].find(x => /بله/.test(x.textContent)); if (b) b.click() }); await W(1800); const hh = h.sql('select st, counted, diff from dm6_hand')[0]; ok(hh && hh.st === 'wait' && hh.diff === 0, 'accountant: closing from the page opens the hand-over again ' + JSON.stringify(hh)) }
const st = await login('staff'); st.on('pageerror', e => E.push('staff: ' + e.message)); await W(1000);
ok(await st.evaluate(() => !!document.querySelector('#tiles [data-tile="dm6"]') && /تنخواه و درخواست پرداخت/.test(document.querySelector('#tiles [data-tile="dm6"]').innerText)), 'reception has the «تنخواه و درخواست پرداخت» tile');
await st.click('#tiles [data-tile="dm6"]'); await W(1300); await st.fill('#dm6r_t', 'خرید کاغذ A4'); await st.fill('#dm6r_a', '250000'); await st.click('#dm6rGo'); await W(1500);
ok(h.sql("select count(*) n from dm6_req where title='خرید کاغذ A4' and amount=250000 and role='staff' and st='open'")[0].n === 1 && /خرید کاغذ A4/.test(await st.evaluate(() => document.getElementById('dm6Root').innerText)), 'reception: a request typed in the page is saved and listed');
await st.evaluate(() => document.querySelector('[data-dm6sec="petty"]').click()); await W(400); await st.fill('#dm6s_a', '100000'); await st.fill('#dm6s_n', 'قند و چای'); await st.click('#dm6sGo'); await W(1500);
ok(h.sql("select count(*) n from exp where pay='petty' and amount=100000 and del=0")[0].n === 1 && /۵۰۰٬۰۰۰/.test(await st.evaluate(() => document.querySelector('#dm6Root .kpis').innerText)) && !(await st.evaluate(() => !!document.querySelector('[data-dm6g]'))), 'reception: spends 100,000 from the float (500,000 left), cannot charge it'); if (shots) await st.screenshot({ path: `${shots}/staff-petty.png` });
const cn = await login('consultant'); cn.on('pageerror', e => E.push('consultant: ' + e.message)); await W(800); await cn.evaluate(() => goTile('dm6')); await W(1200); ok(await cn.evaluate(() => !document.getElementById('viewDm6').hidden && !document.querySelector('[data-dm6sec="petty"]') && !!document.querySelector('[data-dm6sec="doc"]')), 'consultant: requests and documents, no float');
const dc = await login('doctor'); await W(800); ok(await dc.evaluate(() => !document.querySelector('#tiles [data-tile="dm6"]')), 'plan doctor: no new tile');
ok(E.length === 0, 'no page errors ' + JSON.stringify(E));
console.log(bad ? 'FAILED ' + bad : 'ALL OK'); await h.stop(); process.exit(bad ? 1 : 0);
