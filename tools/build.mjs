// Build: backend/src/*.js (in the order of backend/parts.json) + frontend (page template with its css/js blocks, public files) → dist/worker.js
// usage: node tools/build.mjs [--out <file>]     prints the md5 of the result
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import crypto from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), R = f => path.join(root, f), NL = '\n';
const oi = process.argv.indexOf('--out'), out = oi > 0 ? path.resolve(process.argv[oi + 1]) : R('dist/worker.js');
const br = s => zlib.brotliCompressSync(Buffer.from(s, 'utf8'), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(s) } }).toString('base64');
// ---- the page
const tpl = fs.readFileSync(R('frontend/src/index.html'), 'utf8'); const used = new Set();
const page = tpl.replace(/@@INCLUDE ([a-z]+\/[A-Za-z0-9._-]+)@@/g, (all, f) => { used.add(f); return fs.readFileSync(R('frontend/src/' + f), 'utf8'); });
for (const d of ['css', 'js']) for (const f of fs.readdirSync(R('frontend/src/' + d))) if (!used.has(d + '/' + f)) throw new Error('frontend/src/' + d + '/' + f + ' is not included by index.html');
if (/@@INCLUDE /.test(page)) throw new Error('an @@INCLUDE was not resolved');
// ---- the assets object, keys and fields in the recorded order
const A = {}; for (const e of JSON.parse(fs.readFileSync(R('frontend/assets.json'), 'utf8'))) { const v = {};
  const d = e.alias || e.page ? page : e.b ? fs.readFileSync(R('frontend/' + e.file)).toString('base64') : fs.readFileSync(R('frontend/' + e.file), 'utf8');
  const src = e.alias ? JSON.parse(fs.readFileSync(R('frontend/assets.json'), 'utf8')).find(x => x.path === e.alias) : e;
  for (const k of e.keys) v[k] = k === 't' ? e.type : k === 'd' ? d : k === 'b' ? (e.alias ? 0 : e.b) : k === 'z' ? br(d) : (() => { throw new Error('unknown asset field ' + k) })();
  if (e.alias && e.keys.includes('b')) v.b = src.b; A[e.path] = v; }
// ---- the bundle
const parts = JSON.parse(fs.readFileSync(R('backend/parts.json'), 'utf8')); const have = new Set(fs.readdirSync(R('backend/src')));
const lines = parts.map(p => { if (p === '@ASSETS') return 'const ASSETS=' + JSON.stringify(A) + ';'; if (!have.delete(p)) throw new Error('backend/src/' + p + ' missing'); return fs.readFileSync(R('backend/src/' + p), 'utf8'); });
if (have.size) throw new Error('backend/src has files not listed in parts.json: ' + [...have].join(', '));
const txt = lines.join(NL); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, txt);
console.log(crypto.createHash('md5').update(txt).digest('hex') + '  ' + path.relative(root, out) + '  (' + txt.length + ' chars, page ' + page.length + ')');
