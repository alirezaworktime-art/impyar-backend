// Build: backend/src/<feature>/*.js (in the order of backend/parts.json) + frontend (page template with its css/js blocks, public files) → dist/worker.js
// usage: node tools/build.mjs [--out <file>]     writes the bundle and prints its md5
//        node tools/build.mjs --check [<file>]   builds in memory only and compares with <file> (default: the recorded release
//                                                 releases/<VERSION>.json md5); prints "same" (exit 0) or "DIFFERENT" (exit 1)
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import crypto from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), R = f => path.join(root, f), NL = '\n';
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : '') : null; };
const out = arg('--out') ? path.resolve(arg('--out')) : R('dist/worker.js'), check = arg('--check');
const br = s => zlib.brotliCompressSync(Buffer.from(s, 'utf8'), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(s) } }).toString('base64');
// every file below a folder, as paths relative to it with forward slashes (feature folders)
const walk = (dir, pre = '') => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name), pre + e.name + '/') : [pre + e.name]);
// ---- the page
const tpl = fs.readFileSync(R('frontend/src/index.html'), 'utf8'); const used = new Set();
const page = tpl.replace(/@@INCLUDE ((?:css|js)\/(?:[a-z0-9-]+\/)?[A-Za-z0-9._-]+)@@/g, (all, f) => { if (used.has(f)) throw new Error(f + ' is included twice'); used.add(f); return fs.readFileSync(R('frontend/src/' + f), 'utf8'); });
for (const d of ['css', 'js']) for (const f of walk(R('frontend/src/' + d))) if (!used.has(d + '/' + f)) throw new Error('frontend/src/' + d + '/' + f + ' is not included by index.html');
if (/@@INCLUDE /.test(page)) throw new Error('an @@INCLUDE was not resolved');
// ---- the assets object, keys and fields in the recorded order
const A = {}; for (const e of JSON.parse(fs.readFileSync(R('frontend/assets.json'), 'utf8'))) { const v = {};
  const d = e.alias || e.page ? page : e.b ? fs.readFileSync(R('frontend/' + e.file)).toString('base64') : fs.readFileSync(R('frontend/' + e.file), 'utf8');
  const src = e.alias ? JSON.parse(fs.readFileSync(R('frontend/assets.json'), 'utf8')).find(x => x.path === e.alias) : e;
  for (const k of e.keys) v[k] = k === 't' ? e.type : k === 'd' ? d : k === 'b' ? (e.alias ? 0 : e.b) : k === 'z' ? br(d) : (() => { throw new Error('unknown asset field ' + k) })();
  if (e.alias && e.keys.includes('b')) v.b = src.b; A[e.path] = v; }
// ---- the bundle
const parts = JSON.parse(fs.readFileSync(R('backend/parts.json'), 'utf8')); const have = new Set(walk(R('backend/src')));
const lines = parts.map(p => { if (p === '@ASSETS') return 'const ASSETS=' + JSON.stringify(A) + ';'; if (!have.delete(p)) throw new Error('backend/src/' + p + ' missing (or listed twice)'); return fs.readFileSync(R('backend/src/' + p), 'utf8'); });
if (have.size) throw new Error('backend/src has files not listed in parts.json: ' + [...have].join(', '));
const txt = lines.join(NL), md5 = crypto.createHash('md5').update(txt).digest('hex');
if (check !== null) {
  let want, what;
  if (check) { want = crypto.createHash('md5').update(fs.readFileSync(path.resolve(check))).digest('hex'); what = check; }
  else { const ver = fs.readFileSync(R('VERSION'), 'utf8').trim(); want = JSON.parse(fs.readFileSync(R('releases/' + ver + '.json'), 'utf8')).md5; what = 'release ' + ver; }
  console.log((md5 === want ? 'same' : 'DIFFERENT') + '  build ' + md5 + '  vs ' + what + ' ' + want); process.exit(md5 === want ? 0 : 1);
}
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, txt);
console.log(md5 + '  ' + path.relative(root, out) + '  (' + txt.length + ' chars, page ' + page.length + ')');
