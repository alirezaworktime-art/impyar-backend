// t-dm8: automations — reminders, recurring expenses, low-stock purchase request, the day's digest — and no amount is touched by them.
// WORKER=<dm8 bundle> node t-dm8.mjs [shots dir]
import fs from 'node:fs';
const { h, W, PW, login, mk, pay, sid, day, tasks } = await import('../dm5/lib.mjs');
const shots = process.argv[2]; if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++ };
await h.call('manager', 'userSave', { u: { name: 'حسابدار', role: 'accountant', pw: 'tacc1xxxxx' } }); PW.accountant = 'tacc1xxxxx';
const D = (role, body) => h.call(role, 'dm6', body), T = day(0), ago = n => new Date(Date.now() - n * 864e5).toISOString();
const books = async () => { await h.call('accountant', 'finSync', {}); const m = await h.call('manager', 'm1Rep', { from: day(-400), to: day(1) }), c = await h.call('manager', 'cashDay', { day: T }), tr = await h.call('accountant', 'finTrial', { from: day(-400), to: day(1) });
  const acc = k => { const r = tr.rows.find(x => x.acc === k) || { dr: 0, cr: 0, odr: 0, ocr: 0 }; return r.dr + r.odr - r.cr - r.ocr }; return { rcv: m.rcv.total, wait: m.rcv.wait, debt: m.debt.total, exp: m.exp.total, expected: c.expected, bal: tr.rows.reduce((a, r) => a + r.dr + r.odr - r.cr - r.ocr, 0), a1101: acc('1101'), a1106: acc('1106') } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const money = () => JSON.stringify([h.sql("select count(*) n, coalesce(sum(amount),0) s from pays where st<>'del'")[0], h.sql('select count(*) n, coalesce(sum(total),0) s from plans')[0], h.sql('select count(*) n, coalesce(sum(amount),0) s from exp where del=0')[0], h.sql('select count(*) n, coalesce(sum(amount),0) s from refunds')[0]]);
const p1 = await mk('بیمار الف'), p2 = await mk('بیمار ب'), p3 = await mk('بیمار ج'); await pay(p1, 26000000); await pay(p2, 10000000); await pay(p3, 5000000);
const B0 = await books(), M0 = money(); ok(B0.rcv === 41e6 && B0.bal === 0, 'start: received 41,000,000, books balanced');
// ---- access
ok(!(await D('staff', { op: 'auto' })).ok && !(await D('consultant', { op: 'auto' })).ok && !(await D('doctor', { op: 'auto' })).ok, 'reminders and the digest are for the manager and the accountant only');
let a = await D('manager', { op: 'auto' }); ok(a.ok && a.n === 0 && a.rec.length === 0, 'a fresh clinic has no reminder');
// ---- the digest = the finance reports
{ const m = await h.call('manager', 'm1Rep', { from: T, to: T }), c = await h.call('manager', 'cashDay', { day: T }), g = a.dg;
  ok(g.rcv === m.rcv.total && g.exp === m.exp.total && g.debt === m.debt.total && g.debtN === m.debt.n && g.cash.expected === c.expected && g.rcv === 41e6, 'digest: received, expenses, debts and the drawer equal «مالی» and «صندوق روزانه» (' + g.rcv + ', debt ' + g.debt + ')');
  ok(g.queue && typeof g.late === 'number' && Array.isArray(g.apToday) && Array.isArray(g.apNext), 'digest: appointments, follow-ups and queues are there'); }
ok(money() === M0 && same(await books(), B0), 'looking at the digest changes no amount');
// ---- recurring expenses
ok(!(await D('accountant', { op: 'recSave', title: 'اجاره', amount: 1 })).ok && !(await D('manager', { op: 'recSave', title: 'x', amount: 5 })).ok && !(await D('manager', { op: 'recSave', title: 'بدون مبلغ', amount: 0 })).ok, 'only the manager defines one; it needs a title and an amount');
let r = await D('manager', { op: 'recSave', title: 'اجاره‌ی کلینیک', amount: '۳۰٬۰۰۰٬۰۰۰', cat: 'rent', dom: 1, payee: 'مالک', now: 1, sendId: 'r1' }); const rc = r.id;
ok(r.ok && (await D('manager', { op: 'recSave', title: 'اجاره‌ی کلینیک', amount: 30000000, dom: 1, now: 1, sendId: 'r1' })).id === rc && h.sql('select count(*) n from dm8_rec')[0].n === 1, 'the same send twice is one rule');
const recReq = () => h.sql("select id, amount, st, cat, title, role from dm6_req where id like 'rec-%' order by at");
let Q = recReq(); ok(Q.length === 1 && Q[0].amount === 30e6 && Q[0].st === 'open' && Q[0].cat === 'rent' && Q[0].role === 'auto' && /اجاره‌ی کلینیک — /.test(Q[0].title), '«از همین ماه»: this month\'s request is opened at once (' + Q[0].title + ')');
await D('manager', { op: 'auto' }); await D('accountant', { op: 'auto' }); await D('manager', { op: 'load' }); ok(recReq().length === 1, 'running the automation again does not open a second request for the same month');
ok(same(await books(), B0) && money() === M0, 'an automatic request is not an expense');
r = await D('manager', { op: 'recSave', title: 'شارژ ساختمان', amount: 2000000, cat: 'bills', dom: 29, sendId: 'r2' }); const rc2 = r.id; ok(r.ok && recReq().length === 1, 'a rule whose day has not come opens nothing yet');
r = await D('manager', { op: 'recSave', title: 'اینترنت', amount: 800000, cat: 'bills', dom: 1, sendId: 'r3' }); const rc3 = r.id; await D('manager', { op: 'auto' }); ok(recReq().length === 1 && h.sql(`select last from dm8_rec where id='${rc3}'`)[0].last !== '', 'a rule made after its day starts from next month');
h.sql(`update dm8_rec set last='1300-01' where id in ('${rc}','${rc3}')`); await D('manager', { op: 'auto' }); Q = recReq();
ok(Q.length === 2 && Q.filter(x => x.amount === 800000).length === 1, 'a new month: one request per due rule (the one already opened for this month is not repeated)');
await D('manager', { op: 'recSave', id: rc3, title: 'اینترنت', amount: 900000, cat: 'bills', dom: 1, act: 0 }); h.sql(`delete from dm6_req where id like 'rec-${rc3}-%'`); h.sql(`update dm8_rec set last='1300-01' where id='${rc3}'`); await D('manager', { op: 'auto' });
ok(recReq().length === 1 && h.sql(`select amount, act from dm8_rec where id='${rc3}'`)[0].amount === 900000, 'a stopped rule opens nothing; editing keeps it');
const rid = Q.find(x => x.amount === 30e6).id; ok((await D('manager', { op: 'reqDec', rid, ok: 1 })).ok && (await D('accountant', { op: 'reqPay', rid, pay: 'bank' })).ok, 'the manager approves and the accountant pays the rent');
const B1 = await books(); ok(B1.exp === B0.exp + 30e6 && B1.rcv === B0.rcv && B1.debt === B0.debt && B1.a1106 === B0.a1106 && B1.bal === 0 && h.sql("select count(*) n from exp where del=0")[0].n === 1, 'paid → exactly one expense of 30,000,000; patients\' money unchanged; books balanced');
await D('manager', { op: 'auto' }); ok(recReq().length === 1 && h.sql("select count(*) n from exp where del=0")[0].n === 1, 'a paid month is not opened again');
ok(!(await D('accountant', { op: 'recDel', id: rc2 })).ok && (await D('manager', { op: 'recDel', id: rc2 })).ok && h.sql('select count(*) n from dm8_rec')[0].n === 2, 'the manager deletes a rule');
// ---- inventory: under the minimum → one purchase request
h.sql(`insert into inv_items (id,k,kind,b,sys,d,l,name,unit,min,qty,upd,act) values ('it1','t-1','other','','','','','گاز استریل','بسته',5,2,'${ago(0)}',1),('it2','t-2','other','','','','','دستکش','جعبه',5,9,'${ago(0)}',1),('it3','t-3','other','','','','','کالای بدون گردش','عدد',5,0,'${ago(0)}',1)`);
h.sql(`insert into inv_moves (id,item,delta,qty,type,at,by,note,ref,refName) values ('m1','it1',-3,2,'use','${ago(0)}','انبار','','',''),('m2','it2',-1,9,'use','${ago(0)}','انبار','','','')`);
a = await D('manager', { op: 'auto' }); const invReq = () => h.sql("select id, amount, st, title, note from dm6_req where id like 'inv-%'"); let I = invReq();
ok(a.low.length === 1 && a.low[0].name === 'گاز استریل' && I.length === 1 && I[0].amount === 0 && I[0].st === 'open' && /گاز استریل/.test(I[0].note), 'an item at/below its minimum (with movements) opens one purchase request, amount not set');
await D('manager', { op: 'auto' }); await D('accountant', { op: 'auto' }); ok(invReq().length === 1, 'no second purchase request while one is open');
ok(!(await D('manager', { op: 'reqDec', rid: I[0].id, ok: 1 })).ok, 'a request without an amount cannot be approved');
ok(!(await D('staff', { op: 'reqAmt', rid: I[0].id, amount: 5 })).ok && !(await D('accountant', { op: 'reqAmt', rid: I[0].id, amount: 0 })).ok && (await D('accountant', { op: 'reqAmt', rid: I[0].id, amount: '۱٬۵۰۰٬۰۰۰' })).ok && !(await D('accountant', { op: 'reqAmt', rid: I[0].id, amount: 99 })).ok && invReq()[0].amount === 1500000, 'the accountant sets the amount once');
ok(!(await D('manager', { op: 'reqAmt', rid, amount: 5 })).ok && h.sql(`select amount from dm6_req where id='${rid}'`)[0].amount === 30e6, 'the amount of an ordinary request cannot be changed this way');
ok((await D('manager', { op: 'reqDec', rid: I[0].id, ok: 0, note: 'هنوز لازم نیست' })).ok, 'the manager rejects it'); await D('manager', { op: 'auto' }); ok(invReq().length === 1, 'a rejected purchase request is not reopened for three days');
h.sql(`update dm6_req set at='${ago(5)}', id='inv-old' where id='${I[0].id}'`); await D('manager', { op: 'auto' }); ok(invReq().length === 2, 'after three days, still under the minimum → a new request');
h.sql("update inv_items set qty=20 where id='it1'"); h.sql("update dm6_req set st='cancel' where id like 'inv-%'"); h.sql(`update dm6_req set at='${ago(9)}', id='inv-old2' where id like 'inv-%' and id<>'inv-old'`); h.sql(`update dm6_req set at='${ago(9)}' where id='inv-old'`); a = await D('manager', { op: 'auto' }); ok(a.low.length === 0 && invReq().length === 2, 'stock back above the minimum → nothing more');
// ---- idle debts → the «collect» task
const coll = id => tasks(id).filter(t => t.kind === 'collect');
a = await D('manager', { op: 'auto' }); ok(a.idle.length === 0, 'a debt with a payment in the last 30 days is not idle');
h.sql(`update pays set at='${ago(40)}' where plan='${p2}'`); h.sql(`update tasks set created='${ago(40)}' where plan='${p2}'`); const c0 = coll(p2).filter(t => !t.done).length;
a = await D('manager', { op: 'auto' }); const row = a.idle.find(x => x.id === p2), fx = await h.call('manager', 'm1Rep', { from: T, to: T });
ok(a.idle.length === 1 && row && row.days >= 39 && row.rest === (fx.debt.rows.find(x => x.id === p2) || {}).rest && row.phone === undefined, 'a debt with no payment for 40 days is listed with the same balance as «بدهی بیماران» (' + (row && row.rest) + '), no phone');
ok(coll(p2).filter(t => !t.done).length === 1, 'one open «پیگیری وصول» task for reception (was ' + c0 + ')');
await D('manager', { op: 'auto' }); await D('accountant', { op: 'auto' }); ok(coll(p2).filter(t => !t.done).length === 1 && coll(p2).length <= 1 + (c0 ? 0 : 0) + coll(p2).filter(t => t.done).length, 'not opened twice');
h.sql(`update tasks set done=1, doneAt='${ago(0)}' where plan='${p2}' and kind='collect'`); const n1 = coll(p2).length; await D('manager', { op: 'auto' }); ok(coll(p2).length === n1, 'after reception did it, it is not reopened within 30 days');
ok(coll(p1).length === 0, 'a patient who owes nothing gets no task');
// ---- cheques near their date
const cq = async (id, due, no) => h.call('consultant', 'payAdd', { id, pay: { kind: 'chq', amount: 3000000, part: 's', by: 'مشاور', due, no, bank: 'ملت' }, sendId: sid() });
r = await cq(p3, day(2), '111'); const r9 = await cq(p3, day(10), '222'); a = await D('manager', { op: 'auto' });
ok(r.ok && r9.ok && a.chq.length === 1 && a.chq[0].no === '111' && a.chq[0].amount === 3000000, 'a cheque due within 3 days is reminded; one due in 10 days is not');
// ---- cash day not closed / hand-over not confirmed
const Y = day(-1); h.sql(`update pays set at='${new Date(Date.parse(Y + 'T10:00:00+03:30')).toISOString()}' where plan='${p3}' and kind='cash'`); a = await D('manager', { op: 'auto' });
ok(same(a.cashOpen, [Y]) && a.hands.length === 0, 'yesterday had cash and was not closed → reminded');
const cy = await h.call('manager', 'cashDay', { day: Y }); r = await h.call('accountant', 'cashClose', { day: Y, counted: String(cy.expected), by: 'حسابدار' }); a = await D('manager', { op: 'auto' });
ok(r.ok && a.cashOpen.length === 0 && a.hands.length === 1 && a.hands[0].day === Y, 'closed → the reminder becomes «تحویل صندوق منتظر تأیید»');
ok((await D('manager', { op: 'handOk', day: Y, ok: 1 })).ok && (await D('manager', { op: 'auto' })).hands.length === 0, 'confirmed by the second person → gone');
a = await D('manager', { op: 'auto' }); const L = await D('manager', { op: 'load' }); ok(L.n.rem === a.n && a.n === a.chq.length + a.idle.length, 'the count on the menu equals the list (' + a.n + ')');
// ---- money at the end
const B2 = await books(); ok(B2.bal === 0 && B2.exp === B1.exp && B2.rcv === B1.rcv && B2.debt === B1.debt - 6e6 && h.sql("select coalesce(sum(amount),0) s from pays where kind='chq' and st='wait'")[0].s === 6e6, 'end: books balanced (the two cheques of the test are waiting: debts −6,000,000); received ' + B2.rcv + ', expenses ' + B2.exp + ', debts ' + B2.debt + ' — changed only by what people did');
ok(h.sql("select count(*) n from exp where del=0")[0].n === 1 && h.sql('select count(*) n from refunds')[0].n === 0, 'the automations created no expense and no refund');
// ---- screens
const E = []; const mg = await login('manager'); mg.on('pageerror', e => E.push('manager: ' + e.message)); await W(1200);
ok(await mg.evaluate(() => !!document.querySelector('#tiles [data-tile="dm8"]')), 'manager: the «خلاصه‌ی روز و یادآورها» tile is on the home page'); await mg.click('#tiles [data-tile="dm8"]'); await W(2500);
let s = await mg.evaluate(() => ({ vis: !document.getElementById('viewDm6').hidden, nav: (document.getElementById('dm4Nav') || {}).parentNode && document.getElementById('dm4Nav').parentNode.id, cur: (document.querySelector('#dm4Nav [aria-current="true"]') || {}).dataset && document.querySelector('#dm4Nav [aria-current="true"]').dataset.dm4, tx: document.getElementById('dm6Root').innerText }));
ok(s.vis && s.nav === 'viewDm6' && s.cur === 'x:auto' && /خلاصه‌ی امروز/.test(s.tx) && /دریافتی امروز/.test(s.tx) && /چک‌های دریافتی نزدیک سررسید/.test(s.tx) && /بدهی‌های بدون پرداخت/.test(s.tx) && !/undefined|NaN|null|\[object/.test(s.tx), 'manager: the digest and the reminders open inside «مالی»'); if (shots) await mg.screenshot({ path: `${shots}/mgr-auto.png`, fullPage: true });
await mg.evaluate(() => document.querySelector('[data-dm8go="m1:debt"]').click()); await W(1500); ok(await mg.evaluate(() => !document.getElementById('viewM1').hidden && M1.sec === 'debt'), 'manager: a reminder\'s button goes to its screen');
await mg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="x:rec"]').click()); await W(2200);
await mg.fill('#dm8r_t', 'حقوق نظافت'); await mg.fill('#dm8r_a', '4000000'); await mg.selectOption('#dm8r_n', '1'); await mg.click('#dm8rGo'); await W(2500);
s = await mg.evaluate(() => document.getElementById('dm6Root').innerText); ok(/حقوق نظافت/.test(s) && /۴٬۰۰۰٬۰۰۰/.test(s) && h_ok(), 'manager: defines a recurring expense on the screen'); function h_ok() { return h.sql("select count(*) n from dm8_rec where title='حقوق نظافت' and amount=4000000")[0].n === 1 && h.sql("select count(*) n from dm6_req where title like 'حقوق نظافت — %' and st='open'")[0].n === 1 }
if (shots) await mg.screenshot({ path: `${shots}/mgr-rec.png`, fullPage: true });
h.sql("update inv_items set qty=1 where id='it1'"); await mg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="x:auto"]').click()); await W(2500); await mg.evaluate(() => document.querySelector('#dm4Nav [data-dm4="x:req"]').click()); await W(2000);
s = await mg.evaluate(() => { const b = document.querySelector('[data-dm8a="amt"]'); const tr = b && b.closest('tr'); return { b: !!b, tx: tr ? tr.innerText : '', okBtn: tr ? !!tr.querySelector('[data-dm6a="ok"]') : true } });
ok(s.b && /تعیین نشده/.test(s.tx) && !s.okBtn, 'manager: the automatic purchase request shows «تعیین مبلغ», not «تأیید»'); if (shots) await mg.screenshot({ path: `${shots}/mgr-req.png`, fullPage: true });
await mg.click('[data-dm8a="amt"]'); await W(600); await mg.fill('#uxAskSh [data-ak="0"]', '750000'); await mg.click('#uxAskOk'); await W(2200);
ok(h.sql("select amount from dm6_req where id like 'inv-%' and st='open'")[0].amount === 750000 && await mg.evaluate(() => !document.querySelector('[data-dm8a="amt"]') && !!document.querySelector('[data-dm6a="ok"]')), 'manager: sets the amount on the screen, then «تأیید» appears');
const ac = await login('accountant'); ac.on('pageerror', e => E.push('accountant: ' + e.message)); await W(1200); await ac.evaluate(() => goTile('dm8')); await W(2500); await ac.evaluate(() => document.querySelector('#dm4Nav [data-dm4="x:rec"]').click()); await W(2000);
ok(await ac.evaluate(() => !document.getElementById('viewDm6').hidden && !document.getElementById('dm8rGo') && !document.querySelector('[data-dm8a="rdel"]') && /حقوق نظافت/.test(document.getElementById('dm6Root').innerText)), 'accountant: sees the recurring expenses, cannot define or delete');
const st = await login('staff'); st.on('pageerror', e => E.push('staff: ' + e.message)); await W(1000); ok(await st.evaluate(() => !document.querySelector('#tiles [data-tile="dm8"]')), 'reception: no digest tile');
await st.evaluate(() => goTile('dm6')); await W(1500); ok(await st.evaluate(() => !document.getElementById('viewDm6').hidden && !document.querySelector('[data-dm6sec="auto"]') && !document.querySelector('[data-dm6sec="rec"]') && !!document.querySelector('[data-dm6sec="petty"]')), 'reception: its own screen is as before');
ok(E.length === 0, 'no page errors' + (E.length ? ': ' + E.join(' | ') : ''));
console.log(bad ? 'FAILED ' + bad : 'ALL OK'); process.exit(bad ? 1 : 0);
