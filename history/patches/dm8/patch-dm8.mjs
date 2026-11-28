// patch-dm8 (owner, 2026-11-25): demo.impyar.ir only — automations on top of dm7.
// 1. finance: reminders (cheques near their date — received and payable, cash days not closed, hand-overs not confirmed, debts idle 30 days
//    → the existing «collect» task for reception), monthly recurring expenses → an automatic «درخواست پرداخت».
// 2. inventory: items at/below their minimum → one automatic purchase request (amount set by manager/accountant before approval).
// 3. the manager's daily digest — money read from m1Rep and cashDay, the same functions as the finance screens.
// Money: no existing amount is created, changed or deleted by an automation. An expense appears only when a person approves and pays a request.
// Files beside this script: srv-dm8.js, cli-dm8.js, cli-dm8.css. Usage: node patch-dm8.mjs <dm7 bundle> <out>
import fs from 'node:fs'; import zlib from 'node:zlib';
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.log('usage: node patch-dm8.mjs <dm7 bundle> <out>'); process.exit(1); }
if (fs.existsSync(out)) { console.log('output exists, not overwriting: ' + out); process.exit(1); }
const NL = String.fromCharCode(10), here = f => fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8');
const SRV = here('srv-dm8.js'), JS = here('cli-dm8.js'), CSS = here('cli-dm8.css');
const rep = (s, a, b, label, n = 1) => { const c = s.split(a).length - 1; if (c !== n) throw new Error('anchor ' + label + ': ' + c + ' (want ' + n + ')'); return s.split(a).join(b); };
const lines = fs.readFileSync(inp, 'utf8').split(NL);
const ai = lines.findIndex(l => l.startsWith('const ASSETS=')); if (ai < 0) throw new Error('ASSETS line');
const real = i => i !== ai && !lines[i].startsWith('const CODE');
if (!lines.some((l, i) => real(i) && l.includes('dm6Route'))) throw new Error('input is not dm6+');
if (lines.some((l, i) => real(i) && l.includes('dm8Tick'))) throw new Error('already dm8');
const ei = lines.map((l, i) => real(i) && l === 'export default {' ? i : -1).filter(i => i >= 0); if (ei.length !== 1) throw new Error('anchor export default: ' + ei.length);
lines.splice(ei[0], 0, ...SRV.split(NL));
const ai2 = lines.findIndex(l => l.startsWith('const ASSETS='));
const A = JSON.parse(lines[ai2].slice('const ASSETS='.length).replace(/;\s*$/, ''));
if (A['/'].d !== A['/index.html'].d) throw new Error('index copies differ');
let h = A['/'].d; if (!h.includes('viewDm6') || h.includes('dm8AutoV')) throw new Error('page is not dm6+ / already dm8');
h = rep(h, "const dm6Secs = () => dm6Fin() ? ['req', 'petty', 'hand', 'doc']", "const dm6Secs = () => dm6Fin() ? ['auto', 'req', 'rec', 'petty', 'hand', 'doc']", 'secs');
h = rep(h, "const DM6_SECL = { req: 'درخواست‌های پرداخت',", "const DM6_SECL = { auto: 'خلاصه‌ی روز و یادآورها', rec: 'هزینه‌های تکراری', req: 'درخواست‌های پرداخت',", 'sec labels');
h = rep(h, "({ req: dm6Req, petty: dm6Petty, hand: dm6Hand, doc: dm6Doc }[DM6.sec])()", "({ auto: dm8AutoV, rec: dm8RecV, req: dm6Req, petty: dm6Petty, hand: dm6Hand, doc: dm6Doc }[DM6.sec])()", 'render map');
h = rep(h, ": k === 'hand' ? (n.hand || 0) : 0; return v ?", ": k === 'hand' ? (n.hand || 0) : k === 'rem' ? (n.rem || 0) : 0; return v ?", 'badge');
h = rep(h, "['کنترل و تأیید', [['x:req', 'درخواست‌های پرداخت' + dm6Badge('req')], ['x:petty', 'تنخواه'],", "['کنترل و تأیید', [['x:auto', 'خلاصه‌ی روز و یادآورها' + dm6Badge('rem')], ['x:req', 'درخواست‌های پرداخت' + dm6Badge('req')], ['x:rec', 'هزینه‌های تکراری'], ['x:petty', 'تنخواه'],", 'menu');
// a request whose amount is not set yet (automatic purchase request): «تعیین مبلغ» instead of approve / pay
h = rep(h, "const act = x => { const a = []; if (x.st === 'open' && ROLE === 'manager') a.push(", "const act = x => { const a = []; if (!(Number(x.amount) > 0) && (x.st === 'open' || x.st === 'ok')) { a.push(`<button type=\"button\" class=\"btn sm\" data-dm8a=\"amt\" data-id=\"${esc(x.id)}\">تعیین مبلغ</button>`); if (ROLE === 'manager' && x.st === 'open') a.push(`<button type=\"button\" class=\"btn sm ghost\" data-dm6a=\"cancel\" data-id=\"${esc(x.id)}\">لغو</button>`); return a.join('') } if (x.st === 'open' && ROLE === 'manager') a.push(", 'req act');
h = rep(h, "<td class=\"ltr\">${nf(x.amount)}</td><td>${esc(x.by || ROLE_LBL[x.role] || '')}</td>", "<td class=\"ltr\">${Number(x.amount) > 0 ? nf(x.amount) : 'تعیین نشده'}</td><td>${esc(x.by || ROLE_LBL[x.role] || '')}</td>", 'req amount');
h = rep(h, '</style>' + NL + '</head>', CSS + '</style>' + NL + '</head>', 'css');
h = rep(h, NL + '</body>', NL + '<script>' + JS + '</script>' + NL + '</body>', 'body');
A['/'].d = A['/index.html'].d = h;
// dm7 keeps a Brotli copy of the page (f.z): rebuild it from the new page
for (const k of ['/', '/index.html']) if (A[k].z) A[k].z = zlib.brotliCompressSync(Buffer.from(h, 'utf8'), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(h) } }).toString('base64');
if (!A['/'].z || zlib.brotliDecompressSync(Buffer.from(A['/'].z, 'base64')).toString('utf8') !== h) throw new Error('brotli round trip');
lines[ai2] = 'const ASSETS=' + JSON.stringify(A) + ';';
fs.writeFileSync(out, lines.join(NL));
console.log('dm8 patched ok');
