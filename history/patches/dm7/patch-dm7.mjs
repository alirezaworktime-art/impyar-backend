// patch-dm7 (owner, 2026-11-24): demo.impyar.ir only — speed of the first open (and of every open after a new version).
// Measured on the live site: the page is 2.4 MB and nginx sends it with the weakest gzip (≈ 925 KB); the PDF reader (1.7 MB) is not compressed at all.
// 1. the page and the two PDF-reader files are stored once more, compressed with Brotli (best level), and sent that way to every browser that
//    accepts it (all current browsers over HTTPS): page ≈ 555 KB instead of ≈ 925 KB; PDF reader ≈ 370 KB instead of 1.7 MB.
//    A browser that does not ask for Brotli gets exactly what it got before.
// 2. the font is kept by the browser for 30 days (it was asked again on every open).
// 3. the three «Iran server» edits that the server made to the page on every start are made here once, so the compressed copy is the same page.
// Not one character of the page's own code changes otherwise (checked below). Usage: node patch-dm7.mjs <dm6 bundle> <out>
import fs from 'node:fs'; import zlib from 'node:zlib';
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.log('usage: node patch-dm7.mjs <dm6 bundle> <out>'); process.exit(1); }
if (fs.existsSync(out)) { console.log('output exists, not overwriting: ' + out); process.exit(1); }
const NL = String.fromCharCode(10);
const rep = (s, a, b, label, n = 1) => { const c = s.split(a).length - 1; if (c !== n) throw new Error('anchor ' + label + ': ' + c + ' (want ' + n + ')'); return s.split(a).join(b); };
const lines = fs.readFileSync(inp, 'utf8').split(NL);
const ai = lines.findIndex(l => l.startsWith('const ASSETS=')); if (ai < 0) throw new Error('ASSETS line');
const real = i => i !== ai && !lines[i].startsWith('const CODE');
if (!lines.some((l, i) => real(i) && l.includes('dm6Route'))) throw new Error('input is not dm6');
if (lines.some((l, i) => real(i) && l.includes('/* dm7 */'))) throw new Error('already dm7');
const repS = (a, b, label) => { const L = lines.map((l, i) => real(i) && l.includes(a) ? i : -1).filter(i => i >= 0); if (L.length !== 1) throw new Error('server anchor ' + label + ': ' + L.length + ' lines'); lines[L[0]] = rep(lines[L[0]], a, b, label); };
repS("        const body = f.b ? (f.u || (f.u = Uint8Array.from(atob(f.d), c => c.charCodeAt(0)))) : f.d;",
  "        const zf = f.z ? f : (path === '/index.html' && ASSETS['/'].z && ASSETS['/'].d === f.d ? ASSETS['/'] : null), br = !!zf && /(^|[\\s,])br\\b/.test(request.headers.get('Accept-Encoding') || ''); /* dm7 */" + NL +
  "        const body = br ? (zf.zu || (zf.zu = Uint8Array.from(atob(zf.z), c => c.charCodeAt(0)))) : f.b ? (f.u || (f.u = Uint8Array.from(atob(f.d), c => c.charCodeAt(0)))) : f.d;", 'body');
repS("return new Response(request.method === 'HEAD' ? null : body, { headers: { ETag: f.e, 'Content-Type': f.t, 'Cache-Control': f.t.startsWith('image') ? 'public, max-age=86400' : 'no-cache',",
  "return new Response(request.method === 'HEAD' ? null : body, { headers: { ...(zf ? { Vary: 'Accept-Encoding' } : {}), ...(br ? { 'Content-Encoding': 'br' } : {}), ETag: f.e, 'Content-Type': f.t, 'Cache-Control': f.t.startsWith('image') ? 'public, max-age=86400' : f.t.startsWith('font') ? 'public, max-age=2592000' : 'no-cache',", 'headers');
const A = JSON.parse(lines[ai].slice('const ASSETS='.length).replace(/;\s*$/, ''));
if (A['/'].d !== A['/index.html'].d) throw new Error('index copies differ');
if (!A['/fonts/vazirmatn.woff2'] || !/^font/.test(A['/fonts/vazirmatn.woff2'].t)) throw new Error('font type: ' + (A['/fonts/vazirmatn.woff2'] || {}).t);
// the same three edits as server.mjs («Iran server»), made once here
let h = A['/'].d; const h0 = h;
h = rep(h, 'GAS_URL=API_URL_DEFAULT', "GAS_URL=''", 'site patch 1');
h = rep(h, "&&o.kind==='confirm'&&o.payload.pdf)", "&&o.kind==='confirm'&&o.payload.pdf&&GAS_URL)", 'site patch 2');
h = rep(h, "if(FS_ON||CF_ON)api('gasSettings'", "if(GAS_URL&&(FS_ON||CF_ON))api('gasSettings'", 'site patch 3');
if (h.length !== h0.length - 'API_URL_DEFAULT'.length + 2 + '&&GAS_URL'.length + 'GAS_URL&&()'.length) throw new Error('page changed more than the three edits');
A['/'].d = A['/index.html'].d = h;
const br = s => zlib.brotliCompressSync(Buffer.from(s, 'utf8'), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(s) } });
for (const k of ['/', '/pdf.min.mjs', '/pdf.worker.min.mjs']) { const f = A[k]; if (!f || f.b) throw new Error('asset ' + k); const z = br(f.d);
  if (zlib.brotliDecompressSync(z).toString('utf8') !== f.d) throw new Error('brotli round trip ' + k); f.z = z.toString('base64'); console.log(k, Buffer.byteLength(f.d), '→', z.length, 'bytes'); }
lines[ai] = 'const ASSETS=' + JSON.stringify(A) + ';';
fs.writeFileSync(out, lines.join(NL));
console.log('dm7 patched ok');
