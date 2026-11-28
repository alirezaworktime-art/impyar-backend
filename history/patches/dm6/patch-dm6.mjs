// patch-dm6 (owner, 2026-11-24): demo.impyar.ir only — four finance pieces the clinic did not have (seen in Niora), in our own design:
// 1. «درخواست پرداخت»: any cartable asks → the manager approves / rejects → the accountant or manager records the payment (= one expense row).
// 2. «تنخواه»: charge the float from the cash drawer or the bank, spend from it (= expense rows, not from the drawer), return it; balance.
// 3. «تحویل صندوق»: closing the cash day opens a hand-over that a SECOND person (manager / accountant) confirms or refuses.
// 4. «بایگانی مدارک مالی»: photos / PDFs of invoices, receipts, bills, contracts.
// Money: nothing of the patients' money is touched. Expenses go through the existing «exp» table (new pay value «petty»); the float has two
// vouchers on account 1102 (تنخواه‌گردان); the cash day subtracts a float given from the drawer and adds one returned.
// Files beside this script: srv-dm6.js (server), cli-dm6.js + cli-dm6.css (page). Usage: node patch-dm6.mjs <dm5 bundle> <out>
import fs from 'node:fs';
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.log('usage: node patch-dm6.mjs <dm5 bundle> <out>'); process.exit(1); }
if (fs.existsSync(out)) { console.log('output exists, not overwriting: ' + out); process.exit(1); }
const NL = String.fromCharCode(10), here = f => fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8');
const SRV = here('srv-dm6.js'), JS = here('cli-dm6.js'), CSS = here('cli-dm6.css');
const rep = (s, a, b, label, n = 1) => { const c = s.split(a).length - 1; if (c !== n) throw new Error('anchor ' + label + ': ' + c + ' (want ' + n + ')'); return s.split(a).join(b); };
const lines = fs.readFileSync(inp, 'utf8').split(NL);
const ai = lines.findIndex(l => l.startsWith('const ASSETS=')); if (ai < 0) throw new Error('ASSETS line');
const real = i => i !== ai && !lines[i].startsWith('const CODE');
if (!lines.some((l, i) => real(i) && l.includes('dm5Unlost'))) throw new Error('input is not dm5');
if (lines.some((l, i) => real(i) && l.includes('dm6Route'))) throw new Error('already dm6');
// ---- server: one-line edits inside finSync (ledger), each anchor must be on exactly one real line
const repS = (a, b, label) => { const L = lines.map((l, i) => real(i) && l.includes(a) ? i : -1).filter(i => i >= 0); if (L.length !== 1) throw new Error('server anchor ' + label + ': ' + L.length + ' lines'); lines[L[0]] = rep(lines[L[0]], a, b, label); };
repS("const fp = JSON.stringify([f1.results[0], f2.results[0], f3.results[0], f4.results[0], f5]);", "const fp = JSON.stringify([f1.results[0], f2.results[0], f3.results[0], f4.results[0], f5, await dm6Fp(db)]); /* dm6 */", 'fp');
repS("src IN ('pay','exp','cash','rfd','arcc','pchq') AND by='خودکار'", "src IN ('pay','exp','cash','rfd','arcc','pchq','dm6p') AND by='خودکار'", 'sync srcs');
repS("{ acc: e.pay === 'cash' ? cashA : e.pay === 'card' ? posA : bankA, cr: e.amount }] }; want.push(['exp', e.id, sig, v]); }", "{ acc: e.pay === 'petty' ? '1102' /* dm6 */ : e.pay === 'cash' ? cashA : e.pay === 'card' ? posA : bankA, cr: e.amount }] }; want.push(['exp', e.id, sig, v]); }", 'exp credit');
{ const a = "    const v = !d ? null : { day: c.day, desc: 'بستن صندوق — ' + (d < 0 ? 'کسری' : 'اضافه'),"; const L = lines.map((l, i) => real(i) && l.startsWith(a) ? i : -1).filter(i => i >= 0); if (L.length !== 1 || !lines[L[0]].endsWith("want.push(['cash', c.day, sig, v]); }")) throw new Error('server anchor cash voucher');
  lines.splice(L[0] + 1, 0, "  { await dm6Init(db); for (const x of (await db.prepare('SELECT * FROM dm6_petty').all()).results) { const a = Number(x.amount) || 0, o = x.src === 'bank' ? bankA : cashA; /* dm6: the petty float */",
    "      want.push(['dm6p', x.id, [x.kind, a, x.src, x.day, x.del].join('|'), x.del || !a ? null : { day: x.day, desc: (x.kind === 'give' ? 'شارژ تنخواه' : 'برگشت تنخواه') + (x.holder ? ' — ' + x.holder : ''), lines: x.kind === 'give' ? [{ acc: '1102', dr: a }, { acc: o, cr: a }] : [{ acc: o, dr: a }, { acc: '1102', cr: a }] }]); } }"); }
const ei = lines.map((l, i) => real(i) && l === 'export default {' ? i : -1).filter(i => i >= 0); if (ei.length !== 1) throw new Error('anchor export default: ' + ei.length);
lines.splice(ei[0], 0, ...SRV.split(NL));
// ---- page
const ai2 = lines.findIndex(l => l.startsWith('const ASSETS='));
const A = JSON.parse(lines[ai2].slice('const ASSETS='.length).replace(/;\s*$/, ''));
if (A['/'].d !== A['/index.html'].d) throw new Error('index copies differ');
let h = A['/'].d; if (!h.includes('dm4Nav') || h.includes('viewDm6')) throw new Error('page is not dm4 / already dm6');
h = rep(h, "const DM4_VIEWS = ['viewM1', 'viewDr', 'viewFin', 'viewAcc'];", "const DM4_VIEWS = ['viewM1', 'viewDr', 'viewFin', 'viewAcc', 'viewDm6'];", 'dm4 views');
h = rep(h, "    ['پزشکان و پرسنل', [mg && ['dr',", "    ['کنترل و تأیید', [['x:req', 'درخواست‌های پرداخت' + dm6Badge('req')], ['x:petty', 'تنخواه'], ['x:hand', 'تحویل صندوق' + dm6Badge('hand')], ['x:doc', 'بایگانی مدارک']]]," + NL + "    ['پزشکان و پرسنل', [mg && ['dr',", 'dm4 menu');
h = rep(h, "if (v.id === 'viewAcc') return 'acc';", "if (v.id === 'viewAcc') return 'acc'; if (v.id === 'viewDm6') return 'x:' + DM6.sec;", 'dm4 cur');
// 5. «صندوق روزانه و هزینه‌ها» also for the accountant: the server always let the accountant close the cash day, but no screen led there
//    (the manager sees the day and has no «بستن صندوق» button) — so nobody could close it.
h = rep(h, "  if (k === 'm43' || k === 'dr' || k === 'acc') { goTile(k); return }", "  if (k.slice(0, 2) === 'x:') { dm6Open(k.slice(2)); return }" + NL + "  if (k === 'acc' && ROLE === 'accountant') { $('tabAcc').click(); if (!$('viewAcc').hidden) { TILE = 'm1'; TSAVE[ROLE] = TILE; document.body.dataset.tile = TILE; renderTiles(); window.scrollTo(0, 0) } return }" + NL + "  if (k === 'm43' || k === 'dr' || k === 'acc') { goTile(k); return }", 'dm4 go');
h = rep(h, "[mg && ['acc', 'صندوق روزانه و هزینه‌ها'],", "[['acc', 'صندوق روزانه و هزینه‌ها'],", 'dm4 acc for the accountant');
h = rep(h, '</style>' + NL + '</head>', CSS + '</style>' + NL + '</head>', 'css');
h = rep(h, NL + '</body>', NL + '<script>' + JS + '</script>' + NL + '</body>', 'body');
A['/'].d = A['/index.html'].d = h; lines[ai2] = 'const ASSETS=' + JSON.stringify(A) + ';';
fs.writeFileSync(out, lines.join(NL));
console.log('dm6 patched ok');
