// patch-dm9 (owner, 2026-11-25): demo.impyar.ir only — page only, the server is byte-identical to dm8.
// 1. «راهنمای شروع»: a «راهنما» button in the header and a one-time line above the tiles; the guide lists the first steps of each cartable.
// 2. duplicate finance pages under ONE menu item with tabs: «سهم پزشکان» (سهم این دوره · مانده و پرداخت · کارکرد و تسویه),
//    «دریافت‌ها و چک‌ها» (همه · چک‌های سررسید), «سود و زیان» (دوره · هر بیمار و پزشک). The pages themselves and their numbers are untouched.
// Files beside this script: cli-dm9.js, cli-dm9.css. Usage: node patch-dm9.mjs <dm8 bundle> <out>
import fs from 'node:fs'; import zlib from 'node:zlib';
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.log('usage: node patch-dm9.mjs <dm8 bundle> <out>'); process.exit(1); }
if (fs.existsSync(out)) { console.log('output exists, not overwriting: ' + out); process.exit(1); }
const NL = String.fromCharCode(10), here = f => fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8');
const JS = here('cli-dm9.js'), CSS = here('cli-dm9.css');
const rep = (s, a, b, label, n = 1) => { const c = s.split(a).length - 1; if (c !== n) throw new Error('anchor ' + label + ': ' + c + ' (want ' + n + ')'); return s.split(a).join(b); };
const lines = fs.readFileSync(inp, 'utf8').split(NL);
const ai = lines.findIndex(l => l.startsWith('const ASSETS=')); if (ai < 0) throw new Error('ASSETS line');
if (!lines.some((l, i) => i !== ai && l.includes('dm8Tick'))) throw new Error('input is not dm8');
const A = JSON.parse(lines[ai].slice('const ASSETS='.length).replace(/;\s*$/, ''));
if (A['/'].d !== A['/index.html'].d) throw new Error('index copies differ');
let h = A['/'].d; if (!h.includes('dm8AutoV') || h.includes('dm9Guide')) throw new Error('page is not dm8 / already dm9');
h = rep(h, '</style>' + NL + '</head>', CSS + '</style>' + NL + '</head>', 'css');
h = rep(h, NL + '</body>', NL + '<script>' + JS + '</script>' + NL + '</body>', 'body');
A['/'].d = A['/index.html'].d = h;
for (const k of ['/', '/index.html']) if (A[k].z) A[k].z = zlib.brotliCompressSync(Buffer.from(h, 'utf8'), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(h) } }).toString('base64');
if (!A['/'].z || zlib.brotliDecompressSync(Buffer.from(A['/'].z, 'base64')).toString('utf8') !== h) throw new Error('brotli round trip');
const before = lines.filter((l, i) => i !== ai).join(NL);
lines[ai] = 'const ASSETS=' + JSON.stringify(A) + ';';
if (lines.filter((l, i) => i !== ai).join(NL) !== before) throw new Error('server lines changed');
fs.writeFileSync(out, lines.join(NL));
console.log('dm9 patched ok (server lines untouched)');
