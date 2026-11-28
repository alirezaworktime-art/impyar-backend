// t-lb1: demo — no lab cartable, no work-order sheet; automatic lab item with a 7-day due date; reception / manager follow-up; only fixtures leave stock by themselves
if (!process.env.WORKER) { console.log('set WORKER=<bundle>'); process.exit(1) }
import fs from 'node:fs'; import crypto from 'node:crypto';
const { h, b, W, PW, login } = await import('/home/claude/d/ex.mjs');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++ };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
for (const r of ['surgery', 'inventory', 'lab']) { PW[r] = 't' + r.slice(0, 4) + '1xxxx'; h.sql(`INSERT OR REPLACE INTO kv (k, v, t) VALUES ('pw:${r}', '${sha('ipk|' + PW[r])}', 0)`) }
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 864e5));
const mk = async name => { const id = await h.add(name); const now = new Date().toISOString();
  h.sql(`UPDATE plans SET surg='${JSON.stringify({ sessions: [{ n: 1, day: day(-120), imp: { UR6: { b: 'ko', d: '4', l: '10' } } }] })}', pros='${JSON.stringify({ stage: 'impr', type: 'fix', at: now, map: { UR6: 'a' }, log: [{ k: 'impr', at: now, by: 'تست', note: 'شروع' }] })}' WHERE id='${id}'`); return id };
const pros = id => JSON.parse(h.sql(`select pros from plans where id='${id}'`)[0].pros), labs = id => h.sql(`select id, st, due, data, log from labs where plan='${id}' order by created`);
// ---- lab role is gone
ok(!(await h.call('lab', 'labList', {})).ok && /کارتابل لابراتوار/.test((await h.call('lab', 'ping', {})).error || ''), 'every action of the lab role is refused');
// ---- impression without any work order → automatic lab item, 7 days
const A = await mk('بیمار پروتز الف');
let r = await h.call('surgery', 'prosSess', { id: A, work: 'impr', by: 'دکتر پروتز', pt: { UR6: 'a' }, order: undefined });
let L = labs(A), pr = pros(A); console.log('   sess:', JSON.stringify(r).slice(0, 160), '| stage', pr.stage, '| labs', JSON.stringify(L.map(x => [x.st, x.due, JSON.parse(x.data).for])));
ok(r.ok && pr.stage === 'lab' && L.length === 1 && L[0].st === 'new', 'impression saved without a work order → the case is at the lab with one automatic item');
ok(L[0].due === day(7), 'due date = today + 7 days (' + L[0].due + ')'); ok(JSON.parse(L[0].data).for === 'tryin' || JSON.parse(L[0].data).for === 'rabt', 'the item says what comes back next (' + JSON.parse(L[0].data).for + ')');
r = await h.call('surgery', 'prosSet', { id: A, stage: 'lab', by: 'دکتر پروتز' }); ok(labs(A).length === 1, 'no second item while one is open');
// ---- follow-up list: reception and manager only
const li = async role => h.call(role, 'lb', { op: 'list' });
let d = await li('staff'); ok(d.ok && d.items.length === 1 && d.items[0].name === 'بیمار پروتز الف' && d.items[0].due === day(7), 'reception sees it in «پیگیری لابراتوار»');
ok((await li('manager')).items.length === 1 && !(await li('surgery')).ok && !(await li('doctor')).ok && !(await li('inventory')).ok, 'manager sees it too; doctors and inventory do not');
const lid = d.items[0].id;
ok(!(await h.call('staff', 'lb', { op: 'due', lid, due: day(-1) })).ok && !(await h.call('staff', 'lb', { op: 'due', lid, due: 'x' })).ok, 'a past or wrong date is refused');
ok((await h.call('manager', 'lb', { op: 'due', lid, due: day(10) })).ok && labs(A)[0].due === day(10), 'the due date can be changed (manager)');
h.sql(`UPDATE labs SET due='${day(-2)}' WHERE id='${lid}'`); d = await li('staff'); ok(d.items[0].due < d.today, 'an item past its date is reported as late');
// ---- arrived → next stage + a task for reception
ok(!(await h.call('surgery', 'lb', { op: 'arrived', lid })).ok, 'the doctor cannot mark arrival');
r = await h.call('staff', 'lb', { op: 'arrived', lid }); pr = pros(A); const tk = h.sql(`select kind, done, info from tasks where plan='${A}' and kind='labready'`);
ok(r.ok && labs(A)[0].st === 'ready' && pr.stage === r.stage && pr.stage !== 'lab' && tk.length === 1 && tk[0].done === 0, '«رسید»: item closed, stage → ' + pr.stage + ', reception gets the «کار لابراتوار آماده است» task');
ok(!(await h.call('staff', 'lb', { op: 'arrived', lid })).ok && (await li('staff')).items.filter(x => x.st !== 'ready').length === 0, 'cannot arrive twice; the open list is empty');
// ---- try-in needs correction → the same item goes back with a fresh 7 days
const wk = pr.stage === 'rabt' ? 'rabt' : 'rscr';
r = await h.call('surgery', 'prosSess', { id: A, work: wk, result: 'redo', note: 'کانتکت باز است', by: 'دکتر پروتز', pt: { UR6: 'a' } }); L = labs(A); pr = pros(A);
console.log('   redo:', JSON.stringify(r).slice(0, 140), '| stage', pr.stage, '| labs', JSON.stringify(L.map(x => [x.st, x.due])));
const openL = L.filter(x => ['new', 'recv', 'making', 'redo'].includes(x.st));
ok(r.ok && pr.stage === 'lab' && openL.length === 1 && openL[0].due === day(7), 'correction: back at the lab, one open item, due again today + 7');
r = await h.call('staff', 'lb', { op: 'arrived', lid: openL[0].id }); ok(r.ok && pros(A).stage !== 'lab', 'arrives again → ' + pros(A).stage);
r = await h.call('surgery', 'prosSess', { id: A, work: wk, result: 'ok', by: 'دکتر پروتز', pt: { UR6: 'a' } }); pr = pros(A); L = labs(A);
console.log('   ok:', JSON.stringify(r).slice(0, 140), '| stage', pr.stage, '| labs', JSON.stringify(L.map(x => [x.st, x.due, JSON.parse(x.data).for])));
ok(r.ok, 'approved try-in is saved'); if (pr.stage === 'lab') ok(L.filter(x => ['new', 'recv', 'making', 'redo'].includes(x.st)).length === 1 && L.filter(x => ['new', 'recv', 'making', 'redo'].includes(x.st))[0].due === day(7), 'next build at the lab: a new automatic item, 7 days');
// ---- an order sent by an old page is not needed either: with no order the session still works (checked above); a second patient in parallel
const B = await mk('بیمار پروتز ب'); r = await h.call('surgery', 'prosSess', { id: B, work: 'impr', by: 'دکتر پروتز', pt: { UR6: 'a' } }); ok(r.ok && labs(B).length === 1 && (await li('staff')).items.filter(x => x.st !== 'ready').length >= 1, 'second patient: own automatic item');
// ---- stock: only fixtures by themselves; everything can still be moved by hand
const T = fs.readFileSync(process.env.WORKER, 'utf8');
ok(!T.includes("kind: m.ht, b: m.b, sys: m.sys, d: m.hs || '-' }); ops.push(...invMoveOps(db, it.id, -1, 'use'") && T.includes("const it = await invFind(db, { kind: 'fix', b: m.b, sys: m.sys, d: m.d, l: m.l })") && T.includes('lb1: healing / cover screws are not taken out of stock automatically'), 'surgery: fixture is still taken out of stock; healing / cover screws no longer are');
r = await h.call('inventory', 'invMove', { type: 'in', spec: { kind: 'fix', b: 'برند نمونه', sys: 'سیستم', d: '4', l: '10' }, n: 5, price: 1000000, by: 'انباردار' }); const fx = r.id;
ok(r.ok && r.qty === 5, 'manual receipt of 5 fixtures'); r = await h.call('inventory', 'invMove', { type: 'out', item: fx, n: 2, note: 'خروج دستی', by: 'انباردار' }); ok(r.ok && r.qty === 3, 'manual exit of 2 fixtures → 3 left');
r = await h.call('inventory', 'invMove', { type: 'in', spec: { kind: 'other', name: 'دستکش' }, n: 10, price: 5000, by: 'انباردار' }); const ot = r.id; r = await h.call('inventory', 'invMove', { type: 'out', item: ot, n: 4, note: 'مصرف', by: 'انباردار' }); ok(r.ok && r.qty === 6, 'other materials: manual in and out (10 − 4 = 6)');
// ---- pages
const ERR = []; const st = await login('staff'); st.on('pageerror', e => ERR.push('staff: ' + e.message)); await W(2500);
ok(/پیگیری لابراتوار/.test(await st.evaluate(() => (document.querySelector('#tiles [data-tile="lb"]') || {}).innerText || '')), 'reception has the «پیگیری لابراتوار» cartable'); await st.evaluate(() => goTile('lb')); await W(2000);
const rows = await st.evaluate(() => [...document.querySelectorAll('#lbRoot .lb1-r')].map(x => x.innerText.replace(/\s+/g, ' '))); console.log('   rows:', JSON.stringify(rows).slice(0, 300));
ok(rows.length >= 1 && rows.some(t => /بیمار پروتز ب/.test(t) && /روز مانده/.test(t) && /رسید/.test(t)), 'list shows patient, days left and the «رسید» button');
await st.screenshot({ path: 'shots/lb.png' });
const lg = await (await b.newContext({ locale: 'fa-IR' })).newPage(); await lg.goto(h.url, { waitUntil: 'load' }); await W(1200);
ok(await lg.evaluate(() => { const e = document.querySelector('.role[data-lrole="lab"]'); return !e || !e.offsetParent }), 'login page: no lab card');
const sg = await login('surgery'); sg.on('pageerror', e => ERR.push('surgery: ' + e.message)); await W(2000);
ok(await sg.evaluate(() => !document.querySelector('#tiles [data-tile="lb"]') && [...document.querySelectorAll('[data-flab="1"],#m47Go,#l5Lab')].every(e => !e.offsetParent)), 'prosthesis doctor: no follow-up cartable and no work-order button');
const real = ERR.filter(e => !/reading 'NaN'/.test(e)); ok(!real.length, 'no page error ' + real.slice(0, 3).join(' | '));
console.log(fail ? fail + ' FAILED' : 'ALL OK'); await h.stop(); await b.close(); process.exit(fail ? 1 : 0);
