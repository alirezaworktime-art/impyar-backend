// Tool noise of the golden net: runs the SAME bundle twice (snap.mjs → out/<name>-a, out/<name>-b; flows.mjs → out/<name>-a.flows,
// out/<name>-b.flows), compares the two with cmp.mjs and writes tests/golden/noise.json = every difference between the two runs
// (screenshots with their pixel box and max delta, request / error / database / step differences). Whatever differs between two
// runs of one bundle is the tool's own noise; cmp.mjs --noise tests/golden/noise.json reports it apart and does not fail on it.
// usage: WORKER=<bundle> node tests/golden/x2.mjs <name> [roles] [--merge] [--no-snap] [--no-flows] [--noise <file>]
//   roles      comma list for snap.mjs (default all 7); compare later runs only with the SAME role list
//   --merge    add to the noise already in the noise file (run x2 more than once to catch rarer noise)
//   --no-snap / --no-flows   run only one of the two
//   --noise    noise file to write (default tests/golden/noise.json)
//   --pair <A> <B>   run nothing: take the noise from two EXISTING runs of the same bundle (out/<A>[.flows], out/<B>[.flows]),
//              e.g. a third run against the first: x2.mjs --pair base-a base-c --merge  (noise found by one x2 is not all noise)
//        node tests/golden/x2.mjs --pair <A> <B> [--merge] [--noise <file>]
// noise.json "patterns" ([{ tag, area: errors, key, why }]) and "movingReads" (known reads sent by a timer) are written by hand
// for noise that moves between screens; x2 keeps them (cmp.mjs explains both).
// Never written as noise (reported as REFUSED, exit 1): money sums, row counts, flow step money / missing request / broken step,
// any request that is not a known read (common.mjs READ), whole tables, missing files / incomplete runs, screen texts, screenshots
// in one run only, ask / dialog / flow notes, screen size changes, screenshot boxes over common.mjs MAX_BOX_SHARE of the screen
// (or over BIG_BOX_SHARE with a max delta over BIG_BOX_MX).
// Noise is taken from BOTH directions: an error line that is only in run A ('gone in B', info for cmp) is noise too, else a
// later run that lands on the other side fails. The final check runs cmp A B and cmp B A with the noise file; both must exit 0.
// A flows run with a broken step (flows.mjs exit 4) stops x2 (exit 1): a broken write path is not a baseline.
// then: node tests/golden/cmp.mjs <before> <after> --noise tests/golden/noise.json
// exit 0 = written; 1 = a run failed; 2 = usage
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { neverNoise, screenNoiseOk, boxArea, MAX_BOX_SHARE, BIG_BOX_SHARE, BIG_BOX_MX } from './common.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..'), args = process.argv.slice(2);
const flag = k => { const i = args.indexOf(k); if (i < 0) return false; args.splice(i, 1); return true };
const opt = k => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v };
const pairI = args.indexOf('--pair'), pair = pairI < 0 ? null : args.splice(pairI, 3).slice(1);
const merge = flag('--merge'), noSnap = flag('--no-snap'), noFlows = flag('--no-flows'), NF = path.resolve(opt('--noise') || path.join(HERE, 'noise.json')), [name, roles] = args;
if (pair ? (pair.length !== 2 || !pair[1]) : (!name || !process.env.WORKER || (noSnap && noFlows))) { console.log('usage: WORKER=<bundle> node tests/golden/x2.mjs <name> [roles] [--merge] [--no-snap] [--no-flows] [--noise <file>]\n       node tests/golden/x2.mjs --pair <A> <B> [--merge] [--noise <file>]'); process.exit(2); }
const T = {}, node = (label, script, ...a) => { const t = Date.now(); console.log(`\n---- ${label}: node ${path.relative(ROOT, script)} ${a.join(' ')}`);
  const r = spawnSync(process.execPath, ['--no-warnings', script, ...a], { cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 256 << 20, timeout: 3600000 });
  const o = (r.stdout || '') + (r.stderr || ''); T[label] = Math.round((Date.now() - t) / 1000); console.log(o.trim().split('\n').slice(-4).join('\n') + `\n     (${T[label]} s, exit ${r.status})`); return { status: r.status, out: o } };
const A = pair ? pair[0] : name + '-a', B = pair ? pair[1] : name + '-b';
if (!pair) for (const l of [A, B]) {
  if (!noSnap && node('snap ' + l, path.join(HERE, 'snap.mjs'), l, ...(roles ? [roles] : [])).status !== 0) { console.log('snap.mjs failed'); process.exit(1); }
  if (!noFlows && node('flows ' + l, path.join(HERE, 'flows.mjs'), l).status !== 0) { console.log('flows.mjs failed'); process.exit(1); }
}
// cmp needs both halves present: a skipped half is compared only if it exists from an earlier run
// noise is only noise between runs of ONE bundle
const md5Of = l => { for (const d of [l, l + '.flows']) try { return JSON.parse(fs.readFileSync(path.join(HERE, 'out', d, 'summary.json'), 'utf8')).workerMd5 } catch (e) { } return '' };
if (md5Of(A) !== md5Of(B)) { console.log(`not the same bundle: ${A} ${md5Of(A) || '?'} vs ${B} ${md5Of(B) || '?'}`); process.exit(1); }
const tmp = path.join(HERE, 'out', (pair ? A + '-' + B : name) + '-x2-diffs.json');
if (!pair && noSnap) for (const l of [A, B]) fs.rmSync(path.join(HERE, 'out', l), { recursive: true, force: true });
if (!pair && noFlows) for (const l of [A, B]) fs.rmSync(path.join(HERE, 'out', l + '.flows'), { recursive: true, force: true });
const c = node('cmp', path.join(HERE, 'cmp.mjs'), A, B, '--json', tmp); if (c.status === 2) process.exit(1);
const D = JSON.parse(fs.readFileSync(tmp, 'utf8')).diffs;
// ---- the noise file
const old = merge && fs.existsSync(NF) ? JSON.parse(fs.readFileSync(NF, 'utf8')) : { screens: {}, items: [], runs: [] };
const screens = { ...(old.screens || {}) }, items = new Set(old.items || []), refused = [];
// what can never be noise (common.mjs neverNoise; a screenshot box over MAX_BOX_SHARE of the screen, or a size change) is NOT
// written: it is reported and x2 exits 1 — the tool (or the app) is not deterministic there and must be fixed, not masked.
const area = boxArea, dims = p => String(p.size).split(' ')[0].split('x').map(Number);
for (const d of D) { if (d.info && d.area !== 'errors') continue; // 'gone' errors count as noise candidates too (both directions)
  if (d.area === 'screens' && d.px) { const k = d.tag + '/' + d.key, o = screens[k], p = d.px, [w, h] = dims(p);
    if (!(p.n > 0) || !p.box) { refused.push(d.id + '  (screen size changed)'); continue; }
    const nb = o && o.box ? [Math.min(o.box[0], p.box[0]), Math.min(o.box[1], p.box[1]), Math.max(o.box[2], p.box[2]), Math.max(o.box[3], p.box[3])] : p.box;
    const nmx = Math.max(o ? o.mx : 0, p.mx);
    if (!screenNoiseOk(nb, nmx, w, h)) { refused.push(d.id + `  (box ${JSON.stringify(nb)} = ${Math.round(100 * area(nb) / (w * h))}% of the screen, max delta ${nmx}: over ${MAX_BOX_SHARE * 100}%, or over ${BIG_BOX_SHARE * 100}% with delta > ${BIG_BOX_MX})`); continue; }
    screens[k] = { n: Math.max(o ? o.n : 0, p.n), mx: Math.max(o ? o.mx : 0, p.mx), box: nb }; }
  else if (neverNoise(d.tag, d.area, d.key)) refused.push(d.id.slice(0, 300) + '  (never noise: money / data / write)');
  else items.add(d.id); }
const md5 = (() => { try { return JSON.parse(fs.readFileSync(path.join(HERE, 'out', fs.existsSync(path.join(HERE, 'out', A, 'summary.json')) ? A : A + '.flows', 'summary.json'), 'utf8')).workerMd5 } catch (e) { return '' } })();
const N = { about: 'golden tool noise: differences between two runs of the SAME bundle (made by x2.mjs; used by cmp.mjs --noise). Screens: pixel box and max delta allowed; items: <run>|<area>|<key>.',
  roles: roles || old.roles || 'staff,doctor,consultant,surgery,manager,accountant,inventory', runs: [...(old.runs || []), { a: A, b: B, workerMd5: md5, snap: !noSnap, flows: !noFlows, seconds: T }],
  screens: Object.fromEntries(Object.entries(screens).sort()), items: [...items].sort() };
// hand-written noise classes are kept even without --merge (cmp.mjs: a difference whose id matches a pattern is noise)
if (fs.existsSync(NF)) { const o = JSON.parse(fs.readFileSync(NF, 'utf8')); if (o.patterns && o.patterns.length) N.patterns = o.patterns; if (o.movingReads && o.movingReads.length) N.movingReads = o.movingReads; }
fs.writeFileSync(NF, JSON.stringify(N, null, 1) + '\n');
const by = {}; for (const d of D) { const k = d.tag + ' ' + d.area; by[k] = (by[k] || 0) + 1 }
const fl = (() => { try { return JSON.stringify(JSON.parse(fs.readFileSync(path.join(HERE, 'out', A + '.flows', 'db.json'), 'utf8'))) === JSON.stringify(JSON.parse(fs.readFileSync(path.join(HERE, 'out', B + '.flows', 'db.json'), 'utf8'))) } catch (e) { return null } })();
console.log(`\nNOISE ${path.relative(ROOT, NF)}: ${Object.keys(N.screens).length} screens, ${N.items.length} items` + (merge ? ` (merged; ${N.runs.length} x2 runs)` : '') + `\n  this run: ${JSON.stringify(by)}`
  + (fl === null ? '' : `\n  flows database dumps of the two runs: ${fl ? 'IDENTICAL' : 'DIFFERENT (see noise items flows|db|...)'}`) + `\n  seconds: ${JSON.stringify(T)}`);
if (refused.length) { console.log(`
REFUSED as noise (${refused.length}) — two runs of the same bundle differ where they must not; fix the tool, do not mask:`); refused.slice(0, 40).forEach(r => console.log('  ' + r)); }
// the noise file must cover the two runs in BOTH directions
const v = node('check A B', path.join(HERE, 'cmp.mjs'), A, B, '--noise', NF), w = node('check B A', path.join(HERE, 'cmp.mjs'), B, A, '--noise', NF);
console.log(`
x2 check: cmp ${A} ${B} exit ${v.status}, cmp ${B} ${A} exit ${w.status}` + (refused.length ? `, ${refused.length} REFUSED` : ''));
process.exit(v.status === 0 && w.status === 0 && !refused.length ? 0 : 1);
