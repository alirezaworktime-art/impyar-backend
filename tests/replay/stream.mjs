// Stream builder for the backend replay proof: runs the test suites and the golden snapshot with RECORD set, so every request
// the tests and the UI send (and every row the tests write straight into the database) lands in one stream file.
// usage: node tests/replay/stream.mjs [--bundle <file>] [--suites all|none|<a,b,...>] [--no-golden] [--out <file.jsonl>] [--stats-only]
//   --bundle   the bundle that serves while recording (default dist/worker.js)
//   --suites   all (default: tools/test-all.mjs, 9 suites, ~8 min) | none | comma list of suite files, e.g. dm5/t-dm5.mjs,sec/t-sec1.mjs
//   --no-golden  skip tests/golden/snap.mjs + flows.mjs (label "replay-rec" → tests/golden/out/replay-rec[.flows], ~30 min)
//   --out      default tests/replay/streams/full.jsonl (overwritten). Keep streams out of git (README.md).
//   --stats-only  record nothing; only print the statistics (and md5) of the existing --out file
// then: node tests/replay/replay.mjs tests/replay/streams/full.jsonl <bundleA> <bundleB>
// A recording is NOT reproducible (wall-clock time, random test ports): keep the stream file and its md5 as the reference and
// replay old and new bundles from that same file. Never re-record between "before" and "after".
// Exit 1 if a suite or the golden run fails while recording (the stream is still written).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null };
const bundle = path.resolve(arg('--bundle') || path.join(root, 'dist/worker.js')), suites = arg('--suites') || 'all', golden = !process.argv.includes('--no-golden');
const out = path.resolve(arg('--out') || path.join(root, 'tests/replay/streams/full.jsonl')), statsOnly = process.argv.includes('--stats-only');
let bad = 0; const t0 = Date.now();
if (!statsOnly) {
  if (!fs.existsSync(bundle)) { console.log('no bundle: ' + bundle); process.exit(2) }
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.rmSync(out, { force: true });
  const env = { ...process.env, RECORD: out, WORKER: bundle };
  const run = (args, cwd, label) => { const t = Date.now(), r = spawnSync(process.execPath, ['--no-warnings', ...args], { cwd, env, encoding: 'utf8', maxBuffer: 256 << 20, timeout: 3600000 });
    const o = ((r.stdout || '') + (r.stderr || '')).trim(); console.log(`${r.status === 0 ? 'ok    ' : 'FAILED'} ${label} (${Math.round((Date.now() - t) / 1000)}s)`); if (r.status !== 0) { bad++; console.log(o.split('\n').slice(-8).map(l => '    ' + l.slice(0, 300)).join('\n')) } return o };
  if (suites === 'all') console.log(run([path.join(root, 'tools/test-all.mjs'), bundle], root, 'tools/test-all.mjs').split('\n').filter(l => /ALL OK|FAILED|EVERY/.test(l)).join('\n'));
  else if (suites !== 'none') for (const f of suites.split(',')) { const o = run([path.basename(f)], path.join(root, 'tests', path.dirname(f)), f); if (!/ALL OK\s*$/.test(o)) { bad++; console.log('    (no ALL OK) ' + f) } }
  if (golden) run([path.join(root, 'tests/golden/snap.mjs'), 'replay-rec'], root, 'tests/golden/snap.mjs replay-rec');
  if (golden) run([path.join(root, 'tests/golden/flows.mjs'), 'replay-rec'], root, 'tests/golden/flows.mjs replay-rec');
}
// stats
if (!fs.existsSync(out)) { console.log('no stream: ' + out); process.exit(2) }
const buf = fs.readFileSync(out), c = { start: 0, req: 0, ext: 0, warn: 0 }, meth = {}, acts = new Set(); let extOps = 0;
for (const l of buf.toString('utf8').split('\n')) { if (!l.trim()) continue; const e = JSON.parse(l); c[e.k] = (c[e.k] || 0) + 1; if (e.k === 'ext') extOps += e.ops.length;
  if (e.k === 'req') { meth[e.method] = (meth[e.method] || 0) + 1; if (e.method === 'POST') try { const a = JSON.parse(e.body).action; if (a) acts.add(String(a)) } catch (x) { } } }
console.log(`stream ${out}\n  md5 ${crypto.createHash('md5').update(buf).digest('hex')}  (keep this file and md5 as the reference; recordings are not reproducible)`);
console.log(`  ${(buf.length / 1048576).toFixed(1)} MB  sessions ${c.start}  requests ${c.req} (${Object.keys(meth).sort().map(k => k + ' ' + meth[k]).join(', ')})  distinct POST actions ${acts.size}  external-write events ${c.ext} (${extOps} row ops)  overlap warnings ${c.warn}`);
if (!statsOnly) console.log(`  elapsed ${Math.round((Date.now() - t0) / 1000)}s`);
process.exit(bad ? 1 : 0);
