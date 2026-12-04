// Build: backend/src/<feature>/*.js (in the order of backend/parts.json) + the site files built by impyar-frontend → dist/worker.js
// usage: node tools/build.mjs [--site <dir>] [--out <file>]     writes the bundle and prints its md5
//        node tools/build.mjs [--site <dir>] --check [<file>]   builds in memory only and compares with <file> (default: the
//                                                 recorded release releases/<VERSION>.json md5); prints "same" (exit 0) or "DIFFERENT" (exit 1)
// The site files: <dir>/site-assets.json, the output of impyar-frontend's build (npm run build there → its dist/). This repo never
// imports frontend code; the file goes into the bundle byte for byte at the '@ASSETS' slot of parts.json.
//   --site <dir> or $IMPYAR_SITE  → that folder (preferred: node tools/build.mjs --site <the frontend's dist>)
//   otherwise (compat, older CI)  → runs the frontend's own build command (node tools/build.mjs --out <temp>) in $IMPYAR_FRONTEND
//                                   or ../impyar-frontend and reads its output. Plain "npm run build" (package.json: node
//                                   tools/build.mjs, no --site) takes this path unless IMPYAR_SITE is set.
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import os from 'node:os'; import { spawnSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), R = f => path.join(root, f), NL = '\n';
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : '') : null; };
const out = arg('--out') ? path.resolve(arg('--out')) : R('dist/worker.js'), check = arg('--check');
// every file below a folder, as paths relative to it with forward slashes (feature folders)
const walk = (dir, pre = '') => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name), pre + e.name + '/') : [pre + e.name]);
// ---- the site files (impyar-frontend's build output)
function siteDir() {
  const s = arg('--site') || process.env.IMPYAR_SITE; if (s) return path.resolve(s);
  const fe = path.resolve(process.env.IMPYAR_FRONTEND || path.join(root, '..', 'impyar-frontend')), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'impyar-site-'));
  if (!fs.existsSync(path.join(fe, 'tools/build.mjs'))) { console.log('no site files: pass --site <impyar-frontend dist> (or set IMPYAR_SITE / IMPYAR_FRONTEND)'); process.exit(1); }
  const r = spawnSync(process.execPath, ['tools/build.mjs', '--out', tmp], { cwd: fe, encoding: 'utf8' });
  if (r.status !== 0) { console.log('impyar-frontend build failed:\n' + r.stdout + r.stderr); process.exit(1); }
  process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true })); return tmp;
}
const SITE = path.join(siteDir(), 'site-assets.json');
if (!fs.existsSync(SITE)) { console.log('not found: ' + SITE + ' (run npm run build in impyar-frontend first)'); process.exit(1); }
const assetsJson = fs.readFileSync(SITE, 'utf8'), A = JSON.parse(assetsJson);
if (JSON.stringify(A) !== assetsJson) throw new Error(SITE + ' is not in the exact form the frontend build writes');
const pageLen = (A['/'] && A['/'].d || '').length;
// ---- the bundle
const parts = JSON.parse(fs.readFileSync(R('backend/parts.json'), 'utf8')); const have = new Set(walk(R('backend/src')));
const lines = parts.map(p => { if (p === '@ASSETS') return 'const ASSETS=' + assetsJson + ';'; if (!have.delete(p)) throw new Error('backend/src/' + p + ' missing (or listed twice)'); return fs.readFileSync(R('backend/src/' + p), 'utf8'); });
if (have.size) throw new Error('backend/src has files not listed in parts.json: ' + [...have].join(', '));
const txt = lines.join(NL), md5 = crypto.createHash('md5').update(txt).digest('hex');
if (check !== null) {
  let want, what;
  if (check) { want = crypto.createHash('md5').update(fs.readFileSync(path.resolve(check))).digest('hex'); what = check; }
  else { const ver = fs.readFileSync(R('VERSION'), 'utf8').trim(); want = JSON.parse(fs.readFileSync(R('releases/' + ver + '.json'), 'utf8')).md5; what = 'release ' + ver; }
  console.log((md5 === want ? 'same' : 'DIFFERENT') + '  build ' + md5 + '  vs ' + what + ' ' + want); process.exit(md5 === want ? 0 : 1);
}
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, txt);
console.log(md5 + '  ' + path.relative(root, out) + '  (' + txt.length + ' chars, page ' + pageLen + ')');
