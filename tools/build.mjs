// Build: backend/src/<feature>/*.js (in the order of backend/parts.json) + the site files of impyar-frontend (../impyar-frontend) → dist/worker.js
// usage: node tools/build.mjs [--out <file>]     writes the bundle and prints its md5
//        node tools/build.mjs --check [<file>]   builds in memory only and compares with <file> (default: the recorded release
//                                                 releases/<VERSION>.json md5); prints "same" (exit 0) or "DIFFERENT" (exit 1)
import { fileURLToPath, pathToFileURL } from 'node:url'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), R = f => path.join(root, f), NL = '\n';
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : '') : null; };
const out = arg('--out') ? path.resolve(arg('--out')) : R('dist/worker.js'), check = arg('--check');
// every file below a folder, as paths relative to it with forward slashes (feature folders)
const walk = (dir, pre = '') => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name), pre + e.name + '/') : [pre + e.name]);
// ---- the page and the site files come from impyar-frontend (its tools/assets.mjs), next to this repo or at $IMPYAR_FRONTEND
const fe = path.resolve(process.env.IMPYAR_FRONTEND || path.join(root, '..', 'impyar-frontend'));
if (!fs.existsSync(path.join(fe, 'tools/assets.mjs'))) { console.log('impyar-frontend not found at ' + fe + ' (clone it next to this repo or set IMPYAR_FRONTEND)'); process.exit(1); }
const { page, assets: A } = (await import(pathToFileURL(path.join(fe, 'tools/assets.mjs')).href)).buildAssets(fe);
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
