// One-time import: takes a deployed bundle (worker-<site>-<ver>.mjs) apart into backend/ and frontend/ source files.
// `node tools/build.mjs` puts them back together; the result must be byte-identical to the bundle that was imported.
// usage: node tools/import-bundle.mjs <bundle> [--force]
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), [inp, force] = process.argv.slice(2);
if (!inp) { console.log('usage: node tools/import-bundle.mjs <bundle> [--force]'); process.exit(1); }
for (const d of ['backend', 'frontend']) if (fs.existsSync(path.join(root, d))) { if (force !== '--force') { console.log(d + '/ exists; not overwriting (use --force on a fresh copy only)'); process.exit(1); } fs.rmSync(path.join(root, d), { recursive: true }); }
const NL = '\n', src = fs.readFileSync(inp, 'utf8'), L = src.split(NL), ai = L.findIndex(l => l.startsWith('const ASSETS='));
if (ai < 0 || L.some(l => l.startsWith('const CODE'))) throw new Error('unexpected bundle shape');
const W = (f, data) => { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); };
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
// ---- backend: the server lines, cut at every section header («/* ---- name (owner, date): …»)
const parts = []; let cur = { name: 'core', lines: [] };
const push = () => { if (cur.lines.length) parts.push(cur); };
L.forEach((l, i) => { if (i === ai) { push(); parts.push({ assets: true }); cur = { name: 'core2', lines: [] }; return; }
  const m = /^\/\* -{4,} ?([A-Za-z]+[0-9]+[a-z]?)\b/.exec(l); if (m || l === 'export default {') { push(); cur = { name: m ? m[1] : 'entry', lines: [] }; } cur.lines.push(l); }); push();
const bman = []; let n = 0;
for (const p of parts) { if (p.assets) { bman.push('@ASSETS'); continue; } const f = String(n++).padStart(3, '0') + '-' + slug(p.name) + '.js'; W('backend/src/' + f, p.lines.join(NL)); bman.push(f); }
W('backend/parts.json', JSON.stringify(bman, null, 1) + NL);
// ---- frontend: every asset is a file; the page is a template + its style and script blocks
const A = JSON.parse(L[ai].slice('const ASSETS='.length).replace(/;\s*$/, '')); if (L[ai] !== 'const ASSETS=' + JSON.stringify(A) + ';') throw new Error('ASSETS line does not round-trip');
const aman = [];
for (const [k, f] of Object.entries(A)) { const e = { path: k, type: f.t, keys: Object.keys(f) };
  if (k === '/index.html' && f.d === A['/'].d) { e.alias = '/'; aman.push(e); continue; }
  if (k === '/') { e.page = true; aman.push(e); continue; }
  const file = 'public/' + (k === '/p' ? 'p.html' : k === '/f' ? 'f.html' : k.slice(1)); e.file = file; e.b = f.b; if (f.z) e.brotli = true;
  W('frontend/' + file, f.b ? Buffer.from(f.d, 'base64') : f.d); if (f.b && Buffer.from(f.d, 'base64').toString('base64') !== f.d) throw new Error('base64 ' + k); aman.push(e); }
const page = A['/']; const pe = aman.find(e => e.page); pe.b = page.b; if (page.z) pe.brotli = true;
let css = 0, js = 0; const blocks = [];
const tpl = page.d.replace(/<(style|script)((?:\s[^>]*)?)>([\s\S]*?)<\/\1>/g, (all, tag, attrs, body) => { if (tag === 'script' && /\ssrc\s*=/.test(attrs)) return all;
  const m = /^\s*\/\*[\s-]*([A-Za-z]+[0-9]+[a-z]?)\b/.exec(body.slice(0, 300)), lab = m ? '-' + slug(m[1]) : '';
  const f = tag === 'style' ? 'css/' + String(css++).padStart(2, '0') + lab + '.css' : 'js/' + String(js++).padStart(3, '0') + lab + '.js'; W('frontend/src/' + f, body); blocks.push(f);
  return '<' + tag + attrs + '>@@INCLUDE ' + f + '@@</' + tag + '>'; });
if (/@@INCLUDE /.test(page.d)) throw new Error('marker clash');
W('frontend/src/index.html', tpl); W('frontend/assets.json', JSON.stringify(aman, null, 1) + NL);
console.log('imported', inp, 'md5', crypto.createHash('md5').update(src).digest('hex'), '| backend parts', n, '| css', css, 'js', js, '| assets', aman.length);
