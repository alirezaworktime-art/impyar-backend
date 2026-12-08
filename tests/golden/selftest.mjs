// Self-test of the golden noise policy (no Chrome, no server, ~5 s): builds small synthetic runs in tests/golden/out/st-*,
// then checks that cmp.mjs / x2.mjs never hide a real change, even when a noise file lists EVERY difference found and has
// catch-all patterns, and that true noise (a read request, caught errors in either direction) is accepted in both directions.
// Each case comes from an independent review of the tool (masking, coverage, determinism).
// usage: node tests/golden/selftest.mjs        exit 0 = every case as expected, 1 = a case failed
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { screenNoiseOk, neverNoise, normText } from './common.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(HERE, 'out'), MD5 = 'st000000000000000000000000000000';
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const W = (l, f, v) => { fs.mkdirSync(path.join(OUT, l), { recursive: true }); fs.writeFileSync(path.join(OUT, l, f), typeof v === 'string' ? v : JSON.stringify(v, null, 1)) };
const R = (l, f) => JSON.parse(fs.readFileSync(path.join(OUT, l, f), 'utf8'));
const rm = l => fs.rmSync(path.join(OUT, l), { recursive: true, force: true });
const req = (where, body, res) => ({ k: 'req', where, action: body.action, body, ...(res ? { res } : {}) });
const db = (extra = {}) => ({ pays: { count: 2, sums: { amount: 3000 }, rows: ['{"id":"#","amount":1000}', '{"id":"#","amount":2000}'] }, tasks: { count: 1, sums: {}, rows: ['{"id":"#","done":0}'] }, ...extra });
const step = (name, expect, o = {}) => ({ step: name, role: name.split('/')[0], expect, sent: expect, missing: [], notOk: [], errors: 0, money: { pays: { n: 2, s: 3000 } }, ...o });
function base(l) { for (const d of [l, l + '.flows']) rm(d);
  W(l, 'summary.json', { label: l, workerMd5: MD5, complete: true }); fs.mkdirSync(path.join(OUT, l, 'shots'), { recursive: true });
  for (const f of ['staff-desk-home.png', 'staff-desk-plan.png', 'accountant-desk-home.png']) fs.writeFileSync(path.join(OUT, l, 'shots', f), PNG1);
  W(l, 'texts.json', { 'staff-desk-home.png': 'خانه\nصف امروز', 'staff-desk-plan.png': 'طرح درمان', 'accountant-desk-home.png': 'صندوق امروز\nنقد 3,000,000 ریال' });
  W(l, 'trace.json', [req('staff/desk', { action: 'get', id: '#' }), req('staff/desk/plan', { action: 'queueOpen', id: '#', from: 'a', to: 'b' }), { k: 'caught', where: 'staff/desk', msg: 'Error: aborted' }]);
  W(l, 'db.json', db());
  const f = l + '.flows'; W(f, 'summary.json', { label: l, kind: 'flows', workerMd5: MD5, complete: true, broken: [] });
  W(f, 'trace.json', [req('staff/lab-arrived', { action: 'lb', op: 'list' }, 'ok'), req('staff/lab-arrived', { action: 'lb', op: 'arrived', id: '#' }, 'ok'), { k: 'ask', where: 'staff/lab-arrived', role: 'staff', msg: 'بله، رسید' },
    req('accountant/refund-pay', { action: 'refundPay', id: '#', m: 'cash' }, 'ok'), { k: 'ask', where: 'accountant/refund-pay', role: 'accountant', msg: 'ثبت پرداخت به بیمار' },
    req('manager/approve-request', { action: 'dm6', op: 'reqDec', id: '#', dec: 'ok' }, 'ok'), { k: 'ask', where: 'manager/approve-request', role: 'manager', msg: 'بله، تأیید' }]);
  W(f, 'steps.json', [step('staff/lab-arrived', ['lb:arrived']), step('accountant/refund-pay', ['refundPay']), step('manager/approve-request', ['dm6:reqDec'])]);
  W(f, 'db.json', db()); }
const copy = (a, b) => { for (const s of ['', '.flows']) { rm(b + s); fs.cpSync(path.join(OUT, a + s), path.join(OUT, b + s), { recursive: true }) } };
const node = (...a) => { const r = spawnSync(process.execPath, ['--no-warnings', ...a], { cwd: HERE, encoding: 'utf8' }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') } };
const cmp = (a, b, ...o) => node(path.join(HERE, 'cmp.mjs'), a, b, ...o);
// the strongest masking attempt: a noise file listing EVERY difference cmp finds (both directions) plus catch-all patterns
function maskAll(a, b) { const nf = path.join(OUT, 'st-noise.json'), j = path.join(OUT, 'st-diffs.json'), items = new Set();
  for (const [x, y] of [[a, b], [b, a]]) { cmp(x, y, '--json', j); for (const d of JSON.parse(fs.readFileSync(j, 'utf8')).diffs) items.add(d.id) }
  const screens = {}; for (const f of ['staff-desk-home.png', 'staff-desk-plan.png', 'accountant-desk-home.png']) screens['snap/' + f] = { n: 1e6, mx: 255, box: [0, 0, 1279, 899] };
  fs.writeFileSync(nf, JSON.stringify({ screens, items: [...items], patterns: [{ tag: 'snap', area: 'errors', key: '.*', why: 'catch-all' }, { tag: 'flows', area: 'errors', key: '.*', why: 'catch-all' }, { tag: 'snap', area: 'screens', key: '.*', why: 'catch-all' }, { tag: 'snap', area: 'requests', key: '.*', why: 'catch-all' }] }));
  return nf }
let fails = 0; const ok = (name, cond, out) => { console.log((cond ? 'ok     ' : 'FAILED ') + name); if (!cond) { fails++; if (out) console.log('    ' + out.trim().split('\n').slice(-12).join('\n    ')) } };
// a real change must FAIL cmp even with everything listed as noise, and x2 --pair must REFUSE to write it as noise
function mustFail(name, mutate, expectRe) { base('st-a'); copy('st-a', 'st-b'); mutate('st-b');
  const plain = cmp('st-a', 'st-b'), nf = maskAll('st-a', 'st-b'), masked = cmp('st-a', 'st-b', '--noise', nf), rev = cmp('st-b', 'st-a', '--noise', nf);
  fs.rmSync(path.join(OUT, 'st-x2noise.json'), { force: true }); const x2 = node(path.join(HERE, 'x2.mjs'), '--pair', 'st-a', 'st-b', '--noise', path.join(OUT, 'st-x2noise.json'));
  ok(name + ': cmp fails', plain.status === 1 && (!expectRe || expectRe.test(plain.out)), plain.out);
  ok(name + ': cmp --noise (every difference listed + catch-all patterns) still fails, both directions', masked.status === 1 && rev.status === 1, masked.out + '\n' + rev.out);
  ok(name + ': x2 --pair refuses it (exit 1)', x2.status === 1, x2.out); }
const edit = (l, f, fn) => { const p = path.join(OUT, l, f); fs.writeFileSync(p, JSON.stringify(fn(JSON.parse(fs.readFileSync(p, 'utf8'))), null, 1)) };
// ---- identical runs pass
base('st-a'); copy('st-a', 'st-b'); { const r = cmp('st-a', 'st-b'); ok('identical runs: GOLDEN IDENTICAL, exit 0', r.status === 0 && /GOLDEN IDENTICAL/.test(r.out), r.out) }
// ---- masking: a file missing in one run (it died after the DB dump)
mustFail('trace.json missing in B', l => fs.rmSync(path.join(OUT, l, 'trace.json')), /trace\.json missing/);
mustFail('flows steps.json + trace.json missing in B', l => { fs.rmSync(path.join(OUT, l + '.flows', 'steps.json')); fs.rmSync(path.join(OUT, l + '.flows', 'trace.json')) }, /steps\.json missing/);
mustFail('shots/ missing in B', l => fs.rmSync(path.join(OUT, l, 'shots'), { recursive: true }), /shots missing/);
mustFail('summary.json without complete in B', l => edit(l, 'summary.json', s => ({ ...s, complete: undefined })), /incomplete/);
// ---- masking: write requests outside the old WRITE prefix list, unknown actions, an unreadable body
mustFail('surgSave + apptSave requests in B', l => edit(l, 'trace.json', t => [...t, req('surgery/desk', { action: 'surgSave', sess: { amount: 5000000 } }), req('staff/desk', { action: 'apptSave' })]), /surgSave/);
mustFail('taskDone + queueUpdate requests and a changed task row in B', l => { edit(l, 'trace.json', t => [...t, req('staff/desk', { action: 'taskDone', id: '#' }), req('staff/desk', { action: 'queueUpdate', id: '#' })]); edit(l, 'db.json', d => ({ ...d, tasks: { ...d.tasks, rows: ['{"id":"#","done":1}'] } })) }, /taskDone/);
mustFail('queueOpen gone in B', l => edit(l, 'trace.json', t => t.filter(e => e.action !== 'queueOpen')), /queueOpen/);
mustFail('request body that is not JSON in B', l => edit(l, 'trace.json', t => [...t, { k: 'req', where: 'staff/desk', action: undefined, body: 'action=save&amount=5' }]), /amount=5/);
// ---- masking: a screen reached in one run only
mustFail('a screenshot missing in B', l => fs.rmSync(path.join(OUT, l, 'shots', 'staff-desk-plan.png')), /only in st-a: staff-desk-plan/);
// ---- masking: visible text (a money figure drawn only in the page) changes
mustFail('a money figure in the visible text changes in B', l => edit(l, 'texts.json', t => ({ ...t, 'accountant-desk-home.png': 'صندوق امروز\nنقد 3,500,000 ریال' })), /visible text differs/);
// ---- masking: a page error / console error is never covered by a pattern (only an exact listed line, measured by x2, may be noise)
{ base('st-a'); copy('st-a', 'st-b'); edit('st-b', 'trace.json', t => [...t, { k: 'pageerror', where: 'accountant/desk', msg: 'TypeError: x is undefined' }, { k: 'console', where: 'accountant/desk', msg: 'boom' }]);
  const nf = path.join(OUT, 'st-pat.json'); fs.writeFileSync(nf, JSON.stringify({ screens: {}, items: [], patterns: [{ tag: 'snap', area: 'errors', key: '.*', why: 'catch-all' }] }));
  const r = cmp('st-a', 'st-b', '--noise', nf); ok('new page error + console error in B: a catch-all errors pattern does not hide them', r.status === 1 && /pageerror/.test(r.out) && /console/.test(r.out), r.out); }
// ---- masking: a confirmation sheet removed (gone in B = DIFF, not info)
mustFail('the question sheets removed in B (refund pay, approve, lab)', l => edit(l + '.flows', 'trace.json', t => t.filter(e => e.k !== 'ask')), /gone in st-b\.flows: ask/);
mustFail('a sheet replaced by (no question sheet) in B', l => edit(l + '.flows', 'trace.json', t => t.map(e => e.k === 'ask' && /تأیید/.test(e.msg) ? { ...e, msg: '(no question sheet)' } : e)), /no question sheet/);
// ---- coverage: a broken step fails even when broken the same way in both runs; a write answered with an error is broken
{ const brk = l => edit(l + '.flows', 'steps.json', s => s.map(x => x.step === 'staff/lab-arrived' ? { ...x, sent: [], missing: ['lb:arrived'] } : x));
  base('st-a'); brk('st-a'); copy('st-a', 'st-b'); const r = cmp('st-a', 'st-b'), m = cmp('st-a', 'st-b', '--noise', maskAll('st-a', 'st-b'));
  ok('step broken in BOTH runs: cmp fails (also with everything listed)', r.status === 1 && m.status === 1 && /BROKEN in st-a\.flows/.test(r.out), r.out + m.out); }
mustFail('own write answered with an error (notOk) in B', l => edit(l + '.flows', 'steps.json', s => s.map(x => x.step === 'accountant/refund-pay' ? { ...x, notOk: ['refundPay => error: no cash'] } : x)), /not answered ok/);
// ---- money / data are never noise
mustFail('flow step money differs in B', l => edit(l + '.flows', 'steps.json', s => s.map(x => x.step === 'accountant/refund-pay' ? { ...x, money: { pays: { n: 2, s: 3500 } } } : x)), /MONEY/);
mustFail('DB money sum differs in B', l => edit(l, 'db.json', d => ({ ...d, pays: { ...d.pays, sums: { amount: 3500 }, rows: ['{"id":"#","amount":1000}', '{"id":"#","amount":2500}'] } })), /MONEY/);
// ---- determinism: true noise (a read request, caught errors only in A) is written by x2 and accepted in BOTH directions
{ base('st-a'); copy('st-a', 'st-b'); edit('st-a', 'trace.json', t => [...t, { k: 'caught', where: 'staff/desk', msg: 'Error: aborted' }, { k: 'caught', where: 'staff/desk', msg: 'AbortError: signal is aborted without reason' }]);
  edit('st-b', 'trace.json', t => [...t, req('staff/desk', { action: 'get', id: '#2' })]);
  const nf = path.join(OUT, 'st-x2noise.json'); fs.rmSync(nf, { force: true }); const x2 = node(path.join(HERE, 'x2.mjs'), '--pair', 'st-a', 'st-b', '--noise', nf);
  const ab = cmp('st-a', 'st-b', '--noise', nf), ba = cmp('st-b', 'st-a', '--noise', nf), plain = cmp('st-b', 'st-a');
  ok('noise both directions: x2 --pair exit 0, cmp A B and B A with its noise exit 0, B A without noise fails', x2.status === 0 && ab.status === 0 && ba.status === 0 && plain.status === 1, x2.out + ab.out + ba.out); }
// ---- movingReads (noise.json): a known read sent by a timer may land on another row; a write never; the count still counts
{ const nf = path.join(OUT, 'st-moving.json'); fs.writeFileSync(nf, JSON.stringify({ screens: {}, items: [], movingReads: ['surgEditList', 'surgSave'] }));
  base('st-a'); copy('st-a', 'st-b'); edit('st-a', 'trace.json', t => [...t, req('surgery/desk/cal/1', { action: 'surgEditList' }), req('surgery/desk/cal/1', { action: 'surgSave', amount: 5 })]);
  edit('st-b', 'trace.json', t => [...t, req('surgery/desk/arch', { action: 'surgEditList' }), req('surgery/desk/arch', { action: 'surgSave', amount: 5 })]);
  const w = cmp('st-a', 'st-b', '--noise', nf); ok('movingReads: a write listed there is ignored (surgSave on another row still fails)', w.status === 1 && /surgSave/.test(w.out) && !/surgEditList/.test(w.out.split('DIFF   requests')[1] || ''), w.out);
  base('st-a'); copy('st-a', 'st-b'); edit('st-a', 'trace.json', t => [...t, req('surgery/desk/cal/1', { action: 'surgEditList' })]); edit('st-b', 'trace.json', t => [...t, req('surgery/desk/arch', { action: 'surgEditList' })]);
  const r = cmp('st-a', 'st-b', '--noise', nf), r2 = cmp('st-a', 'st-b'); ok('movingReads: the same read on another row of the same page is accepted (and fails without the noise file)', r.status === 0 && r2.status === 1, r.out + r2.out);
  edit('st-b', 'trace.json', t => [...t, req('surgery/desk/arch', { action: 'surgEditList' })]);
  const c = cmp('st-a', 'st-b', '--noise', nf); ok('movingReads: one more of that read still fails (the count is compared)', c.status === 1, c.out); }
// ---- screen box limits (common.mjs): the accountant column seen in an old x2 (box [926,332,1143,899], max delta 220) is refused
ok('screen box 11% of the screen with max delta 220 is never noise', !screenNoiseOk([926, 332, 1143, 899], 220, 1280, 900));
ok('a small box (badge, 38x38 px, delta 7) may be noise', screenNoiseOk([1106, 13, 1143, 50], 7, 1280, 900));
ok('neverNoise: dm6 reqNew / lb arrived are writes, dm6 load / lb list are reads', neverNoise('flows', 'requests', 'x@staff {"action":"dm6","op":"reqNew"} => ok') && neverNoise('flows', 'requests', 'x@staff {"action":"lb","op":"arrived"}') && !neverNoise('flows', 'requests', 'x@staff {"action":"dm6","op":"load"} => ok') && !neverNoise('snap', 'requests', 'x {"action":"lb","op":"list","note":"a => b"}'));
ok('normText masks clock times only, never amounts or dates', normText('ساعت ۱۰:۲۳ — 10:24:05\n  مبلغ   1,250,000  \n1404/08/24') === 'ساعت #:# — #:#\nمبلغ 1,250,000\n1404/08/24');
for (const l of ['st-a', 'st-b']) for (const s of ['', '.flows']) rm(l + s);
for (const f of fs.readdirSync(OUT).filter(f => /^st-/.test(f))) fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
console.log(fails ? `\nSELFTEST: ${fails} case(s) FAILED` : '\nSELFTEST ALL OK'); process.exit(fails ? 1 : 0);
