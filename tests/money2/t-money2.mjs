// t-money2: the 22 money actions that no other suite sends (finance, inventory, payment terms) — API level, no browser.
// Every expected amount is computed here from the inputs (models below), then compared with the DB rows and the reply.
// Pins CURRENT behaviour, odd parts included (marked «pin:»). WORKER=<bundle> node t-money2.mjs   (default dist/worker.js)
import fs from 'node:fs'; import crypto from 'node:crypto';
const { h, day } = await import('./api.mjs');
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++ };
const C = (role, action, body = {}) => h.call(role, action, body);
const one = q => h.sql(q)[0], row = q => h.sql(q)[0] || {}, N = q => Number(Object.values(h.sql(q)[0])[0]) || 0, q = s => "'" + String(s).replace(/'/g, "''") + "'";
const J = (v, d = null) => { try { return JSON.parse(v) } catch (e) { return d } };
const sid = () => crypto.randomUUID(), T = day(0), Y = day(-1);
const GATE = { staff: 'این کار با ورود منشی ممکن نیست.', doctor: 'این کار با ورود پزشک طرح درمان ممکن نیست.', surgery: 'این کار با ورود پزشک ممکن نیست.', inventory: 'این کار با ورود انباردار ممکن نیست.', accountant: 'این کار با ورود حسابدار ممکن نیست.', manager: 'ورود مدیر فقط برای دیدن گزارش‌هاست.' };
const ONLY = 'این کار با این ورود ممکن نیست.', FINACC = 'این کار فقط با ورود حسابدار ممکن است.', MGRW = 'ورود مدیر فقط برای دیدن گزارش‌هاست.';
const no = (r, txt) => !!r && r.ok === false && (txt === undefined || r.error === txt);
const docLines = doc => h.sql(`select acc, party, dr, cr, live, rec from fin_line where doc=${q(doc)} order by acc, dr desc, cr desc`);
const lineKey = L => L.map(l => `${l.acc}:${l.party || ''}:${l.dr}:${l.cr}`).sort().join(' | ');
const accBal = (acc, party) => N(`select coalesce(sum(dr)-sum(cr),0) b from fin_line where live=1 and acc=${q(acc)}${party !== undefined ? ' and party=' + q(party) : ''}`);
const sync = () => C('accountant', 'finSync', {});
const setLock = async d => { const r = await C('accountant', 'finCatSave', { t: 'set', x: { lockDay: d } }); if (!r.ok) throw new Error('lock ' + JSON.stringify(r)); };
const counts = tb => Object.fromEntries(tb.map(t => [t, N(`select count(*) n from ${t}`)]));
const srt = v => Array.isArray(v) ? v.map(srt) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, srt(v[k])])) : v, same = (a, b) => JSON.stringify(srt(a)) === JSON.stringify(srt(b)); // key order does not matter
// a plan row written straight into the test DB (as tests/dm5/lib.mjs mk(…, {raw}) does), with our own status, total, payment terms, parts and surgery
const BASE = JSON.parse(fs.readFileSync(new URL('../dm5/base-plan.json', import.meta.url)));
function mkPlan(name, o = {}) { const id = sid(), r = { ...BASE, id, name, nid: String(1000000000 + Math.floor(Math.random() * 8999999999)), status: o.status || 'confirmed', total: o.total ?? 26000000, queue: o.queue || 'done' };
  const d = J(r.data, {}); d.h.name = name; d.h.nid = r.nid; d.brand = 'ir'; d.pay = o.pay || { opt: '1', disc: '' }; if (o.parts) d.parts = o.parts; r.data = JSON.stringify(d); r.surg = o.surg ? JSON.stringify(o.surg) : null;
  const K = Object.keys(r); h.run(`INSERT INTO plans (${K.join(',')}) VALUES (${K.map(() => '?').join(',')})`, ...K.map(k => r[k] === undefined ? null : r[k])); return id; }
const planRow = id => row(`select status, total, data, surg from plans where id=${q(id)}`);
const insPay = (plan, kind, amount, st, part, due) => h.run('INSERT INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', 'm2p-' + sid(), plan, 'x', kind, part, amount, due || '', '1', 'ملی', st, new Date().toISOString(), 'آزمون', '', new Date().toISOString(), '');
// ---- independent money models ----
const amtOf = v => { const n = Math.round(Number(String(v ?? '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[^\d.-]/g, '')) || 0); return Math.max(0, n); }; // what the user typed → rial (finance pAmt rules)
function invModel(L, discC, discD, parts) { // lines: {cat, price, qty, fee1 (doctor share per unit)}; doctor discount spread over lines with a share, remainder to the last of them
  const ls = L.map(l => ({ ...l, amt: Math.round(l.price * l.qty), fee: Math.round(l.fee1 * l.qty) })), F = ls.filter(l => l.fee > 0), fs = F.reduce((a, l) => a + l.fee, 0); ls.forEach(l => l.feeNet = l.fee);
  let left = Math.min(discD, fs); F.forEach((l, i) => { let s = i === F.length - 1 ? left : Math.round(discD * l.fee / fs); s = Math.max(0, Math.min(s, l.fee, left)); l.feeNet = l.fee - s; left -= s; });
  const total = ls.reduce((a, l) => a + l.amt, 0); return { lines: ls, total, net: total - discC - discD + parts, fees: ls.reduce((a, l) => a + l.feeNet, 0), byCat: c => ls.filter(l => l.cat === c).reduce((a, l) => a + l.amt, 0) }; }
function payModel(r, s = { otRate: 1.4, insEmp: 7, insEr: 23, taxRate: 10, taxFree: 0 }) { const ot = Math.round(r.otH * r.hourly * s.otRate), gross = r.base + r.allow + ot + r.bonus, insE = r.insured ? Math.round(gross * s.insEmp / 100) : 0, insR = r.insured ? Math.round(gross * s.insEr / 100) : 0;
  const tax = Math.max(0, Math.round((gross - insE - s.taxFree) * s.taxRate / 100)); return { ot, gross, insE, insR, tax, net: gross - insE - tax - r.advance - r.other }; }

// =====================================================================================================================
// 1. finCatSave — services, payees, fees, accounts, banks, settings (accountant; manager only svc/fees)
// =====================================================================================================================
const svcId = name => (one(`select id from fin_svc where name=${q(name)}`) || {}).id, payeeId = name => (one(`select id from fin_payee where name=${q(name)}`) || {}).id;
let r = await C('accountant', 'finCatSave', { t: 'svc', x: { name: 'م۲ جراحی', cat: 's', price: '10,000,000', rule: 'doctor' } }); const SA = svcId('م۲ جراحی');
ok(r.ok && !r.id && same(one(`select cat, price, rule, ord, active from fin_svc where id=${q(SA)}`), { cat: 's', price: 10000000, rule: 'doctor', ord: 0, active: 1 }), 'finCatSave svc: «10,000,000» is stored as 10000000, cat s, active (reply has no id)');
await C('accountant', 'finCatSave', { t: 'svc', x: { name: 'م۲ پروتز', cat: 'p', price: '7,000,001' } }); const SB = svcId('م۲ پروتز');
await C('accountant', 'finCatSave', { t: 'svc', x: { name: 'م۲ سایر', cat: 'x', price: '333,333.5' } }); const SO = svcId('م۲ سایر');
ok(one(`select price from fin_svc where id=${q(SB)}`)?.price === 7000001 && same(one(`select cat, price from fin_svc where id=${q(SO)}`), { cat: 'o', price: amtOf('333,333.5') }) && amtOf('333,333.5') === 333334, 'finCatSave svc: 7,000,001 exact; «333,333.5» rounds to 333334; an unknown cat becomes «o»');
await C('accountant', 'finCatSave', { t: 'payee', x: { name: 'دکتر آزمون الف', kind: 'doctor' } }); await C('accountant', 'finCatSave', { t: 'payee', x: { name: 'دکتر آزمون ب', kind: 'doctor' } });
const P = payeeId('دکتر آزمون الف'), Q = payeeId('دکتر آزمون ب'); ok(!!P && !!Q && one(`select kind from fin_payee where id=${q(P)}`)?.kind === 'doctor', 'finCatSave payee: two doctors');
r = await C('accountant', 'finCatSave', { t: 'fees', x: { rows: [{ svc: SA, payee: P, amount: '3,000,000' }, { svc: SB, payee: P, amount: '2,000,000' }, { svc: SA, payee: Q, amount: '۱٬۵۰۰٬۰۰۰' }, { svc: SO, payee: P, amount: '50,000' }] } });
const fee = (s, p) => (one(`select amount from fin_fee where svc=${q(s)} and payee=${q(p)}`) || {}).amount;
ok(r.ok && fee(SA, P) === 3000000 && fee(SB, P) === 2000000 && fee(SA, Q) === 1500000 && fee(SO, P) === 50000, 'finCatSave fees: 3,000,000 / 2,000,000 / Persian «۱٬۵۰۰٬۰۰۰» = 1500000 / 50,000');
r = await C('accountant', 'finCatSave', { t: 'fees', x: { rows: [{ svc: SO, payee: P, amount: '0' }] } }); ok(r.ok && fee(SO, P) === undefined, 'finCatSave fees: amount 0 deletes the fee row');
r = await C('accountant', 'finCatSave', { t: 'fees', x: { rows: [{ svc: SO, payee: P, amount: '-100' }] } }); ok(r.ok && fee(SO, P) === undefined, 'finCatSave fees: a negative amount becomes 0 → delete (no row)');
await C('accountant', 'finCatSave', { t: 'svc', x: { id: SO, name: 'م۲ سایر' } }); const so0 = one(`select cat, price, rule from fin_svc where id=${q(SO)}`);
ok(same(so0, { cat: 'o', price: 0, rule: 'doctor' }), 'pin: a partial svc save (id + name only) overwrites the price with 0');
await C('accountant', 'finCatSave', { t: 'svc', x: { id: SO, name: 'م۲ سایر', cat: 'o', price: '333,333.5' } }); ok(one(`select price from fin_svc where id=${q(SO)}`)?.price === 333334 && svcId('م۲ سایر') === SO, 'finCatSave svc: saving by id keeps the id');
// percent doctor share (m43): the fee follows the service price
await C('accountant', 'finCatSave', { t: 'svc', x: { name: 'م۲ درصدی', cat: 's', price: '10,000,001' } }); const S40 = svcId('م۲ درصدی');
r = await C('manager', 'm43Save', { rows: [{ svc: S40, payee: '*', mode: 'p', val: 40 }] }); const m43 = p => Math.round(Number(one(`select price from fin_svc where id=${q(S40)}`)?.price) * 40 / 100);
ok(r.ok && fee(S40, P) === 4000000 && fee(S40, Q) === 4000000 && m43() === 4000000, 'm43 rule 40%: fee = round(10,000,001 × 40%) = 4000000 for every doctor');
await C('accountant', 'finCatSave', { t: 'svc', x: { id: S40, name: 'م۲ درصدی', cat: 's', price: '12,345,679' } });
ok(fee(S40, P) === Math.round(12345679 * 0.4) && fee(S40, Q) === 4938272, 'finCatSave svc: a new price re-writes the percent fees (12,345,679 × 40% = 4938272)');
await C('accountant', 'finCatSave', { t: 'fees', x: { rows: [{ svc: S40, payee: P, amount: '1,000' }] } }); ok(fee(S40, P) === 1000, 'finCatSave fees: a hand fee is saved …');
await C('accountant', 'finCatSave', { t: 'payee', x: { id: Q, name: 'دکتر آزمون ب', kind: 'doctor' } }); ok(fee(S40, P) === 4938272, 'pin: … but the next svc/payee save puts the percent rule back over it');
// accounts, banks, settings
r = await C('accountant', 'finCatSave', { t: 'acc', x: { code: '9999', parent: '1101', name: 'x' } }); ok(no(r, 'کد حساب باید با کد گروه والد شروع شود.') && !one("select code from fin_acc where code='9999'"), 'finCatSave acc: a code that does not start with the parent group is refused');
ok(no(await C('accountant', 'finCatSave', { t: 'acc', x: { code: '12', parent: '1101' } }), 'کد حساب ۴ تا ۸ رقم باشد.'), 'finCatSave acc: 2 digits refused');
r = await C('accountant', 'finCatSave', { t: 'acc', x: { code: '6199', parent: '6', name: 'هزینه‌ی آزمون' } }); const pT = one("select type from fin_acc where code='6'")?.type;
ok(r.ok && same(one("select name, type, parent, sys, active from fin_acc where code='6199'"), { name: 'هزینه‌ی آزمون', type: pT, parent: '6', sys: 0, active: 1 }), 'finCatSave acc: 6199 under 6, type copied from the parent');
ok(no(await C('accountant', 'finCatSave', { t: 'acc', x: { code: '1101', parent: '11', active: false } }), 'حساب‌های اصلی سیستم غیرفعال نمی‌شوند.'), 'finCatSave acc: a system account cannot be switched off');
const bm = N("select max(code) m from fin_acc where parent='1103'"); r = await C('accountant', 'finCatSave', { t: 'bank', x: { name: 'بانک آزمون', kind: 'bank', accno: '123' } }); const BK = row("select * from fin_bank where name='بانک آزمون'");
ok(r.ok && BK && BK.acc === String(bm + 1) && BK.kind === 'bank' && BK.accno === '123' && same(one(`select name, parent, sys from fin_acc where code=${q(BK.acc)}`), { name: 'بانک آزمون', parent: '1103', sys: 0 }), 'finCatSave bank: new account ' + (bm + 1) + ' = MAX(code under 1103) + 1');
ok(no(await C('accountant', 'finCatSave', { t: 'bank', x: { id: 'nope', name: 'x' } }), 'پیدا نشد.') && no(await C('accountant', 'finCatSave', { t: 'zz' }), 'نوع نامعتبر'), 'finCatSave: unknown bank id / unknown type');
const set0 = one("select v from kv where k='finSet'"); r = await C('accountant', 'finCatSave', { t: 'set', x: { vatRate: '9.5', lockDay: '1405-13-40' } });
ok(no(r, 'تاریخ بستن دوره نامعتبر است.') && same(one("select v from kv where k='finSet'"), set0), 'finCatSave set: a bad lock day is refused and nothing (not even the rate) is saved');
r = await C('accountant', 'finCatSave', { t: 'set', x: { vatRate: '9.5', insEmp: '150' } }); let fs1 = J(one("select v from kv where k='finSet'")?.v, {});
ok(r.ok && fs1.vatRate === 9.5 && fs1.insEmp === 100 && fs1.insEr === 23, 'finCatSave set: decimal rate 9.5 kept; a rate above 100 is clamped to 100');
await C('accountant', 'finCatSave', { t: 'set', x: { vatRate: 10, insEmp: 7 } }); fs1 = J(one("select v from kv where k='finSet'")?.v, {}); ok(fs1.vatRate === 10 && fs1.insEmp === 7, 'finCatSave set: rates restored to 10 / 7');
// who may
const svcN = () => N('select count(*) n from fin_svc');
r = await C('manager', 'finCatSave', { t: 'svc', x: { name: 'م۲ مدیر', cat: 's', price: '1,500,001' } }); ok(r.ok && one(`select price from fin_svc where name='م۲ مدیر'`)?.price === 1500001, 'finCatSave: the manager may save a service (m35)');
r = await C('manager', 'finCatSave', { t: 'set', x: { vatRate: 50 } }); ok(no(r, MGRW) && J(one("select v from kv where k='finSet'")?.v, {}).vatRate === 10, 'finCatSave: the manager may not save settings');
const n0 = svcN(); for (const [ro, tx] of [['consultant', FINACC], ['staff', GATE.staff], ['doctor', GATE.doctor], ['inventory', GATE.inventory]]) ok(no(await C(ro, 'finCatSave', { t: 'svc', x: { name: 'م۲ ممنوع', price: 1 } }), tx), `finCatSave: ${ro} refused («${tx}»)`);
ok(svcN() === n0 && !svcId('م۲ ممنوع'), 'finCatSave: refused calls wrote no service');

// =====================================================================================================================
// 2. posSave — card readers (fin_bank kind pos + account under 1104)
// =====================================================================================================================
const pm = N("select max(code) m from fin_acc where parent='1104'"), PC = () => counts(['fin_bank', 'fin_acc']);
r = await C('accountant', 'posSave', { x: { name: 'POS-A' } }); const PA = row("select * from fin_bank where name='POS-A'");
ok(r.ok && !r.id && PA && PA.kind === 'pos' && PA.active === 1 && PA.acc === (pm ? String(pm + 1) : '110401') && same(one(`select name, type, parent, sys, active from fin_acc where code=${q(PA.acc)}`), { name: 'POS-A', type: 'A', parent: '1104', sys: 0, active: 1 }), `posSave: POS-A gets account ${PA && PA.acc} (MAX under 1104 = ${pm}, + 1)`);
r = await C('manager', 'posSave', { x: { name: 'POS-B' } }); const PB = row("select * from fin_bank where name='POS-B'"); ok(r.ok && PB && PB.acc === String(Number(PA.acc) + 1), 'posSave: the manager adds POS-B on the next account ' + (PB && PB.acc));
let c0 = PC(); ok(no(await C('accountant', 'posSave', { x: { name: 'POS-A' } }), 'کارتخوانی با این نام هست.') && no(await C('accountant', 'posSave', { x: { name: '' } }), 'نام کارتخوان را بنویسید.') && same(PC(), c0), 'posSave: a duplicate name / no name is refused, no rows');
r = await C('accountant', 'posSave', { x: { id: PA.id, active: false } }); ok(r.ok && same(one(`select name, acc, active from fin_bank where id=${q(PA.id)}`), { name: 'POS-A', acc: PA.acc, active: 0 }), 'posSave edit: switched off, name and account kept');
r = await C('accountant', 'posSave', { x: { id: PA.id, name: 'POS-C' } }); ok(r.ok && same(one(`select name, acc, active from fin_bank where id=${q(PA.id)}`), { name: 'POS-C', acc: PA.acc, active: 0 }) && one(`select name from fin_acc where code=${q(PA.acc)}`)?.name === 'POS-C', 'posSave edit: rename (account name follows), still off (active not sent → kept)');
ok(no(await C('accountant', 'posSave', { x: { id: 'bank-main', name: 'x' } }), 'این کارتخوان پیدا نشد.'), 'posSave edit: a non-pos id is refused');
c0 = PC(); for (const [ro, tx] of [['staff', GATE.staff], ['consultant', ONLY], ['inventory', GATE.inventory], ['doctor', GATE.doctor]]) ok(no(await C(ro, 'posSave', { x: { name: 'POS-Z' } }), tx), `posSave: ${ro} refused («${tx}»)`);
ok(same(PC(), c0), 'posSave: refused calls wrote nothing');
r = await C('accountant', 'posSave', { x: { id: 'pos-main', name: 'کارتخوان کل' } }); ok(r.ok && one("select name from fin_bank where id='pos-main'")?.name === 'کارتخوان کل' && one("select name from fin_acc where code='1104'")?.name !== 'کارتخوان کل', 'pin: posSave renames the aggregate pos-main (its system account 1104 keeps its name)');
await C('accountant', 'posSave', { x: { id: 'pos-main', name: 'کارتخوان‌ها' } });

// =====================================================================================================================
// 3. finInvSave — the visit invoice and its voucher
// =====================================================================================================================
const PL1 = mkPlan('م۲ بیمار الف'), PL2 = mkPlan('م۲ بیمار ب'), PL3 = mkPlan('م۲ بیمار ج');
const IC = () => counts(['fin_inv', 'fin_doc', 'fin_line', 'pays']);
const inv1 = { day: T, plan: PL1, sendId: 'm2-inv-1', lines: [{ svc: SA, qty: 2, payee: P }, { svc: SB, qty: 1, payee: P }], discC: '1,000,000', discD: '1,000,001', parts: '500,000', pays: [{ kind: 'cash', amount: '2,000,000' }, { kind: 'chq', amount: '3,000,000', due: day(10), no: '5551', bank: 'ملی' }] };
const M1 = invModel([{ cat: 's', price: 10000000, qty: 2, fee1: 3000000 }, { cat: 'p', price: 7000001, qty: 1, fee1: 2000000 }], amtOf(inv1.discC), amtOf(inv1.discD), amtOf(inv1.parts));
r = await C('accountant', 'finInvSave', { inv: inv1 }); const V1 = row(`select * from fin_inv where id='m2-inv-1'`);
ok(r.ok && r.id === 'm2-inv-1' && V1 && V1.total === M1.total && V1.discC === 1000000 && V1.discD === 1000001 && V1.parts === 500000 && V1.net === M1.net && V1.fees === M1.fees && V1.st === 'ok' && V1.party === 'p:' + PL1,
  `finInvSave: total ${M1.total}, discounts 1000000 + 1000001, parts 500000, net ${M1.net}, doctor fees ${M1.fees}`);
ok(M1.total === 27000001 && M1.net === 25500000 && M1.fees === 6999999 && M1.lines[0].feeNet === 5249999 && M1.lines[1].feeNet === 1750000, 'model: 27000001 / 25500000 / fee 6,000,000 − round(1,000,001×6/8)=750001 → 5249999; last line takes 250000 → 1750000');
const VL1 = J(V1.lines, []); ok(VL1.length === 2 && VL1.every((l, i) => l.amt === M1.lines[i].amt && l.fee === M1.lines[i].fee && l.feeNet === M1.lines[i].feeNet && l.payee === P), 'finInvSave: each stored line has amt / fee / feeNet of the model');
const D1 = docLines(V1.doc), want1 = [{ acc: '1106', party: 'p:' + PL1, dr: M1.net, cr: 0 }, { acc: '4201', party: '', dr: 2000001, cr: 0 }, { acc: '4101', party: '', dr: 0, cr: M1.byCat('s') }, { acc: '4102', party: '', dr: 0, cr: M1.byCat('p') }, { acc: '4103', party: '', dr: 0, cr: 500000 }, { acc: '5101', party: 'd:' + P, dr: M1.fees, cr: 0 }, { acc: '2103', party: 'd:' + P, dr: 0, cr: M1.fees }];
ok(lineKey(D1) === lineKey(want1) && D1.reduce((a, l) => a + l.dr, 0) === D1.reduce((a, l) => a + l.cr, 0) && D1.reduce((a, l) => a + l.dr, 0) === 34500000 && D1.every(l => l.live === 1), 'finInvSave voucher: Dr 1106 25500000, Dr 4201 2000001, Cr 4101 20000000, Cr 4102 7000001, Cr 4103 500000, Dr 5101 / Cr 2103 6999999 — balanced at 34500000');
ok(one(`select src, ref, st from fin_doc where id=${q(V1.doc)}`)?.src === 'inv', 'finInvSave voucher: src inv');
const PY1 = h.sql("select id, kind, part, amount, st, due from pays where id like 'iv-m2-inv-1-%' order by id");
ok(same(PY1.map(p => [p.id, p.kind, p.part, p.amount, p.st]), [['iv-m2-inv-1-0', 'cash', 's', 2000000, 'ok'], ['iv-m2-inv-1-1', 'chq', 's', 3000000, 'wait']]) && PY1[1].due === day(10), 'finInvSave: the counter payments become pays rows iv-<id>-0 (cash 2000000 ok) and -1 (cheque 3000000 wait)');
c0 = IC(); r = await C('accountant', 'finInvSave', { inv: inv1 }); ok(r.ok && r.dup === true && r.id === 'm2-inv-1' && same(IC(), c0), 'finInvSave: the same sendId again = dup, no new rows');
for (const [x, tx] of [[{ discD: '9,000,000' }, 'تخفیف سهم پزشک بیشتر از جمع سهم پزشکان در این صورتحساب است.'], [{ discC: '27,000,001', discD: '1' }, 'جمع تخفیف‌ها بیشتر از هزینه‌ی خدمات است.'], [{ day: 'x' }, 'تاریخ صورتحساب را درست بنویسید.'], [{ plan: 'nope' }, 'بیمار پیدا نشد.'], [{ lines: [{ svc: SA, qty: 1 }] }, 'برای «م۲ جراحی» پزشک یا همکار را انتخاب کنید.'], [{ lines: [], parts: '', discC: '', discD: '' }, 'دست‌کم یک خدمت یا فروش قطعه وارد کنید.']])
  ok(no(await C('accountant', 'finInvSave', { inv: { ...inv1, sendId: 'm2-bad', pays: [], ...x } }), tx), 'finInvSave refused: ' + tx);
ok(String((await C('accountant', 'finInvSave', { inv: { ...inv1, sendId: 'm2-bad', discC: '1.5' } })).error).startsWith('مبلغ «1.5» (تخفیف کلینیک) درست نیست') && String((await C('accountant', 'finInvSave', { inv: { ...inv1, sendId: 'm2-bad', pays: [{ kind: 'cash', amount: -5 }] } })).error).startsWith('مبلغ دریافت درست نیست'), 'finInvSave refused: a decimal discount / a negative payment amount');
ok(same(IC(), c0) && !one("select id from fin_inv where id='m2-bad'"), 'finInvSave: no refused call wrote anything');
// staff: the doctor share cannot be typed (feeFix is dropped), only automatic invoices may be edited
r = await C('staff', 'finInvSave', { by: 'منشی', inv: { day: T, plan: PL2, sendId: 'm2-inv-2', lines: [{ svc: SA, qty: 1, payee: P, feeFix: '0' }] } }); const V2 = row("select * from fin_inv where id='m2-inv-2'");
ok(r.ok && V2 && V2.total === 10000000 && V2.fees === 3000000 && J(V2.lines)?.[0]?.fee === 3000000 && V2.by === 'منشی', 'finInvSave staff: feeFix «0» is ignored, the fee stays 3,000,000 (by = what the page sent)');
c0 = IC(); ok(no(await C('staff', 'finInvSave', { by: 'منشی', inv: { ...inv1, id: 'm2-inv-1', sendId: '' } }), 'ویرایش صورتحساب ثبت‌شده فقط با حسابدار است.'), 'finInvSave staff: editing the accountant invoice is refused');
for (const [ro, tx] of [['manager', MGRW], ['surgery', GATE.surgery], ['doctor', GATE.doctor], ['inventory', GATE.inventory]]) ok(no(await C(ro, 'finInvSave', { inv: { ...inv1, sendId: 'm2-x-' + ro } }), tx), `finInvSave: ${ro} refused («${tx}»)`);
ok(same(IC(), c0), 'finInvSave: refused calls wrote nothing');
// fractional quantity, odd price, and the edit regression (pays sent again are added again)
const inv3 = { day: T, plan: PL3, sendId: 'm2-inv-3', lines: [{ svc: SO, qty: '1.5', payee: Q }], pays: [{ kind: 'cash', amount: '100,000' }] };
r = await C('accountant', 'finInvSave', { inv: inv3 }); const V3 = row("select * from fin_inv where id='m2-inv-3'"), m3 = Math.round(333334 * 1.5);
ok(r.ok && V3.total === m3 && m3 === 500001 && V3.fees === 0 && J(V3.lines)?.[0]?.qty === 1.5 && lineKey(docLines(V3.doc)) === lineKey([{ acc: '1106', party: 'p:' + PL3, dr: m3, cr: 0 }, { acc: '4105', party: '', dr: 0, cr: m3 }]), 'finInvSave: qty 1.5 × 333334 = 500001 on 4105 (cat o), no doctor fee (no fin_fee row)');
r = await C('accountant', 'finInvSave', { inv: { ...inv3, id: 'm2-inv-3' } }); const V3b = row("select * from fin_inv where id='m2-inv-3'");
ok(r.ok && V3b.no === V3.no && V3b.doc !== V3.doc && one(`select st from fin_doc where id=${q(V3.doc)}`)?.st === 'void' && docLines(V3.doc).every(l => l.live === 0) && lineKey(docLines(V3b.doc)) === lineKey(docLines(V3.doc).map(l => ({ ...l }))), 'finInvSave edit: same number, old voucher void (lines live 0), new voucher with the same lines');
ok(N("select count(*) n from pays where id like 'iv-m2-inv-3-%' and st='ok'") === 2 && N("select sum(amount) n from pays where id like 'iv-m2-inv-3-%'") === 200000, 'pin: an edit that sends the same counter payment again adds a second pays row (100,000 → 200,000)');
// card payment on the new card reader → the journal uses that reader's account (posSave money link)
r = await C('accountant', 'finInvSave', { inv: { day: T, plan: PL3, sendId: 'm2-inv-4', lines: [{ svc: SB, qty: 1, payee: P, price: '1,250,000' }], pays: [{ kind: 'card', amount: '1,250,000', pos: PB.id }] } }); await sync();
const PD4 = row(`select id from fin_doc where src='pay' and ref='iv-m2-inv-4-0' and st='ok'`);
ok(r.ok && PD4 && lineKey(docLines(PD4.id)) === lineKey([{ acc: PB.acc, party: '', dr: 1250000, cr: 0 }, { acc: '1106', party: 'p:' + PL3, dr: 0, cr: 1250000 }]), `posSave → card payment of 1,250,000 is posted to the reader's account ${PB.acc}, not 1104`);
ok(no(await C('accountant', 'finInvSave', { inv: { day: T, plan: PL3, sendId: 'm2-inv-5', lines: [{ svc: SB, qty: 1, payee: P }], pays: [{ kind: 'card', amount: 5, pos: 'nope' }] } }), 'کارتخوان انتخاب‌شده پیدا نشد.'), 'finInvSave: an unknown card reader is refused');
// editing an invoice whose day is inside a closed period (old.day <= lockDay) is refused — also when the edit moves it after the lock
const PL4 = mkPlan('م۲ بیمار د'), inv6 = { day: Y, plan: PL4, sendId: 'm2-inv-6', lines: [{ svc: SO, qty: 1, payee: Q }] }, LOCKINV = 'دوره‌ی این صورتحساب بسته شده است.';
r = await C('accountant', 'finInvSave', { inv: inv6 }); const V6 = row("select * from fin_inv where id='m2-inv-6'");
ok(r.ok && V6.day === Y && V6.total === 333334 && V6.net === 333334 && V6.fees === 0 && one(`select st from fin_doc where id=${q(V6.doc)}`)?.st === 'ok' && accBal('1106', 'p:' + PL4) === 333334, 'finInvSave: invoice 6 yesterday, 333,334, no doctor fee (fixture for the closed-period edit)');
await setLock(Y); c0 = IC();
const e6a = await C('accountant', 'finInvSave', { inv: { ...inv6, id: 'm2-inv-6', sendId: '', lines: [{ svc: SO, qty: 2, payee: Q }] } });
const e6b = await C('accountant', 'finInvSave', { inv: { ...inv6, id: 'm2-inv-6', sendId: '', day: T, lines: [{ svc: SO, qty: 3, payee: Q }], pays: [{ kind: 'cash', amount: '100,000' }] } });
await setLock('');
ok(no(e6a, LOCKINV) && no(e6b, LOCKINV), 'finInvSave edit: an invoice dated on the lock day is refused («' + LOCKINV + '»), also when the edit moves it to today, after the lock');
ok(same(IC(), c0) && same(row("select * from fin_inv where id='m2-inv-6'"), V6) && one(`select st from fin_doc where id=${q(V6.doc)}`)?.st === 'ok' && docLines(V6.doc).length === 2 && docLines(V6.doc).every(l => l.live === 1) && accBal('1106', 'p:' + PL4) === 333334, 'finInvSave edit refused: fin_inv / fin_doc / fin_line / pays counts unchanged, the invoice row the same, its voucher live, patient 1106 still 333,334');

// =====================================================================================================================
// 4. finPayee — one doctor's lines and the 2103 ledger (read-only)
// =====================================================================================================================
r = await C('accountant', 'finPayee', { pid: P, from: T, to: T });
const wantP = [...M1.lines.map(l => [l.amt, l.fee, l.feeNet]), [10000000, 3000000, 3000000], [1250000, 2000000, 2000000]];
ok(r.ok && r.payee?.id === P && same(r.rows?.map(x => [x.amt, x.fee, x.feeNet]).sort(), wantP.sort()) && r.rows?.every(x => x.day === T), 'finPayee: the 4 lines of doctor A today (inv 1 ×2, inv 2, inv 4) with amt / fee / feeNet of the models');
ok(!r.rows?.some(x => x.svc === 'م۲ سایر') && r.open === accBal('2103', 'd:' + P) - r.lines?.reduce((a, l) => a + l.dr - l.cr, 0) && r.open === 0, 'finPayee: doctor B\'s line is not listed; opening balance 0');
const owe = M1.fees + 3000000 + 2000000; ok(r.lines?.reduce((a, l) => a + l.cr - l.dr, 0) === owe && -accBal('2103', 'd:' + P) === owe, `finPayee ledger: 2103 for d:A = ${owe} (6999999 + 3000000 + 2000000)`);
r = await C('manager', 'finPayee', { pid: P, from: day(1), to: day(1) }); ok(r.ok && r.rows?.length === 0 && r.open === -owe && r.lines?.length === 0, 'finPayee (manager) from tomorrow: no rows, opening = −' + owe);
ok(no(await C('accountant', 'finPayee', { pid: 'nope' }), 'پیدا نشد.'), 'finPayee: unknown payee');
for (const [ro, tx] of [['consultant', FINACC], ['staff', GATE.staff], ['inventory', GATE.inventory], ['doctor', GATE.doctor]]) ok(no(await C(ro, 'finPayee', { pid: P }), tx), `finPayee: ${ro} refused («${tx}»)`);

// =====================================================================================================================
// 5. finInvVoid — the invoice, its voucher and its counter payments
// =====================================================================================================================
r = await C('consultant', 'payAdd', { id: PL1, pay: { kind: 'cash', amount: 700000, part: 's', by: 'مشاور' }, sendId: sid() }); const extra = r.ok;
await sync(); const b1106 = accBal('1106', 'p:' + PL1);
ok(extra && b1106 === M1.net - 2000000 - 3000000 - 700000 && accBal('1105', 'p:' + PL1) === 3000000, `before the void: patient A owes ${b1106} on 1106 (25,500,000 − 2,000,000 cash − 3,000,000 cheque received − 700,000 payAdd)`);
c0 = IC(); ok(no(await C('accountant', 'finInvVoid', { iid: 'm2-inv-1', note: '' }), 'علت ابطال را بنویسید.') && no(await C('manager', 'finInvVoid', { iid: 'm2-inv-1', note: 'x' }), MGRW) && no(await C('consultant', 'finInvVoid', { iid: 'm2-inv-1', note: 'x' }), FINACC) && no(await C('staff', 'finInvVoid', { iid: 'm2-inv-1', note: 'x' }), GATE.staff), 'finInvVoid: no reason / manager / consultant / staff refused');
ok(same(IC(), c0) && one("select st from fin_inv where id='m2-inv-1'")?.st === 'ok', 'finInvVoid: refused calls changed nothing');
r = await C('accountant', 'finInvVoid', { iid: 'm2-inv-1', note: 'خطای ثبت' }); const V1v = row("select * from fin_inv where id='m2-inv-1'");
ok(r.ok && r.pays === 2 && V1v.st === 'void' && V1v.note.endsWith(' — باطل: خطای ثبت') && one(`select st, vnote from fin_doc where id=${q(V1.doc)}`)?.st === 'void' && docLines(V1.doc).every(l => l.live === 0), 'finInvVoid: invoice void (note «— باطل: …»), voucher void, all its lines live 0, reply pays: 2');
ok(same(h.sql("select st from pays where id like 'iv-m2-inv-1-%' order by id").map(x => x.st), ['del', 'del']) && N(`select count(*) n from pays where plan=${q(PL1)} and st='ok'`) === 1, 'finInvVoid: both counter payments are del; the payAdd payment stays ok');
await sync(); ok(accBal('1106', 'p:' + PL1) === -700000 && N("select count(*) n from fin_doc where ref like 'iv-m2-inv-1-%' and st='ok'") === 0, 'finInvVoid + sync: patient A 1106 = −700,000 (only the payAdd payment), no live voucher of the deleted payments');
ok(no(await C('accountant', 'finInvVoid', { iid: 'm2-inv-1', note: 'x' }), 'صورتحساب پیدا نشد.'), 'finInvVoid: twice → not found');
await setLock(T); ok(no(await C('accountant', 'finInvVoid', { iid: 'm2-inv-3', note: 'x' }), 'دوره‌ی این صورتحساب بسته شده است.') && one("select st from fin_inv where id='m2-inv-3'")?.st === 'ok', 'finInvVoid: an invoice in a closed period is refused'); await setLock('');
r = await C('accountant', 'finPayee', { pid: P, from: T, to: T }); ok(r.rows?.length === 2, 'finPayee: the voided invoice\'s two lines are gone (2 left)');

// =====================================================================================================================
// 6. finXlForm — the Excel day form (read-only)
// =====================================================================================================================
const PX = mkPlan('م۲ بیمار فرم');
await C('accountant', 'finInvSave', { inv: { day: Y, plan: PX, sendId: 'm2-x-y', lines: [{ svc: SA, qty: 1, payee: P }], discC: '250,000' } });
await C('accountant', 'finInvSave', { inv: { day: T, plan: PX, sendId: 'm2-x-t', lines: [{ svc: SB, qty: 3, payee: P }], pays: [{ kind: 'cash', amount: '1,000,000' }] } });
r = await C('staff', 'finXlWork', { op: 'add', plan: PX, svc: SA, qty: 1, by: 'منشی' }); ok(r.ok && r.works?.length === 1 && N(`select count(*) n from fin_inv where plan=${q(PX)} and st='ok'`) === 2, 'finXlWork add with a hand invoice for today: the work is kept, no automatic invoice');
// a voided invoice of the same day (its 400,000 counter payment goes del) and a deleted 555,555 payment row must not show in the form
r = await C('accountant', 'finInvSave', { inv: { day: T, plan: PX, sendId: 'm2-x-void', lines: [{ svc: SA, qty: 1, payee: P }], pays: [{ kind: 'cash', amount: '400,000' }] } }); const xv0 = r.ok;
r = await C('accountant', 'finInvVoid', { iid: 'm2-x-void', note: 'آزمون فرم' }); insPay(PX, 'cash', 555555, 'del', 's');
ok(xv0 && r.ok && r.pays === 1 && one("select st from fin_inv where id='m2-x-void'")?.st === 'void' && same(h.sql(`select amount from pays where plan=${q(PX)} and st='del' order by amount`).map(p => p.amount), [400000, 555555]) && N(`select count(*) n from fin_inv where plan=${q(PX)} and day=${q(T)}`) === 2, 'finXlForm fixture: a second invoice for PX today, voided; deleted payments 400,000 and 555,555 for PX today');
r = await C('accountant', 'finXlForm', { id: PX, day: T });
ok(r.ok && same(r.inv?.map(v => v.id), ['m2-x-t']) && same(r.pays?.map(p => p.amount), [1000000]), 'finXlForm: the voided invoice m2-x-void and the deleted payments (400,000, 555,555) are left out — only m2-x-t and the 1,000,000 cash'); const MX = invModel([{ cat: 'p', price: 7000001, qty: 3, fee1: 2000000 }], 0, 0, 0);
ok(r.ok && r.prev === 10000000 - 250000 && r.prev === N(`select coalesce(sum(dr-cr),0) b from fin_line where live=1 and acc='1106' and party=${q('p:' + PX)} and day<${q(T)}`), 'finXlForm: prev = 9,750,000 (yesterday\'s invoice), same as the 1106 lines before today');
ok(r.inv?.length === 1 && r.inv?.[0]?.id === 'm2-x-t' && r.inv?.[0]?.total === MX.total && MX.total === 21000003 && r.inv?.[0]?.fees === 6000000 && r.inv?.[0]?.lines[0].fee === 6000000, 'finXlForm: only today\'s invoice, total 21000003, fees 6000000 (accountant sees them)');
ok(same(r.pays?.map(p => [p.kind, p.amount, p.st]), [['cash', 1000000, 'ok']]) && r.works?.length === 1 && r.works?.[0]?.sname === 'م۲ جراحی' && r.patient.plan === PX, 'finXlForm: today\'s payment 1,000,000 and today\'s work row');
r = await C('staff', 'finXlForm', { id: PX, day: T }); ok(r.ok && r.inv?.[0]?.fees === undefined && r.inv?.[0]?.lines.every(l => l.fee === undefined && l.feeNet === undefined && l.xfee === undefined) && r.inv?.[0]?.total === 21000003 && r.prev === 9750000, 'finXlForm staff: no doctor fees in the reply, same totals');
r = await C('manager', 'finXlForm', { id: PX, day: T }); ok(r.ok && r.inv?.[0]?.fees === 6000000, 'finXlForm manager: fees shown');
r = await C('accountant', 'finXlForm', { id: PX, day: Y }); ok(r.ok && r.prev === 0 && r.inv?.length === 1 && r.inv?.[0]?.net === 9750000 && r.pays?.length === 0, 'finXlForm yesterday: prev 0, yesterday\'s invoice (net 9,750,000), no payments');
ok(no(await C('surgery', 'finXlForm', { id: PX }), GATE.surgery) && no(await C('doctor', 'finXlForm', { id: PX }), GATE.doctor) && no(await C('accountant', 'finXlForm', { plan: PX }), 'این بیمار پیدا نشد.'), 'finXlForm: surgery / doctor refused; «plan» instead of «id» = not found');

// =====================================================================================================================
// 7. finXlWork — day works → the automatic invoice
// =====================================================================================================================
await C('accountant', 'finCatSave', { t: 'svc', x: { name: 'م۲ کار روز', cat: 's', price: '1,200,000' } }); const SW = svcId('م۲ کار روز');
await C('accountant', 'finCatSave', { t: 'fees', x: { rows: [{ svc: SW, payee: P, amount: '450,000' }] } });
const PW1 = mkPlan('م۲ بیمار کار'), auto = () => row(`select * from fin_inv where plan=${q(PW1)} and by='خودکار' order by no desc`);
r = await C('staff', 'finXlWork', { op: 'add', plan: PW1, svc: SW, qty: 2, doc: P, by: 'منشی' }); let A1 = auto(), MW = invModel([{ cat: 's', price: 1200000, qty: 2, fee1: 450000 }], 0, 0, 0);
ok(r.ok && r.day === T && r.works?.length === 1 && r.works?.[0]?.qty === 2 && one(`select day, qty, del from xl_work where plan=${q(PW1)}`)?.day === T, 'finXlWork add (staff): one work row, qty 2, today');
ok(A1 && A1.st === 'ok' && A1.total === MW.total && A1.net === 2400000 && A1.fees === 900000 && J(A1.lines)?.[0]?.amt === 2400000 && lineKey(docLines(A1.doc)) === lineKey([{ acc: '1106', party: 'p:' + PW1, dr: 2400000, cr: 0 }, { acc: '4101', party: '', dr: 0, cr: 2400000 }, { acc: '5101', party: 'd:' + P, dr: 900000, cr: 0 }, { acc: '2103', party: 'd:' + P, dr: 0, cr: 900000 }]), 'finXlWork → automatic invoice 2 × 1,200,000 = 2,400,000, doctor fee 900,000, balanced voucher');
r = await C('staff', 'finXlWork', { op: 'add', plan: PW1, svc: SW, qty: '150', doc: P, by: 'منشی' }); const A2 = auto(), MW2 = invModel([{ cat: 's', price: 1200000, qty: 2, fee1: 450000 }, { cat: 's', price: 1200000, qty: 99, fee1: 450000 }], 0, 0, 0);
ok(r.ok && r.works?.map(w => w.qty).sort((a, b) => a - b).join() === '2,99' && A2.id === A1.id && A2.total === MW2.total && A2.total === 121200000 && A2.fees === 45450000 && one(`select st from fin_doc where id=${q(A1.doc)}`)?.st === 'void' && accBal('1106', 'p:' + PW1) === 121200000, 'finXlWork: qty 150 is stored as 99; the same automatic invoice is rebuilt (121,200,000, fees 45,450,000), the old voucher void');
const W1 = h.sql(`select id, qty from xl_work where plan=${q(PW1)} order by qty`);
r = await C('surgery', 'finXlWork', { op: 'del', plan: PW1, id: W1[0].id }); ok(r.ok && auto().total === 99 * 1200000 && accBal('1106', 'p:' + PW1) === 118800000, 'finXlWork del (surgery): the invoice drops to 99 × 1,200,000 = 118,800,000');
r = await C('staff', 'finXlWork', { op: 'del', plan: PW1, id: W1[1].id, by: 'منشی' }); const A3 = row(`select * from fin_inv where id=${q(A1.id)}`);
ok(r.ok && r.works?.length === 0 && A3.st === 'void' && one(`select st from fin_doc where id=${q(A3.doc)}`)?.st === 'void' && docLines(A3.doc).every(l => l.live === 0) && accBal('1106', 'p:' + PW1) === 0 && N(`select count(*) n from xl_work where plan=${q(PW1)} and del=1`) === 2, 'finXlWork: last work deleted → automatic invoice and voucher void, 1106 back to 0 (rows soft-deleted)');
c0 = counts(['xl_work', 'fin_inv']);
ok(no(await C('manager', 'finXlWork', { op: 'add', plan: PW1, svc: SW, qty: 1 }), 'ورود مدیر فقط برای دیدن است.') && no(await C('doctor', 'finXlWork', { op: 'add', plan: PW1, svc: SW, qty: 1 }), GATE.doctor) && no(await C('inventory', 'finXlWork', { op: 'add', plan: PW1, svc: SW, qty: 1 }), GATE.inventory), 'finXlWork add: manager / doctor / inventory refused');
ok(no(await C('staff', 'finXlWork', { op: 'add', plan: PW1, svc: 'nope', qty: 1 }), 'خدمت را انتخاب کنید.') && no(await C('staff', 'finXlWork', { op: 'add', plan: PW1, svc: SW, qty: 0 }), 'تعداد را بنویسید.') && no(await C('staff', 'finXlWork', { op: 'add', svc: SW, qty: 1 }), 'پرونده مشخص نیست.'), 'finXlWork: bad service / qty 0 / no file');
await setLock(T); ok(no(await C('staff', 'finXlWork', { op: 'add', plan: PW1, svc: SW, qty: 1 }), 'دوره‌ی حسابداری این روز بسته شده است.'), 'finXlWork: today in a closed period is refused'); await setLock('');
ok(same(counts(['xl_work', 'fin_inv']), c0), 'finXlWork: refused calls wrote nothing');
const PW2 = mkPlan('م۲ بیمار کار ۲'); r = await C('staff', 'finXlWork', { op: 'add', plan: PW2, svc: SW, qty: 1, day: day(-5) }); ok(r.ok && r.day === T && one(`select day from xl_work where plan=${q(PW2)}`)?.day === T, 'finXlWork staff: a sent day is ignored (stored today)');
r = await C('accountant', 'finXlWork', { op: 'add', plan: PW2, svc: SW, qty: 1, day: day(-5) }); ok(r.ok && r.day === day(-5) && one(`select total from fin_inv where plan=${q(PW2)} and day=${q(day(-5))} and by='خودکار' and st='ok'`)?.total === 1200000, 'finXlWork accountant: the day is honoured (auto invoice 1,200,000 on that day)');
r = await C('manager', 'finXlWork', { plan: PW2, all: true }); ok(r.ok && r.works?.length === 2, 'finXlWork list (manager, all days): 2 rows');

// =====================================================================================================================
// 8. finMove — buy / pay / transfer / manual voucher (once by sendId)
// =====================================================================================================================
const FD = () => counts(['fin_doc', 'fin_line']);
r = await C('accountant', 'finMove', { sendId: 'M1', m: { t: 'buy', day: T, acc: '6199', pname: 'فروشنده', amount: '10,000,000', vat: '900,000' } }); const MV1 = r.id;
ok(r.ok && lineKey(docLines(MV1)) === lineKey([{ acc: '6199', party: '', dr: 10000000, cr: 0 }, { acc: '2107', party: '', dr: 900000, cr: 0 }, { acc: '2101', party: 'v:فروشنده', dr: 0, cr: 10900000 }]) && one(`select src from fin_doc where id=${q(MV1)}`)?.src === 'buy', 'finMove buy: Dr 6199 10,000,000 + Dr 2107 900,000 / Cr 2101 10,900,000 (party v:فروشنده)');
c0 = FD(); r = await C('accountant', 'finMove', { sendId: 'M1', m: { t: 'buy', day: T, acc: '6199', pname: 'فروشنده', amount: '10,000,000', vat: '900,000' } }); ok(r.ok && r.id === MV1 && same(FD(), c0), 'finMove: the same sendId again returns the same voucher, nothing new');
r = await C('accountant', 'finMove', { m: { t: 'pay', day: T, acc: '2101', party: 'v:فروشنده', pname: 'فروشنده', from: '110301', amount: '4,000,000' } });
ok(r.ok && lineKey(docLines(r.id)) === lineKey([{ acc: '2101', party: 'v:فروشنده', dr: 4000000, cr: 0 }, { acc: '110301', party: '', dr: 0, cr: 4000000 }]) && accBal('2101', 'v:فروشنده') === -(10900000 - 4000000), 'finMove pay: 4,000,000 to the supplier → 2101 for v:فروشنده = −6,900,000');
r = await C('accountant', 'finMove', { m: { t: 'voucher', day: T, lines: [{ acc: '1101', dr: '1,000,001' }, { acc: '110301', dr: '۲۵۰٬۰۰۰' }, { acc: '2109', cr: '1,250,001' }, { acc: '6199', dr: '0', cr: '' }] } });
ok(r.ok && lineKey(docLines(r.id)) === lineKey([{ acc: '1101', party: '', dr: 1000001, cr: 0 }, { acc: '110301', party: '', dr: 250000, cr: 0 }, { acc: '2109', party: '', dr: 0, cr: 1250001 }]) && one(`select src from fin_doc where id=${q(r.id)}`)?.src === 'man', 'finMove voucher: 1,000,001 + ۲۵۰٬۰۰۰ = 1,250,001, the empty line dropped, src man');
c0 = FD();
for (const [m, tx] of [[{ t: 'voucher', day: T, lines: [{ acc: '1101', dr: '1,000' }, { acc: '110301', cr: '999' }] }, 'سند تراز نیست (جمع بدهکار و بستانکار برابر نیست).'], [{ t: 'xfer', day: T, from: '1101', to: '1101', amount: 5 }, 'دو حساب متفاوت انتخاب کنید.'], [{ t: 'pay', day: T, acc: '2101', from: '1101', amount: '-5' }, 'مبلغ را وارد کنید.'],
  [{ t: 'pay', day: T, acc: '11', from: '1101', amount: 5 }, 'حساب «11» معین یا فعال نیست.'], [{ t: 'buy', day: T, acc: '6199', amount: 5 }, 'تأمین‌کننده و حساب خرید را انتخاب کنید.'], [{ t: 'zz', day: T, amount: 5 }, 'نوع نامعتبر'], [{ t: 'pay', day: '', amount: 5 }, 'تاریخ را درست بنویسید.']])
  ok(no(await C('accountant', 'finMove', { m }), tx), 'finMove refused: ' + tx);
await setLock(T); ok(no(await C('accountant', 'finMove', { m: { t: 'xfer', day: T, from: '1101', to: '110301', amount: 5 } }), 'این دوره بسته شده است؛ تاریخ سند باید بعد از ' + T + ' باشد.'), 'finMove: a closed period is refused'); await setLock('');
for (const [ro, tx] of [['manager', MGRW], ['consultant', FINACC], ['staff', GATE.staff]]) ok(no(await C(ro, 'finMove', { m: { t: 'xfer', day: T, from: '1101', to: '110301', amount: 5 } }), tx), `finMove: ${ro} refused («${tx}»)`);
ok(same(FD(), c0), 'finMove: refused calls wrote no voucher');

// =====================================================================================================================
// 9. finDocVoid — manual vouchers only
// =====================================================================================================================
const tb0 = { a1101: accBal('1101'), a110301: accBal('110301'), a6107: accBal('6107') };
r = await C('accountant', 'finMove', { sendId: 'M-x', m: { t: 'xfer', day: T, from: '1101', to: '110301', amount: '8,000,000', fee: '25,000' } }); const XV = r.id;
ok(r.ok && lineKey(docLines(XV)) === lineKey([{ acc: '110301', party: '', dr: 8000000, cr: 0 }, { acc: '1101', party: '', dr: 0, cr: 8000000 }, { acc: '6107', party: '', dr: 25000, cr: 0 }, { acc: '1101', party: '', dr: 0, cr: 25000 }]) && accBal('1101') === tb0.a1101 - 8025000 && accBal('6107') === tb0.a6107 + 25000, 'finMove xfer: 8,000,000 + fee 25,000 → 1101 −8,025,000, 110301 +8,000,000, 6107 +25,000');
ok(no(await C('accountant', 'finDocVoid', { did: XV, note: '' }), 'علت ابطال را بنویسید.') && no(await C('manager', 'finDocVoid', { did: XV, note: 'x' }), MGRW) && no(await C('consultant', 'finDocVoid', { did: XV, note: 'x' }), FINACC) && one(`select st from fin_doc where id=${q(XV)}`)?.st === 'ok', 'finDocVoid: no reason / manager / consultant refused, the voucher stays');
r = await C('accountant', 'finDocVoid', { did: XV, note: 'test' }); const XD = row(`select st, vnote, vby from fin_doc where id=${q(XV)}`);
ok(r.ok && XD.st === 'void' && XD.vnote === 'test' && XD.vby === 'آزمون accountant' && docLines(XV).length === 4 && docLines(XV).every(l => l.live === 0), 'finDocVoid: void, reason and the accountant\'s name kept, the 4 lines live 0');
ok(accBal('1101') === tb0.a1101 && accBal('110301') === tb0.a110301 && accBal('6107') === tb0.a6107, 'finDocVoid: 1101 / 110301 / 6107 back to exactly the earlier balances');
ok(no(await C('accountant', 'finDocVoid', { did: XV, note: 'x' }), 'سند پیدا نشد.'), 'finDocVoid: twice → not found');
const V2d = one("select doc from fin_inv where id='m2-inv-2'")?.doc; ok(no(await C('accountant', 'finDocVoid', { did: V2d, note: 'x' }), 'این سند خودکار است؛ از همان بخش (صورتحساب، دریافت، چک، هزینه) اصلاح کنید.') && one(`select st from fin_doc where id=${q(V2d)}`)?.st === 'ok', 'finDocVoid: an invoice voucher is automatic → refused, stays ok');
r = await C('accountant', 'finMove', { m: { t: 'rcv', day: day(-2), acc: '2109', from: '1101', amount: '1,111' } }); await setLock(Y);
ok(no(await C('accountant', 'finDocVoid', { did: r.id, note: 'x' }), 'دوره‌ی این سند بسته شده است.') && one(`select st from fin_doc where id=${q(r.id)}`)?.st === 'ok', 'finDocVoid: a voucher in a closed period is refused'); await setLock('');
// rcv with a party: Dr the money account / Cr the counter account carrying the party; dated exactly on the lock day it cannot be voided
const RP = 'v:م۲ دریافت'; r = await C('accountant', 'finMove', { m: { t: 'rcv', day: Y, acc: '2101', party: RP, pname: 'م۲ دریافت', from: '110301', amount: '2,345,679' } }); const RV = r.id;
ok(r.ok && lineKey(docLines(RV)) === lineKey([{ acc: '110301', party: '', dr: 2345679, cr: 0 }, { acc: '2101', party: RP, dr: 0, cr: 2345679 }]) && same(one(`select src, day, st from fin_doc where id=${q(RV)}`), { src: 'rcv', day: Y, st: 'ok' }) && accBal('2101', RP) === -2345679, 'finMove rcv: Dr 110301 2,345,679 / Cr 2101 2,345,679 with the party → 2101 for that party −2,345,679');
await setLock(Y); ok(no(await C('accountant', 'finDocVoid', { did: RV, note: 'x' }), 'دوره‌ی این سند بسته شده است.') && one(`select st from fin_doc where id=${q(RV)}`)?.st === 'ok' && docLines(RV).every(l => l.live === 1) && accBal('2101', RP) === -2345679, 'finDocVoid: a voucher dated exactly on the lock day is refused (day <= lockDay) and stays ok'); await setLock('');
r = await C('accountant', 'finDocVoid', { did: RV, note: 'آزمون' }); ok(r.ok && one(`select st from fin_doc where id=${q(RV)}`)?.st === 'void' && accBal('2101', RP) === 0, 'finDocVoid: once the lock is lifted the rcv voucher is void, the party back to 0');

// =====================================================================================================================
// 10. finChqo — cheques the clinic writes
// =====================================================================================================================
const CQ = () => counts(['fin_chqo', 'fin_doc', 'fin_line']);
r = await C('accountant', 'finChqo', { op: 'new', c: { no: '777', bank: 'bank-main', acc: '2101', amount: '45,000,000', day: T, due: day(20), pname: 'فروشنده', party: 'v:فروشنده' } }); const CH = r.id, ch = () => row(`select * from fin_chqo where id=${q(CH)}`);
ok(r.ok && ch().st === 'wait' && ch().amount === 45000000 && ch().pdoc === '' && lineKey(docLines(ch().doc)) === lineKey([{ acc: '2101', party: 'v:فروشنده', dr: 45000000, cr: 0 }, { acc: '2102', party: 'c:' + CH, dr: 0, cr: 45000000 }]), 'finChqo new: 45,000,000 wait; Dr 2101 (v:فروشنده) / Cr 2102 (c:<id>)');
r = await C('accountant', 'finChqo', { op: 'paid', id: CH, day: T }); const pd = ch().pdoc;
ok(r.ok && ch().st === 'paid' && pd && one(`select src from fin_doc where id=${q(pd)}`)?.src === 'chqp' && lineKey(docLines(pd)) === lineKey([{ acc: '2102', party: 'c:' + CH, dr: 45000000, cr: 0 }, { acc: '110301', party: '', dr: 0, cr: 45000000 }]) && accBal('2102', 'c:' + CH) === 0, 'finChqo paid: Dr 2102 / Cr 110301 (the bank\'s own account, not 1103); 2102 for the cheque = 0');
ok(no(await C('accountant', 'finChqo', { op: 'void', id: CH }), 'اول پاس شدن را برگردانید.'), 'finChqo: a paid cheque cannot be voided');
r = await C('accountant', 'finChqo', { op: 'undo', id: CH }); ok(r.ok && ch().st === 'wait' && ch().pdoc === '' && one(`select st from fin_doc where id=${q(pd)}`)?.st === 'void' && docLines(pd).every(l => l.live === 0) && accBal('2102', 'c:' + CH) === -45000000, 'finChqo undo: the paid voucher is void, back to wait, 2102 −45,000,000 again');
r = await C('accountant', 'finChqo', { op: 'bounce', id: CH }); ok(r.ok && ch().st === 'bounce' && one(`select st from fin_doc where id=${q(ch().doc)}`)?.st === 'void' && accBal('2102', 'c:' + CH) === 0 && accBal('2101', 'v:فروشنده') === -6900000, 'finChqo bounce: issue voucher void → 2102 0 and the supplier is owed 6,900,000 again');
ok(no(await C('accountant', 'finChqo', { op: 'bounce', id: CH }), 'وضعیت نامعتبر') && no(await C('accountant', 'finChqo', { op: 'paid', id: CH }), 'وضعیت این چک «در انتظار» نیست.') && no(await C('accountant', 'finChqo', { op: 'zz', id: CH }), 'عملیات نامعتبر') && no(await C('accountant', 'finChqo', { op: 'undo', id: 'nope' }), 'چک پیدا نشد.'), 'finChqo: bounce twice / paid after bounce / bad op / unknown id');
c0 = CQ(); ok(no(await C('accountant', 'finChqo', { op: 'new', c: { no: '1', bank: 'bank-main', acc: '2101', amount: '0', day: T, due: T } }), 'بانک، شماره، مبلغ، تاریخ صدور، سررسید و طرف حساب را کامل کنید.') && no(await C('accountant', 'finChqo', { op: 'new', c: { no: '1', bank: 'bank-main', acc: '21', amount: 5, day: T, due: T } }), 'حساب «21» معین یا فعال نیست.'), 'finChqo new: amount 0 / a group account refused');
for (const [ro, tx] of [['manager', MGRW], ['consultant', FINACC], ['staff', GATE.staff]]) ok(no(await C(ro, 'finChqo', { op: 'new', c: { no: '1', bank: 'bank-main', acc: '2101', amount: 5, day: T, due: T } }), tx), `finChqo: ${ro} refused («${tx}»)`);
ok(same(CQ(), c0), 'finChqo: refused calls wrote nothing');
const CH2 = (await C('accountant', 'finChqo', { op: 'new', c: { no: '778', bank: BK.id, acc: '2101', amount: '1,234,567', day: T, due: T, pname: 'فروشنده' } })).id, CH3 = (await C('accountant', 'finChqo', { op: 'new', c: { no: '779', bank: BK.id, acc: '2101', amount: '7,654,321', day: T, due: T } })).id;
await setLock(T);
r = await C('accountant', 'finChqo', { op: 'void', id: CH2 }); ok(r.ok && one(`select st from fin_chqo where id=${q(CH2)}`)?.st === 'void' && one(`select d.st from fin_doc d join fin_chqo c on c.doc=d.id where c.id=${q(CH2)}`)?.st === 'void', 'pin (gap): voiding a cheque whose voucher is inside a closed period is allowed (undo/void/bounce do not check the lock)');
ok(no(await C('accountant', 'finChqo', { op: 'paid', id: CH3, day: T }), 'این دوره بسته شده است؛ تاریخ سند باید بعد از ' + T + ' باشد.') && one(`select st from fin_chqo where id=${q(CH3)}`)?.st === 'wait', '… while «paid» on a closed day is refused');
await setLock('');
r = await C('accountant', 'finChqo', { op: 'paid', id: CH3 }); const p3 = one(`select pdoc from fin_chqo where id=${q(CH3)}`)?.pdoc; ok(r.ok && lineKey(docLines(p3)) === lineKey([{ acc: '2102', party: 'c:' + CH3, dr: 7654321, cr: 0 }, { acc: BK.acc, party: '', dr: 0, cr: 7654321 }]) && one(`select day from fin_doc where id=${q(p3)}`)?.day === T, `finChqo paid without a day: due day; Cr the cheque's bank account ${BK.acc}`);

// =====================================================================================================================
// 11. finPayrollSave + 12. finRec
// =====================================================================================================================
await C('accountant', 'finCatSave', { t: 'emp', x: { name: 'کارمند الف', base: '10,000,000', hourly: '50,000', allow: '1,000,000', insured: true } });
await C('accountant', 'finCatSave', { t: 'emp', x: { name: 'کارمند ب', base: '7,000,001', hourly: '33,333', insured: false } });
const E1 = row("select * from fin_emp where name='کارمند الف'"), E2 = row("select * from fin_emp where name='کارمند ب'"); ok(E1.base === 10000000 && E1.hourly === 50000 && E1.allow === 1000000 && E1.insured === 1 && E2.insured === 0, 'finCatSave emp: base / hourly / allow saved as rial integers');
const PR = () => counts(['fin_payroll', 'fin_doc', 'fin_line']);
const row1 = { emp: E1.id, base: '10,000,000', allow: '1,000,000', otH: 10, bonus: '500,000', advance: '200,000', other: '100,000' }, PM1 = payModel({ base: 10000000, allow: 1000000, otH: 10, hourly: 50000, bonus: 500000, advance: 200000, other: 100000, insured: 1 });
r = await C('accountant', 'finPayrollSave', { month: '1405-08', post: true, day: T, rows: [row1, { emp: 'nope', base: 5 }] }); const PR1 = row(`select * from fin_payroll where month='1405-08' and emp=${q(E1.id)}`), PRD = row(`select * from fin_doc where src='payroll' and ref='1405-08' and st='ok'`);
ok(r.ok && r.n === 1 && PR1.gross === PM1.gross && PM1.gross === 12200000 && PR1.net === PM1.net && PM1.net === 9911400 && PR1.st === 'posted' && PRD && PR1.doc === PRD.id, `finPayrollSave post: gross ${PM1.gross}, net ${PM1.net}, posted, linked to the voucher (unknown employee skipped)`);
const sP = 's:' + E1.id, wantPR = [{ acc: '6101', party: sP, dr: PM1.gross, cr: 0 }, { acc: '6102', party: sP, dr: PM1.insR, cr: 0 }, { acc: '2105', party: sP, dr: 0, cr: PM1.insE + PM1.insR }, { acc: '2106', party: sP, dr: 0, cr: PM1.tax }, { acc: '1107', party: sP, dr: 0, cr: 200000 }, { acc: '2109', party: sP, dr: 0, cr: 100000 }, { acc: '2104', party: sP, dr: 0, cr: PM1.net }];
ok(lineKey(docLines(PRD.id)) === lineKey(wantPR) && PM1.insR === 2806000 && PM1.insE + PM1.insR === 3660000 && PM1.tax === 1134600 && docLines(PRD.id).reduce((a, l) => a + l.dr, 0) === 15006000 && docLines(PRD.id).reduce((a, l) => a + l.cr, 0) === 15006000, 'finPayrollSave voucher: 6101 12,200,000 + 6102 2,806,000 = 2105 3,660,000 + 2106 1,134,600 + 1107 200,000 + 2109 100,000 + 2104 9,911,400 (15,006,000)');
ok(same(J(PR1.data, {}).ot, 700000) && J(PR1.data, {}).base === 10000000, 'finPayrollSave: data keeps the row (ot 10 h × 50,000 × 1.4 = 700,000)');
c0 = PR(); ok(no(await C('accountant', 'finPayrollSave', { month: '1405-08', post: true, day: T, rows: [row1] }), 'ردیفی برای ثبت نیست.') && same(PR(), c0), 'finPayrollSave: posting the same month again → nothing to post, no second voucher');
r = await C('accountant', 'finPayrollSave', { month: '1405-08', rows: [{ emp: E2.id, base: '7,000,001', otH: '2.5' }] }); const PM2 = payModel({ base: 7000001, allow: 0, otH: 2.5, hourly: 33333, bonus: 0, advance: 0, other: 0, insured: 0 }), PR2 = row(`select * from fin_payroll where month='1405-08' and emp=${q(E2.id)}`);
ok(r.ok && PR2.st === 'draft' && PR2.doc === '' && J(PR2.data).ot === PM2.ot && PM2.ot === 116665 && PR2.gross === PM2.gross && PR2.gross === 7116666 && J(PR2.data).tax === 711667 && PR2.net === PM2.net && PM2.net === 6404999, 'pin: finPayrollSave draft: ot = round(2.5 × 33,333 × 1.4) = 116,665 (float 116665.4999…, not 116,666); uninsured → tax 711,667 only; net 6,404,999');
r = await C('accountant', 'finPayrollSave', { month: '1405-08', rows: [{ emp: E2.id, otH: '2.5' }] }); const PR2b = row(`select * from fin_payroll where month='1405-08' and emp=${q(E2.id)}`), PM2b = payModel({ base: 0, allow: 0, otH: 2.5, hourly: 33333, bonus: 0, advance: 0, other: 0, insured: 0 });
ok(r.ok && PR2b.id === PR2.id && J(PR2b.data).base === 0 && PR2b.gross === PM2b.gross && PR2b.gross === 116665 && PR2b.net === PM2b.net && PM2b.net === 116665 - 11667, 'pin: a row without base saves base 0 (not the employee\'s base): gross 116,665, tax 11,667, net 104,998 (same row id)');
c0 = PR(); await setLock(T); ok(no(await C('accountant', 'finPayrollSave', { month: '1405-08', post: true, day: T, rows: [{ emp: E2.id, base: 5 }] }), 'این دوره بسته شده است؛ تاریخ سند باید بعد از ' + T + ' باشد.') && same(PR(), c0) && one(`select gross from fin_payroll where id=${q(PR2.id)}`)?.gross === 116665, 'finPayrollSave: a closed period → refused, and not even the draft row is changed'); await setLock('');
ok(no(await C('accountant', 'finPayrollSave', { month: '1405/08', rows: [] }), 'ماه نامعتبر') && no(await C('accountant', 'finPayrollSave', { month: '1405-08', post: true, rows: [] }), 'تاریخ سند حقوق را بنویسید.'), 'finPayrollSave: bad month / post without a day');
for (const [ro, tx] of [['manager', MGRW], ['consultant', FINACC], ['staff', GATE.staff]]) ok(no(await C(ro, 'finPayrollSave', { month: '1405-09', rows: [{ emp: E1.id, base: 1 }] }), tx), `finPayrollSave: ${ro} refused («${tx}»)`);
ok(same(PR(), c0), 'finPayrollSave: refused calls wrote nothing');
// finRec: the reconciliation tick on one line — no money moves
const L2104 = h.sql(`select id from fin_line where doc=${q(PRD.id)} and acc='2104'`)?.[0]?.id, tot = () => one('select sum(dr) dr, sum(cr) cr, sum(live) lv from fin_line'), t0 = tot(), lb = one(`select acc, dr, cr, live from fin_line where id=${q(L2104)}`);
r = await C('accountant', 'finRec', { lid: L2104, on: 1 }); ok(r.ok && N(`select rec n from fin_line where id=${q(L2104)}`) === 1 && N(`select sum(rec) n from fin_line where doc=${q(PRD.id)}`) === 1 && same(one(`select acc, dr, cr, live from fin_line where id=${q(L2104)}`), lb) && same(tot(), t0), 'finRec on: only that line is ticked; acc / dr / cr / live and the journal totals unchanged');
r = await C('accountant', 'finRec', { lid: L2104, on: 0 }); ok(r.ok && N(`select rec n from fin_line where id=${q(L2104)}`) === 0, 'finRec off');
for (const [ro, tx] of [['manager', MGRW], ['consultant', FINACC], ['staff', GATE.staff]]) ok(no(await C(ro, 'finRec', { lid: L2104, on: 1 }), tx), `finRec: ${ro} refused («${tx}»)`);
ok(N(`select rec n from fin_line where id=${q(L2104)}`) === 0, 'finRec: refused calls did not tick it');
r = await C('accountant', 'finRec', { lid: 'nope', on: 1 }); ok(r.ok && N('select sum(rec) n from fin_line') === 0, 'pin: finRec with an unknown line id answers ok and changes nothing');
// the payroll voucher is manual: voiding it reopens the month
r = await C('accountant', 'finDocVoid', { did: PRD.id, note: 'اصلاح حقوق' }); ok(r.ok && same(one(`select st, doc from fin_payroll where id=${q(PR1.id)}`), { st: 'draft', doc: '' }) && docLines(PRD.id).every(l => l.live === 0), 'finDocVoid payroll: the month row goes back to draft, its voucher lines live 0');

// =====================================================================================================================
// 13. expDel — soft delete of an expense, its voucher follows
// =====================================================================================================================
r = await C('accountant', 'expAdd', { e: { day: T, amount: '3,450,000', cat: 'rent', pay: 'cash', note: 'اجاره آزمون' }, sendId: sid() }); const EX = row("select * from exp where note='اجاره آزمون'");
await sync(); const exDoc = row(`select id from fin_doc where src='exp' and ref=${q(EX.id)} and st='ok'`); const cd0 = await C('accountant', 'cashDay', { day: T });
ok(r.ok && EX.amount === 3450000 && exDoc && lineKey(docLines(exDoc.id)) === lineKey([{ acc: '6103', party: '', dr: 3450000, cr: 0 }, { acc: '1101', party: '', dr: 0, cr: 3450000 }]) && cd0.exps.some(e => e.id === EX.id), 'expAdd «3,450,000» rent cash → voucher Dr 6103 / Cr 1101 3,450,000; listed in the cash day');
r = await C('consultant', 'expDel', { eid: EX.id }); const cd1 = await C('accountant', 'cashDay', { day: T }); await sync();
ok(r.ok && one(`select del from exp where id=${q(EX.id)}`)?.del === 1 && one(`select amount from exp where id=${q(EX.id)}`)?.amount === 3450000 && cd1.cashOut === cd0.cashOut - 3450000 && cd1.expected === cd0.expected + 3450000, 'expDel (consultant): del = 1, amount kept, the day\'s cash out drops by exactly 3,450,000');
ok(one(`select st, vby from fin_doc where id=${q(exDoc.id)}`)?.st === 'void' && docLines(exDoc.id).every(l => l.live === 0) && N(`select count(*) n from fin_doc where src='exp' and ref=${q(EX.id)} and st='ok'`) === 0, 'expDel + sync: the expense voucher is void, lines live 0, no new one');
ok(no(await C('accountant', 'expDel', { eid: EX.id }), 'پیدا نشد.') && no(await C('accountant', 'expDel', { eid: 'nope' }), 'پیدا نشد.'), 'expDel: twice / unknown id → not found');
const D3 = day(-3); await C('accountant', 'expAdd', { e: { day: D3, amount: '777,777', cat: 'bills', pay: 'bank', note: 'قبض آزمون' } }); const EX2 = one("select id from exp where note='قبض آزمون'")?.id;
r = await C('accountant', 'cashClose', { day: D3, counted: '0', by: 'حسابدار' }); ok(r.ok && r.diff === 0, 'cashClose ' + D3 + ' (bank expense only, diff 0)');
ok(no(await C('consultant', 'expDel', { eid: EX2 }), 'صندوق آن روز بسته شده است؛ ثبت یا حذف هزینه‌ی آن روز فقط با حسابدار ممکن است.') && no(await C('manager', 'expDel', { eid: EX2 }), 'صندوق آن روز بسته شده است؛ ثبت یا حذف هزینه‌ی آن روز فقط با حسابدار ممکن است.') && one(`select del from exp where id=${q(EX2)}`)?.del === 0, 'expDel: a closed cash day is refused for consultant / manager, the row stays');
ok((await C('accountant', 'expDel', { eid: EX2 })).ok && one(`select del from exp where id=${q(EX2)}`)?.del === 1, 'expDel: the accountant may delete it');
await C('accountant', 'expAdd', { e: { day: day(-2), amount: '12,345', cat: 'other', pay: 'cash', note: 'قفل آزمون' } }); const EX3 = one("select id from exp where note='قفل آزمون'")?.id; await setLock(day(-2));
ok(no(await C('accountant', 'expDel', { eid: EX3 }), 'این دوره‌ی حسابداری بسته شده است.') && one(`select del from exp where id=${q(EX3)}`)?.del === 0, 'expDel: a closed period is refused (even for the accountant)'); await setLock('');
for (const [ro, tx] of [['staff', GATE.staff], ['doctor', GATE.doctor], ['inventory', GATE.inventory], ['surgery', GATE.surgery]]) ok(no(await C(ro, 'expDel', { eid: EX3 }), tx), `expDel: ${ro} refused («${tx}»)`);
ok(one(`select del from exp where id=${q(EX3)}`)?.del === 0, 'expDel: refused calls deleted nothing');

// =====================================================================================================================
// 14. invSup  15. invRecv  16. invCount  17. invItem  18. invBudget  19. inv3 consign  20. invReport
// =====================================================================================================================
const IV = () => counts(['inv_items', 'inv_moves', 'inv_sup', 'inv_cnt']);
r = await C('inventory', 'invSup', { s: { name: 'Sup A', phone: '۰۹۱۲' } }); const SUA = r.id, sup = id => one(`select * from inv_sup where id=${q(id)}`);
ok(r.ok && same((({ name, phone, act }) => ({ name, phone, act }))(sup(SUA)), { name: 'Sup A', phone: '0912', act: 1 }), 'invSup: new supplier, Persian phone digits converted');
const au0 = N("select count(*) n from audit where action='invSup'"); r = await C('inventory', 'invSup', { s: { name: ' sup  a ' } });
ok(r.ok && r.same === 1 && r.id === SUA && N("select count(*) n from inv_sup where name like '%sup%' collate nocase") === 1 && N("select count(*) n from audit where action='invSup'") === au0, 'invSup: the same name (case / spaces) returns the same supplier, no row, no audit');
const at0 = sup(SUA).at; r = await C('inventory', 'invSup', { s: { id: SUA, name: 'Sup B', act: false } }); ok(r.ok && r.id === SUA && sup(SUA).name === 'Sup B' && sup(SUA).act === 0 && sup(SUA).at === at0, 'invSup edit: same id, renamed, switched off, «at» kept');
c0 = IV(); ok(no(await C('inventory', 'invSup', { s: { id: 'nope', name: 'x' } }), 'تأمین‌کننده پیدا نشد.') && no(await C('inventory', 'invSup', { s: {} }), 'نام تأمین‌کننده را بنویسید.') && no(await C('manager', 'invSup', { s: { name: 'Sup Z' } }), MGRW) && no(await C('consultant', 'invSup', { s: { name: 'Sup Z' } }), ONLY) && no(await C('staff', 'invSup', { s: { name: 'Sup Z' } }), GATE.staff) && same(IV(), c0), 'invSup: unknown id / no name / manager / consultant / staff refused, no rows');
const SUC = (await C('inventory', 'invSup', { s: { name: 'Sup C' } })).id;
// receipts: moving average valuation
const spec1 = { kind: 'fix', b: 'M2Brand', sys: 'S', d: '4', l: '10' }, item = id => row(`select qty, val, avg, cq, min, unit, act from inv_items where id=${q(id)}`), mv = (id, type) => h.sql(`select delta, qty, cost, val, price, sup, inv, cu from inv_moves where item=${q(id)}${type ? ' and type=' + q(type) : ''} order by rowid`);
let fixIn = 0, sutIn = 0;
r = await C('inventory', 'invRecv', { sendId: 'r1', r: { lines: [{ spec: spec1, n: 2, price: '1,000,000' }] } }); const I1 = r.id; fixIn += 2000000;
ok(r.ok && r.total === 2000000 && r.n === 1 && same(item(I1), { ...item(I1), qty: 2, val: 2000000, avg: 1000000 }) && same(mv(I1, 'in').map(m => [m.delta, m.qty, m.cost, m.val, m.price]), [[2, 2, 1000000, 2000000, 1000000]]), 'invRecv: 2 × 1,000,000 → qty 2, value 2,000,000, average 1,000,000');
c0 = IV(); const rr = await C('inventory', 'invRecv', { sendId: 'r1', r: { lines: [{ spec: spec1, n: 2, price: '1,000,000' }] } }); ok(same(rr, r) && same(IV(), c0), 'invRecv: the same sendId again = the first reply, no rows');
r = await C('inventory', 'invRecv', { r: { sup: SUC, inv: 'F1', lines: [{ item: I1, n: 3, price: '1,600,000' }, { item: I1, n: 1, price: 2000000 }] } }); fixIn += 6800000;
ok(r.ok && r.total === 6800000 && item(I1).qty === 6 && item(I1).val === 8800000 && Math.abs(item(I1).avg - 8800000 / 6) < 1e-6 && same(mv(I1, 'in').slice(1).map(m => [m.delta, m.val, m.sup, m.inv]), [[3, 4800000, SUC, 'F1'], [1, 2000000, SUC, 'F1']]), 'invRecv two lines on one item: 3 × 1,600,000 + 1 × 2,000,000 → value 8,800,000, qty 6, average 8,800,000 / 6');
r = await C('inventory', 'invReport', { kind: 'stock', f: { item: I1 } }); ok(r.ok && r.rows?.length === 1 && same((({ qty, cost, val }) => ({ qty, cost, val }))(r.rows[0] || {}), { qty: 6, cost: 1466667, val: 8800000 }), 'invReport stock at a fractional average: cost = round(1,466,666.67) = 1,466,667 (not floored), qty 6, value 8,800,000');
r = await C('inventory', 'invMove', { type: 'out', item: I1, n: 8, note: 'آزمون کسری' }); ok(r.ok && item(I1).qty === -2 && item(I1).val === 0 && mv(I1, 'out')?.[0]?.val === -8800000, 'invMove out 8 of 6: the move that empties the item takes the whole value (−8,800,000), qty −2');
r = await C('inventory', 'invRecv', { r: { sup: SUC, inv: 'F2', lines: [{ item: I1, n: 5, price: '1,200,000' }] } }); fixIn += 6000000; const adj1 = mv(I1, 'adj');
ok(r.ok && same(item(I1), { ...item(I1), qty: 3, val: 3600000, avg: 1200000 }) && adj1.length === 1 && adj1[0].delta === 0 && adj1[0].val === Math.round(3 * 1200000) - 6000000 && N(`select sum(val) n from inv_moves where item=${q(I1)}`) === item(I1).val, 'invRecv over a deficit: 5 × 1,200,000 → qty 3, value 3 × 1,200,000 = 3,600,000, one correction move −2,400,000; Σ move values = item value');
c0 = IV(); r = await C('inventory', 'invRecv', { r: { sup: SUC, inv: 'F1', lines: [{ item: I1, n: 1, price: 1 }] } }); ok(no(r, 'این شماره فاکتور برای این تأمین‌کننده قبلاً ثبت شده است.') && r.dup === 1 && same(IV(), c0), 'invRecv: the same supplier + invoice number again → dup, no rows');
r = await C('inventory', 'invRecv', { r: { sup: SUC, inv: 'F1', again: 1, lines: [{ spec: { kind: 'other', name: 'بخیه آزمون' }, n: 4, price: '250,000' }] } }); const I2 = r.id; sutIn += 1000000;
ok(r.ok && same(item(I2), { ...item(I2), qty: 4, val: 1000000, avg: 250000 }), 'invRecv with «again»: accepted (new item 4 × 250,000)');
c0 = IV(); r = await C('inventory', 'invRecv', { r: { lines: [{ spec: { kind: 'other', name: 'قلم نو' }, n: 1, price: 5 }, { item: I1, n: 1, price: '-5' }] } }); ok(no(r, 'ردیف 2: قیمت واحد را درست وارد کنید.') && same(IV(), c0) && !one("select id from inv_items where name='قلم نو'"), 'invRecv: a bad price on row 2 → nothing written (not even row 1\'s new item)');
ok(no(await C('inventory', 'invRecv', { r: { day: day(1), lines: [{ item: I1, n: 1 }] } }), 'تاریخ رسید باید امروز یا حداکثر ۳۰ روز قبل باشد.') && no(await C('inventory', 'invRecv', { r: { lines: [{ item: I1, n: 0 }] } }), 'ردیف 1: تعداد را درست وارد کنید.'), 'invRecv: a future day / qty 0 refused');
for (const [ro, tx] of [['consultant', ONLY], ['manager', MGRW], ['accountant', GATE.accountant], ['staff', GATE.staff]]) ok(no(await C(ro, 'invRecv', { r: { lines: [{ item: I1, n: 1, price: 1 }] } }), tx), `invRecv: ${ro} refused («${tx}»)`);
ok(same(IV(), c0), 'invRecv: refused calls wrote nothing');
r = await C('inventory', 'invPo', { op: 'new', sendId: sid(), po: { sup: SUC, lines: [{ item: I2, n: 3, price: '250,000' }] } }); const PO = r.id;
r = await C('inventory', 'invRecv', { r: { po: PO, lines: [{ item: I2, n: 3, price: '250,000' }] } }); sutIn += 750000;
ok(r.ok && one(`select st from inv_po where id=${q(PO)}`)?.st === 'received' && item(I2).qty === 7 && item(I2).val === 1750000 && no(await C('inventory', 'invRecv', { r: { po: PO, lines: [{ item: I2, n: 1 }] } }), 'این سفارش خرید کامل دریافت شده است.'), 'invRecv on a purchase order of 3: received; the order cannot be received again');
// stock count
r = await C('inventory', 'invRecv', { r: { lines: [{ spec: { kind: 'fix', b: 'M2Count', d: '3.5', l: '8' }, n: 10, price: '100,000' }] } }); const I3 = r.id; fixIn += 1000000;
r = await C('inventory', 'invCount', { sendId: 'c1', c: { note: 'ماهانه', lines: [{ item: I3, n: 7 }, { item: I3, n: 2 }, { item: 'nope', n: 1 }] } }); const CNT = r.id, cm = () => h.sql(`select delta, qty, cost, val, cid, note from inv_moves where item=${q(I3)} and type='adj' order by rowid`);
ok(r.ok && r.n === 1 && r.diff === 1 && cm().length === 1 && same((({ delta, qty, cost, val, cid }) => ({ delta, qty, cost, val, cid }))(cm()[0]), { delta: -3, qty: 7, cost: 100000, val: -300000, cid: CNT }) && cm()?.[0]?.note === 'انبارگردانی — ماهانه' && item(I3).qty === 7 && item(I3).val === 700000, 'invCount 10 → 7: one adj move −3 at 100,000 = −300,000; item value 700,000');
ok(same(J(one(`select lines from inv_cnt where id=${q(CNT)}`)?.lines), [{ item: I3, sys: 10, cnt: 7 }]), 'invCount: the duplicate and the unknown line are ignored');
ok(same(one(`select note, day from inv_cnt where id=${q(CNT)}`), { note: 'ماهانه', day: T }), 'invCount: the count session keeps its note «ماهانه» and today\'s day');
r = await C('inventory', 'invCount', { sendId: 'c1', c: { lines: [{ item: I3, n: 1 }] } }); ok(r.ok && r.id === CNT && cm().length === 1, 'invCount: the same sendId again = the first count, no new move');
r = await C('inventory', 'invCount', { c: { lines: [{ item: I3, n: '9.9' }] } }); ok(r.ok && cm()?.[1]?.delta === 2 && cm()?.[1]?.val === 200000 && item(I3).qty === 9 && item(I3).val === 900000, 'invCount up: «9.9» is read as 9 → +2 × 100,000 = +200,000');
const CNT0 = (await C('inventory', 'invCount', { c: { lines: [{ item: I3, n: 0 }, { item: I2, n: 7 }] } })); ok(CNT0.ok && CNT0.n === 2 && CNT0.diff === 1 && cm().length === 3 && cm()[2].val === -900000 && item(I3).val === 0 && item(I3).qty === 0 && item(I2).qty === 7, 'invCount to 0: the move takes the whole remaining value (−900,000); a line without difference is kept but no move');
c0 = IV(); ok(no(await C('inventory', 'invCount', { c: { lines: [{ item: I2, n: -1 }] } }), 'تعداد شمارش‌شده‌ی «بخیه آزمون» نامعتبر است.') && no(await C('inventory', 'invCount', { c: { lines: [] } }), 'هیچ قلمی شمارش نشده است.') && no(await C('inventory', 'invCount', { c: { lines: [{ item: 'nope', n: 1 }] } }), 'هیچ قلمی شمارش نشده است.'), 'invCount: −1 / no lines / only unknown items refused');
for (const [ro, tx] of [['accountant', GATE.accountant], ['manager', MGRW], ['consultant', ONLY]]) ok(no(await C(ro, 'invCount', { c: { lines: [{ item: I2, n: 1 }] } }), tx), `invCount: ${ro} refused («${tx}»)`);
ok(same(IV(), c0) && item(I2).qty === 7, 'invCount: refused calls changed nothing');
// item settings
const it2 = item(I2); r = await C('inventory', 'invItem', { id: I2, min: '۵', unit: 'جعبه' }); ok(r.ok && same(item(I2), { ...it2, min: 5, unit: 'جعبه' }), 'invItem: min «۵» = 5, unit جعبه; qty / value / average unchanged');
r = await C('inventory', 'invItem', { id: I2 }); ok(r.ok && item(I2).min === 0 && item(I2).unit === 'جعبه', 'pin: invItem without min resets min to 0 (unit kept)');
ok(no(await C('inventory', 'invItem', { id: I2, hide: 1 }), 'قلمی که موجودی دارد حذف نمی‌شود؛ اول موجودی را صفر کنید.') && item(I2).act === 1, 'invItem: an item with stock cannot be hidden');
ok((await C('inventory', 'invItem', { id: I3, hide: 1 })).ok && item(I3).act === 0 && (await C('inventory', 'invItem', { id: I3, min: 1 })).ok && item(I3).act === 1 && item(I3).min === 1, 'invItem: an empty item is hidden; a later save without hide shows it again (pin)');
const au1 = N("select count(*) n from audit where action='invItem'");
for (const [ro, tx] of [['manager', MGRW], ['accountant', GATE.accountant], ['consultant', 'ثبت ورود و خروج انبار فقط با ورود انباردار ممکن است.'], ['staff', GATE.staff]]) ok(no(await C(ro, 'invItem', { id: I2, min: 9 }), tx), `invItem: ${ro} refused («${tx}»)`);
ok(no(await C('inventory', 'invItem', { id: 'nope' }), 'این قلم در انبار پیدا نشد.') && item(I2).min === 0 && N("select count(*) n from audit where action='invItem'") === au1, 'invItem: unknown id refused; refused calls changed nothing and wrote no audit row');
// budget
const BUD = () => h.sql("select month, grp, amount from inv_budget where month='1405-08' order by grp");
r = await C('accountant', 'invBudget', { rows: [{ month: '1405-08', grp: 'fix', amount: '۱۲,۵۰۰,۰۰۰' }, { month: '1405-08', grp: 'sut', amount: 2500000.6 }] });
ok(r.ok && r.n === 2 && same(BUD().map(b => [b.grp, b.amount]), [['fix', 12500000], ['sut', 2500001]]), 'invBudget (accountant): fix «۱۲,۵۰۰,۰۰۰» = 12,500,000; sut 2,500,000.6 rounds to 2,500,001');
r = await C('manager', 'invBudget', { rows: [{ month: '1405-08', grp: 'fix', amount: 0 }] }); ok(r.ok && same(BUD().map(b => b.grp), ['sut']), 'invBudget (manager): amount 0 deletes fix, sut stays');
r = await C('inventory', 'invBudget', { rows: [{ month: '1405-08', grp: 'fix', amount: '12,500,000' }] }); ok(r.ok && BUD().length === 2, 'invBudget (inventory): fix again');
const b0 = BUD(); ok(no(await C('accountant', 'invBudget', { rows: [{ month: '1405-08', grp: 'hc', amount: 5 }, { month: '1405-08', grp: 'xx', amount: 5 }] }), 'ماه یا گروه نامعتبر است.') && no(await C('accountant', 'invBudget', { rows: [{ month: '1405-08', grp: 'hc', amount: 5 }, { month: '1405-08', grp: 'mem', amount: -5 }] }), 'مبلغ بودجه نامعتبر است.') && no(await C('accountant', 'invBudget', { rows: [] }), 'چیزی برای ذخیره نیست.') && same(BUD(), b0), 'invBudget: one bad row (group / negative) rejects the whole request, nothing saved');
for (const [ro, tx] of [['staff', GATE.staff], ['consultant', ONLY], ['surgery', GATE.surgery], ['doctor', GATE.doctor]]) ok(no(await C(ro, 'invBudget', { rows: [{ month: '1405-08', grp: 'oth', amount: 1 }] }), tx), `invBudget: ${ro} refused («${tx}»)`);
ok(same(BUD(), b0), 'invBudget: refused calls saved nothing');
// consignment (inv3 op consign) — read by accountant / manager, written by inventory
await C('inventory', 'invMove', { type: 'adj', spec: { kind: 'fix', b: 'M2Cons', d: '4', l: '12' }, n: 0 }); const ICN = one("select id from inv_items where b='M2Cons'")?.id;
r = await C('inventory', 'inv3', { op: 'cin', item: ICN, n: 5, sup: SUC, price: 1200000 }); ok(r.ok && same((({ qty, cq }) => ({ qty, cq }))(item(ICN)), { qty: 5, cq: 5 }) && mv(ICN, 'in')?.[0]?.val === 0 && mv(ICN, 'in')?.[0]?.price === 1200000, 'inv3 cin: 5 consigned units (qty 5, cq 5), receipt value 0, price 1,200,000 kept');
r = await C('inventory', 'invMove', { type: 'out', item: ICN, n: 3 }); ok(r.ok && mv(ICN, 'out')?.[0]?.cu === 3 && mv(ICN, 'out')?.[0]?.val === null && item(ICN).cq === 2 && item(ICN).qty === 2, 'invMove out 3: 3 consigned units used (cu 3), cq 2');
r = await C('inventory', 'inv3', { op: 'cset', item: ICN, n: 1, price: 1200000 }); ok(r.ok && N(`select count(*) n from inv_cset where item=${q(ICN)} and n=1 and price=1200000 and sup=${q(SUC)}`) === 1, 'inv3 cset: 1 unit settled with the supplier at 1,200,000');
await C('inventory', 'invMove', { type: 'adj', spec: { kind: 'fix', b: 'M2Cons2', d: '4', l: '12' }, n: 0 }); const ICN2 = one("select id from inv_items where b='M2Cons2'")?.id;
await C('inventory', 'inv3', { op: 'cin', item: ICN2, n: 1, sup: SUC, price: '1,200,000' }); ok(mv(ICN2, 'in')?.[0]?.price === 1, 'pin: inv3 cin price «1,200,000» is stored as 1 (parseInt stops at the comma)');
ok(no(await C('inventory', 'inv3', { op: 'cin', item: ICN, n: 0, sup: SUC }), 'تعداد را درست وارد کنید.') && no(await C('inventory', 'inv3', { op: 'cin', item: ICN, n: 1 }), 'تأمین‌کننده‌ی امانی را انتخاب کنید.') && no(await C('inventory', 'inv3', { op: 'cin', item: 'nope', n: 1, sup: SUC }), 'قلم پیدا نشد.'), 'inv3 cin: qty 0 / no supplier / unknown item refused');
r = await C('accountant', 'inv3', { op: 'consign' }); const CR = r.ok && r.rows?.find(x => x.item === ICN), CR2 = r.ok && r.rows?.find(x => x.item === ICN2);
ok(r.ok && CR && same((({ cq, used, settled, owed, price, val, sup }) => ({ cq, used, settled, owed, price, val, sup }))(CR), { cq: 2, used: 3, settled: 1, owed: 3 - 1, price: 1200000, val: (3 - 1) * 1200000, sup: 'Sup C' }), 'inv3 consign (accountant): cq 2, used 3, settled 1, owed 2, price 1,200,000, value 2,400,000');
ok(CR2 && CR2.cq === 1 && CR2.owed === 0 && CR2.price === 1 && CR2.val === 0 && r.hist?.length === 1 && r.hist[0].n === 1 && r.hist[0].supName === 'Sup C' && r.to === T, 'inv3 consign: the second item (price 1, nothing owed) and the one settlement in the history');
r = await C('accountant', 'inv3', { op: 'consign', from: day(1), to: day(2) }); const CRf = r.rows?.find(x => x.item === ICN); ok(r.ok && CRf.used === 0 && CRf.settled === 0 && CRf.owed === 2 && CRf.val === 2400000 && r.hist?.length === 0, 'inv3 consign in a later range: used / settled 0 in the range, owed (all time) still 2 = 2,400,000');
ok((await C('manager', 'inv3', { op: 'consign' })).ok && no(await C('manager', 'inv3', { op: 'cin', item: ICN, n: 1, sup: SUC }), 'این کار فقط با ورود انباردار ممکن است.') && no(await C('accountant', 'inv3', { op: 'cset', item: ICN, n: 1 }), 'این کار فقط با ورود انباردار ممکن است.'), 'inv3: the manager reads the consignment report, but manager / accountant cannot receive or settle');
for (const [ro, tx] of [['staff', GATE.staff], ['doctor', GATE.doctor], ['consultant', ONLY]]) ok(no(await C(ro, 'inv3', { op: 'consign' }), tx), `inv3 consign: ${ro} refused («${tx}»)`);
ok(item(ICN).cq === 2 && N(`select count(*) n from inv_cset where item=${q(ICN)}`) === 1, 'inv3: refused calls changed nothing');
// reports (read-only)
const TABLES = h.sql("select name from sqlite_master where type='table' and name<>'kv' and name not like 'sqlite_%'").map(x => x.name), before = counts(TABLES);
r = await C('inventory', 'invReport', { kind: 'value', from: T, to: T, f: { item: I1 } }); const vr = r.ok && r.rows?.[0];
ok(r.ok && r.rows?.length === 1 && vr.grp === 'fix' && vr.open === 0 && vr.buy === 2000000 + 6800000 + 6000000 && vr.cogs === 8800000 && vr.adj === -2400000 && vr.ret === 0 && vr.close === item(I1).val && vr.close === 3600000 && vr.diff === 0 && r.ok, 'invReport value (item 1): open 0 + buy 14,800,000 − cogs 8,800,000 + adj −2,400,000 = close 3,600,000, diff 0');
r = await C('accountant', 'invReport', { kind: 'value', from: T, to: T }); const allVal = N('select coalesce(sum(val),0) n from inv_moves'), itemsVal = N('select coalesce(sum(val),0) n from inv_items');
ok(r.ok && r.total?.close === allVal && allVal === itemsVal && r.total?.diff === 0 && r.total?.buy === N(`select coalesce(sum(val),0) n from inv_moves where type='in' and day=${q(T)}`) && r.total?.open === N(`select coalesce(sum(val),0) n from inv_moves where day<${q(T)}`), `invReport value (all): close ${allVal} = Σ move values = Σ item values; buy = today's receipts; diff 0`);
r = await C('manager', 'invReport', { kind: 'kardex', from: T, to: T, f: { item: I1 } }); const kl = r.ok && r.rows?.[r.rows?.length - 1];
ok(r.ok && r.rows?.length === 6 && kl.runv === 3600000 && kl.bal === 3 && r.close.q === 3 && r.close.v === 3600000 && r.open.q === 0, 'invReport kardex (manager): 6 moves, running value 3,600,000 and qty 3 at the end');
r = await C('inventory', 'invReport', { kind: 'stock', f: { item: I1 } }); ok(r.ok && same((({ qty, cost, val }) => ({ qty, cost, val }))(r.rows?.[0] || {}), { qty: 3, cost: 1200000, val: 3600000 }), 'invReport stock: qty 3, cost round(avg) 1,200,000, value 3,600,000');
r = await C('inventory', 'invReport', { kind: 'count', from: T, to: T }); const cs = r.ok && r.sess?.find(s => s.cid === CNT);
ok(r.ok && cs && cs.nd === 1 && cs.val === -300000 && r.rows?.find(x => x.cid === CNT)?.diff === -3 && r.sess?.find(s => s.cid === CNT0.id)?.val === -900000, 'invReport count: the first session diff −3 = −300,000; the to-zero session −900,000');
r = await C('accountant', 'invReport', { kind: 'bud', from: T, to: T, p: { months: [{ k: '1405-08', from: T, to: T }] } }); const bf = r.ok && r.rows?.find(x => x.grp === 'fix'), bs = r.ok && r.rows?.find(x => x.grp === 'sut');
ok(r.ok && bf && bf.bud === 12500000 && bf.act === fixIn && bf.var === fixIn - 12500000 && fixIn === 15800000 && bf.pct === 126.4, `invReport bud fix: budget 12,500,000, actual ${fixIn} (all fix receipts today), pct 126.4 (15,800,000 / 12,500,000, one decimal)`);
ok(bs && bs.bud === 2500001 && bs.act === sutIn && sutIn === 1750000 && bs.var === -750001 && bs.pct === 70, 'invReport bud sut: 2,500,001 budget, 1,750,000 actual → −750,001, 70%');
ok(no(await C('inventory', 'invReport', { kind: 'zz' }), 'نوع گزارش نامعتبر است.') && no(await C('inventory', 'invReport', { kind: 'value', from: day(1), to: T }), 'تاریخ «از» بعد از «تا» است.') && no(await C('inventory', 'invReport', { kind: 'kardex' }), 'برای کاردکس یک قلم را انتخاب کنید.') && no(await C('inventory', 'invReport', { kind: 'bud' }), 'ماه‌ها مشخص نیست.'), 'invReport: bad kind / from > to / kardex without item / budget without months');
for (const [ro, tx] of [['staff', GATE.staff], ['doctor', GATE.doctor], ['consultant', ONLY], ['surgery', GATE.surgery]]) ok(no(await C(ro, 'invReport', { kind: 'value' }), tx), `invReport: ${ro} refused («${tx}»)`);
ok(same(counts(TABLES), before), 'invReport / inv3 consign: no table changed row count (read-only)');

// =====================================================================================================================
// 21. m50PayMode — «نقدی کامل» and back
// =====================================================================================================================
const pay0 = { cs: '50', cp: '50', disc: '', opt: '3', n1: '2' }, M5 = mkPlan('م۲ نقدی', { total: 1000000, pay: { ...pay0 }, parts: { S: 400000, P: 600000 } });
const ev = (id, kind) => h.sql(`select detail from events where plan=${q(id)} and kind=${q(kind)} order by at`);
r = await C('staff', 'm50PayMode', { id: M5, mode: 'cash', total: 950000, parts: { S: 1, P: 2 } }); let pr = planRow(M5), dd = J(pr.data), s2 = Math.round(1 * 950000 / 3);
ok(r.ok && r.mode === 'cash' && r.total === 950000 && pr.total === 950000 && same(dd.parts, { S: s2, P: 950000 - s2 }) && s2 === 316667 && dd.parts.S + dd.parts.P === 950000, 'm50PayMode cash: total 950,000, parts 316,667 + 633,333 (= total)');
ok(same((({ cs, cp, cash, n1, n3, mode, disc, opt }) => ({ cs, cp, cash, n1, n3, mode, disc, opt }))(dd.pay), { cs: '100', cp: '100', cash: '', n1: '', n3: '', mode: 'cash', disc: '5', opt: '2' }) && same(dd.pay.m50o, pay0) && same(ev(M5, 'm50PayMode').map(e => e.detail), ['جمع طرح از 1000000 به 950000']), 'm50PayMode cash: terms 100/100, disc 5, opt 3 → 2; the old terms kept in m50o; one event «1000000 → 950000»');
r = await C('consultant', 'm50PayMode', { id: M5, mode: 'cash', total: 1, parts: { S: 1, P: 1 } }); ok(r.ok && r.same === 1 && r.total === 950000 && planRow(M5).total === 950000 && ev(M5, 'm50PayMode').length === 1, 'm50PayMode cash again: same, nothing written');
r = await C('consultant', 'm50PayMode', { id: M5, mode: 'plan', total: 1000000, parts: { S: 3, P: 7 } }); pr = planRow(M5); dd = J(pr.data);
ok(r.ok && pr.total === 1000000 && same(dd.parts, { S: 300000, P: 700000 }) && dd.pay.m50o === undefined && same(Object.fromEntries(['cs', 'cp', 'cash', 'n1', 'n3', 'disc', 'opt', 'mode'].filter(k => dd.pay[k] !== undefined).map(k => [k, dd.pay[k]])), pay0) && ev(M5, 'm50PayMode').length === 2, 'm50PayMode plan: total 1,000,000, parts 300,000 / 700,000, the consultant\'s terms back exactly (keys they did not have are removed)');
const M5b = mkPlan('م۲ نقدی چک', { total: 1000000, pay: { ...pay0 }, parts: { S: 1, P: 1 } }); insPay(M5b, 'chq', 300000, 'wait', 's', day(5)); const M5c = mkPlan('م۲ پیش‌نویس', { status: 'draft', total: 1000000 });
const snapP = id => JSON.stringify(planRow(id)), sb = [snapP(M5), snapP(M5b), snapP(M5c)], e0 = N("select count(*) n from events where kind='m50PayMode'");
ok(no(await C('staff', 'm50PayMode', { id: M5, mode: 'cash', total: 1000001, parts: { S: 0, P: 0 } }), 'مبلغ نقدی نباید از جمع طرح بیشتر باشد؛ صفحه را تازه کنید.') && no(await C('staff', 'm50PayMode', { id: M5, mode: 'cash', total: '1,000', parts: { S: 0, P: 0 } }), 'مبلغ طرح درست نیست.') && no(await C('staff', 'm50PayMode', { id: M5, mode: 'cash', total: 900000 }), 'مبلغ طرح درست نیست.') && no(await C('staff', 'm50PayMode', { id: M5, mode: 'zz', total: 5 }), 'روش پرداخت را انتخاب کنید.'), 'm50PayMode: more than the plan / «1,000» (separators) / no parts (pin: parts are required) / bad mode refused');
ok(no(await C('staff', 'm50PayMode', { id: M5b, mode: 'cash', total: 900000, parts: { S: 1, P: 1 } }), 'برای این بیمار چک ثبت شده است؛ اول چک‌ها را در «پرداخت‌ها» حذف کنید، بعد «نقدی کامل» را بزنید.') && no(await C('staff', 'm50PayMode', { id: M5c, mode: 'cash', total: 900000, parts: { S: 1, P: 1 } }), 'طرح این بیمار تأیید نشده است.'), 'm50PayMode: a waiting cheque / an unconfirmed plan refused');
for (const [ro, tx] of [['doctor', GATE.doctor], ['manager', MGRW], ['accountant', GATE.accountant], ['surgery', GATE.surgery]]) ok(no(await C(ro, 'm50PayMode', { id: M5, mode: 'cash', total: 900000, parts: {} }), tx), `m50PayMode: ${ro} refused («${tx}»)`);
ok(same([snapP(M5), snapP(M5b), snapP(M5c)], sb) && N("select count(*) n from events where kind='m50PayMode'") === e0, 'm50PayMode: refused calls changed no plan and wrote no event');

// =====================================================================================================================
// 22. m52SurgDisc — cash discount on the surgery part after surgery day
// =====================================================================================================================
const ses = [{ at: new Date().toISOString(), by: 'دکتر آرش نیک‌منش', imp: {} }], M52 = mkPlan('م۲ تخفیف جراحی', { total: 100000000, parts: { S: 70, P: 30 }, pay: { disc: '' }, surg: { sessions: ses, waived: 500000, waiveNote: 'رایگان قبلی' } });
const S52 = Math.round(70 * 100000000 / 100), A52 = (v => v >= 1e6 ? Math.round(v / 1e6) * 1e6 : Math.round(v))(S52 * 5 / 100);
r = await C('staff', 'm52SurgDisc', { id: M52, op: 'info' }); ok(r.ok && r.on === 0 && r.S === S52 && r.pct === 5 && r.amt === A52 && A52 === 4000000 && r.can === 1 && r.why === '', 'm52SurgDisc info: surgery part 70,000,000; 5% = 3,500,000 → rounded to the million 4,000,000');
r = await C('staff', 'm52SurgDisc', { id: M52, op: 'on' }); let sg = J(planRow(M52).surg);
ok(r.ok && r.on === 1 && r.amt === 4000000 && sg.waived === 4500000 && sg.m52d.amt === 4000000 && sg.m52d.pct === 5 && sg.waiveNote === 'رایگان قبلی · تخفیف 5٪ پرداخت نقدی پارت جراحی' && planRow(M52).total === 100000000 && same(J(planRow(M52).data).parts, { S: 70, P: 30 }), 'm52SurgDisc on: waived 500,000 + 4,000,000 = 4,500,000; plan total and parts unchanged');
ok(same(ev(M52, 'm52SurgDisc').map(e => e.detail), ['5٪ از پارت جراحی 70000000 = 4000000 تومان']), 'm52SurgDisc on: one event with the amounts');
r = await C('consultant', 'm52SurgDisc', { id: M52, op: 'on' }); ok(r.ok && r.same === 1 && ev(M52, 'm52SurgDisc').length === 1 && J(planRow(M52).surg).waived === 4500000, 'm52SurgDisc on again: same, nothing written');
r = await C('consultant', 'm52SurgDisc', { id: M52, op: 'info' }); ok(r.on === 1 && r.amt === 4000000, 'm52SurgDisc info when on: the stored amount');
r = await C('consultant', 'm52SurgDisc', { id: M52, op: 'off' }); sg = J(planRow(M52).surg); ok(r.ok && r.on === 0 && r.amt === 4000000 && sg.waived === 500000 && sg.waiveNote === 'رایگان قبلی' && sg.m52d === undefined && ev(M52, 'm52SurgDisc').map(e => e.detail)[1] === 'برگشت 4000000 تومان', 'm52SurgDisc off: waived back to 500,000, note back, m52d gone, event «برگشت 4000000»');
const M52s = mkPlan('م۲ زیر میلیون', { total: 9000000, parts: { S: 1, P: 0 }, pay: { disc: '7.5' }, surg: { sessions: ses } }); r = await C('staff', 'm52SurgDisc', { id: M52s, op: 'info' });
ok(r.ok && r.S === 9000000 && r.pct === 7.5 && r.amt === Math.round(9000000 * 7.5 / 100) && r.amt === 675000 && r.can === 1, 'm52SurgDisc: 7.5% of 9,000,000 = 675,000 (below a million: no million rounding)');
// parts that do not divide the total exactly: S = round(2 × 1,000,000 / 3) = round(666,666.67) = 666,667 (floor would give 666,666 → 333,333)
const M52r = mkPlan('م۲ سهم کسری', { total: 1000000, parts: { S: 2, P: 1 }, pay: { disc: '50' }, surg: { sessions: ses } }); r = await C('staff', 'm52SurgDisc', { id: M52r, op: 'info' });
ok(r.ok && r.S === 666667 && r.pct === 50 && r.amt === 333334 && r.can === 1 && r.on === 0, 'm52SurgDisc parts 2 : 1 of 1,000,000: surgery share 666,667 (rounded, not floored); 50% = 333,333.5 → 333,334');
const M52c = mkPlan('م۲ چک جراحی', { total: 50000000, parts: { S: 1, P: 1 }, surg: { sessions: ses } }); insPay(M52c, 'chq', 1000000, 'wait', 's', day(5));
const M52p = mkPlan('م۲ چک پروتز', { total: 50000000, parts: { S: 1, P: 1 }, surg: { sessions: ses } }); insPay(M52p, 'chq', 1000000, 'wait', 'p', day(5));
const M52k = mkPlan('م۲ نقدی قبلی', { total: 50000000, parts: { S: 1, P: 1 }, pay: { mode: 'cash', disc: '5' }, surg: { sessions: ses } }), M52n = mkPlan('م۲ بدون جراحی', { total: 50000000, parts: { S: 1, P: 1 } });
ok(no(await C('staff', 'm52SurgDisc', { id: M52c, op: 'on' }), 'برای پارت جراحی این بیمار چک ثبت شده است؛ تخفیف نقدی فقط وقتی است که پارت جراحی نقد پرداخت شود.'), 'm52SurgDisc: a waiting cheque of the surgery part blocks «on»');
r = await C('staff', 'm52SurgDisc', { id: M52p, op: 'on' }); ok(r.ok && r.amt === Math.round(25000000 * 5 / 100 / 1e6) * 1e6 && r.amt === 1000000 && J(planRow(M52p).surg).waived === 1000000, 'm52SurgDisc: a prosthesis-part cheque does not block; 5% of 25,000,000 = 1,250,000 → rounded to the million 1,000,000 (pin: rounding down 250,000)');
const sn = [M52c, M52k, M52n].map(snapP), e1 = N("select count(*) n from events where kind='m52SurgDisc'");
const i52k = await C('staff', 'm52SurgDisc', { id: M52k, op: 'info' }), i52n = await C('staff', 'm52SurgDisc', { id: M52n, op: 'info' });
ok(i52k.can === 0 && i52k.why === 'طرح این بیمار خودش تخفیف پرداخت نقدی دارد.' && no(await C('staff', 'm52SurgDisc', { id: M52k, op: 'on' }), 'طرح این بیمار خودش تخفیف پرداخت نقدی دارد.') && i52n.can === 0 && i52n.why === 'این تخفیف برای بعد از روز جراحی است.' && no(await C('staff', 'm52SurgDisc', { id: M52n, op: 'on' }), 'این تخفیف برای بعد از روز جراحی است.'), 'm52SurgDisc: cash-mode terms / no surgery session → can 0 and «on» refused');
for (const [ro, tx] of [['manager', MGRW], ['accountant', GATE.accountant], ['doctor', GATE.doctor], ['surgery', GATE.surgery]]) ok(no(await C(ro, 'm52SurgDisc', { id: M52c, op: 'on' }), tx), `m52SurgDisc: ${ro} refused («${tx}»)`);
ok(same([M52c, M52k, M52n].map(snapP), sn) && N("select count(*) n from events where kind='m52SurgDisc'") === e1, 'm52SurgDisc: refused calls changed no plan and wrote no event');

// =====================================================================================================================
// the books stay balanced after everything above
// =====================================================================================================================
await sync(); const tr = await C('accountant', 'finTrial', { from: day(-400), to: day(400) }), dr = tr.rows?.reduce((a, x) => a + x.dr + x.odr, 0), cr = tr.rows?.reduce((a, x) => a + x.cr + x.ocr, 0);
ok(tr.ok && dr === cr && dr === N('select sum(dr) n from fin_line where live=1') && N("select count(*) n from (select doc from fin_line where live=1 group by doc having sum(dr)<>sum(cr))") === 0, `finTrial: Σ debit = Σ credit = ${dr}; every live voucher balanced`);
ok(!/srv |TypeError|ReferenceError/.test(h.log()), 'server log has no crash');
if (day(0) !== T) ok(false, `the Tehran day changed during the run (${T} → ${day(0)}): T / Y and the server's day differ, so the day-based checks are not reliable — run again`);
console.log(bad ? 'FAILED ' + bad : 'ALL OK'); await h.stop(); process.exit(bad ? 1 : 0);
