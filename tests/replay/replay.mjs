// Backend replay proof: the same recorded requests against two bundles must give the same responses and the same database.
// usage: node tests/replay/replay.mjs <stream.jsonl> <bundleA> <bundleB> [--out <dir>] [--show <n>] [--strict-fidelity]
//   <stream.jsonl>  made by tests/replay/stream.mjs (or any run with RECORD=<file> — see tests/replay/record.mjs)
//   --out <dir>     where the per-bundle results and report.txt go (default tests/replay/out/<A>-vs-<B>)
//   --show <n>      how many differences to print per kind (default 20)
//   --strict-fidelity  also fail when replay A does not reproduce the recorded responses byte for byte
// How: each bundle runs in its own child process (fresh module per recorded server session), on a FRESH empty database per
// session; the recorded "external" rows (written by the tests straight into the DB) are applied at the same points; every request
// runs alone with the clock frozen at its recorded time and Math.random / crypto seeded by its number (tests/replay/det.mjs), so
// A and B see identical inputs. Timer delays inside the worker (failed-login slow-downs) are collapsed to 0 ms; the clock is frozen anyway.
// Compared, per session: every response (status, content-type, body) and, at the end, the whole database table by table:
// row counts, money column sums (columns matching MONEY in db.mjs), money sums inside JSON text columns, and all rows.
// Normalisation (applied to STRINGS only, never to numbers; listed in README.md): uuids → #u, 64/40/32-hex with a letter
// (hashes, salts, tokens) → #h, p2$… password hashes → #pw, ISO timestamps → #ts, string values of keys/columns named like an
// id/token/salt/hash → #id. Raw (un-normalised) difference counts are printed too.
// Also reported (info, not part of the gate): money inside responses (sum of money keys in every JSON response, A vs B),
// recorded test writes (ext) that hit no row in A or B (sign that ids shifted), and action coverage: which router action names
// found in bundle A (`case 'x'` labels and `action === 'x'` literals, ASSETS line skipped) the stream never sends — a SAME
// says nothing about those. Full lists go to coverage.txt.
// Output files in --out: report.txt (no timings, byte-stable for the same inputs), A.jsonl, B.jsonl, money.json, coverage.txt.
// Printed diffs mask passwords, phone numbers and phone/national-id fields; A.jsonl/B.jsonl keep the fake data as is.
// Exit 0 = no difference; 1 = any response or database difference (or a run error). Plain node + node:sqlite, no dependencies.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { spawn } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
import { installDet } from './det.mjs'; import { applyOps, dumpDb, moneyIn } from './db.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), SELF = fileURLToPath(import.meta.url);
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null };
const readJsonl = f => fs.readFileSync(f, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

// group a stream into sessions (one per recorded server), events in handling order
function sessions(file) {
  const S = new Map();
  for (const e of readJsonl(file)) { if (!S.has(e.sid)) S.set(e.sid, { sid: e.sid, start: null, ev: [] }); const s = S.get(e.sid); if (e.k === 'start') s.start = e; else if (e.k !== 'warn') s.ev.push(e); else (s.warn = s.warn || []).push(e.n) }
  for (const s of S.values()) s.ev.sort((a, b) => a.n - b.n || (a.k === 'ext' ? -1 : 1) - (b.k === 'ext' ? -1 : 1));
  return [...S.values()];
}

// ================= child: replay one bundle =================
if (process.argv[2] === '--run') {
  const [, , , streamF, bundle, outF] = process.argv;
  const det = installDet(); const ST = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => ST(f, 0, ...a);
  const out = fs.openSync(outF, 'w'), put = o => fs.writeSync(out, JSON.stringify(o) + '\n');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'impyar-replay-'));
  try {
    let si = 0;
    for (const s of sessions(streamF)) {
      si++; const dbf = path.join(tmp, 's' + si + '.db'), sdb = new DatabaseSync(dbf); sdb.exec('PRAGMA journal_mode=WAL');
      // ---- the D1 shim: same code as tests/srv.mjs (fidelity vs the recording proves they still match)
      const norm = a => a.map(v => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
      const mk = (sql, args = []) => ({ sql, args,
        bind(...a) { return mk(sql, norm(a)) },
        _all() { const st = sdb.prepare(sql); return st.all(...args) },
        async first(col) { const r = this._all()[0]; if (!r) return null; return col ? r[col] : r },
        async all() { const st = sdb.prepare(sql); const isQ = /^\s*(select|with|pragma)/i.test(sql) || /\breturning\b/i.test(sql); if (isQ) return { results: st.all(...args), success: true, meta: {} }; const i = st.run(...args); return { results: [], success: true, meta: { changes: Number(i.changes), last_row_id: Number(i.lastInsertRowid) } } },
        async run() { return this.all() },
        async raw() { return this._all().map(r => Object.values(r)) } });
      const DB = { prepare: sql => mk(sql), async exec(sql) { sdb.exec(sql); return { count: 1 } },
        async batch(L) { const out = []; sdb.exec('BEGIN'); try { for (const s of L) out.push(await s.all()); sdb.exec('COMMIT') } catch (e) { sdb.exec('ROLLBACK'); throw e } return out } };
      // fresh module instance per session (the recording had one server process per session)
      const worker = (await import(pathToFileURL(path.resolve(bundle)).href + '?replay-session=' + si)).default;
      const miss0 = s.start && s.start.ops.length ? applyOps(sdb, s.start.ops) : 0;
      put({ k: 'session', sid: s.sid, i: si, warn: s.warn || [] }); if (miss0) put({ k: 'miss', n: 0, missed: miss0 });
      for (const e of s.ev) {
        if (e.k === 'ext') { const m = applyOps(sdb, e.ops); if (m) put({ k: 'miss', n: e.n, missed: m }); continue }
        const body = ['GET', 'HEAD'].includes(e.method) ? undefined : (e.bodyEnc === 'b64' ? Buffer.from(e.body, 'base64') : Buffer.from(e.body || '', 'utf8'));
        const r = { k: 'res', n: e.n, method: e.method, action: (() => { try { return JSON.parse(e.body).action || '' } catch (x) { return '' } })() };
        det.begin(e.n, e.t);
        try { const res = await worker.fetch(new Request(e.url, { method: e.method, headers: e.headers, body }), { DB }); const b = Buffer.from(await res.arrayBuffer());
          r.status = res.status; r.ctype = res.headers.get('content-type') || '';
          if (e.res.enc === 'sha256') { r.enc = 'sha256'; r.body = sha(b) } else { const t = b.toString('utf8'); if (Buffer.from(t, 'utf8').equals(b)) { r.enc = 'utf8'; r.body = t } else { r.enc = 'b64'; r.body = b.toString('base64') } } }
        catch (err) { r.error = String(err && err.message || err) }
        finally { det.end() }
        if (r.enc === 'utf8') { const m = moneyIn(r.body); if (m !== null) r.money = m }
        // fidelity: same bytes as the server returned while recording?
        const rec = e.res; r.fid = rec.error ? (r.error ? 1 : 0) : (!r.error && rec.status === r.status && rec.body === r.body && rec.enc === r.enc) ? 1 : 0;
        put(r);
      }
      put({ k: 'db', sid: s.sid, dump: dumpDb(sdb) }); sdb.close();
    }
  } finally { fs.closeSync(out); fs.rmSync(tmp, { recursive: true, force: true }) }
  process.exit(0);
}

// ================= parent: run both, compare =================
const [streamF, bA, bB] = process.argv.slice(2).filter((a, i, L) => !a.startsWith('--') && !(i > 0 && ['--out', '--show'].includes(L[i - 1])));
if (!streamF || !bA || !bB) { console.log('usage: node tests/replay/replay.mjs <stream.jsonl> <bundleA> <bundleB> [--out <dir>] [--show <n>] [--strict-fidelity]'); process.exit(2) }
for (const f of [streamF, bA, bB]) if (!fs.existsSync(f)) { console.log('missing: ' + f); process.exit(2) }
const SHOW = Number(arg('--show') || 20), STRICT = process.argv.includes('--strict-fidelity');
const OUT = path.resolve(arg('--out') || path.join(HERE, 'out', path.basename(bA).replace(/\.\w+$/, '') + '-vs-' + path.basename(bB).replace(/\.\w+$/, '')));
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
// masking for PRINTED text only (report/stdout): passwords, phone/mobile/national-id fields, and Iranian mobile numbers anywhere
const SECRET = /"(password|pw|pass|pwd|\w*phone\w*|\w*mobile\w*|mob|tel|nid|ncode|melli\w*|national\w*)"\s*:\s*"[^"]*"/gi;
const mask = s => String(s).replace(SECRET, '"$1":"***"').replace(/(?<!\d)(\+98|0098|0)9\d{9}(?!\d)/g, '#phone');
const clip = (s, n = 160) => { s = mask(s); return s.length > n ? s.slice(0, n) + '…' : s };
const runOne = (bundle, tag) => new Promise(res => { const f = path.join(OUT, tag + '.jsonl'); let err = '';
  const p = spawn(process.execPath, ['--no-warnings', SELF, '--run', path.resolve(streamF), path.resolve(bundle), f], { stdio: ['ignore', 'ignore', 'pipe'] });
  p.stderr.on('data', d => err += d); p.on('exit', code => res({ code, err, f })) });
const [RA, RB] = await Promise.all([runOne(bA, 'A'), runOne(bB, 'B')]);
const lines = []; const say = s => { lines.push(s); console.log(s) }; const elapsed = () => `(${Math.round((Date.now() - t0) / 1000)}s)`;
if (RA.code !== 0 || RB.code !== 0) { say('RUN ERROR  A exit ' + RA.code + '  B exit ' + RB.code); say(mask((RA.err + '\n' + RB.err).trim().split('\n').slice(-15).join('\n'))); fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n') + '\n'); process.exit(1) }

// ---- normalisation: strings only
const KEYID = /^(id|_id|\w*Id|sid|uid|tok|token|salt|hash|sig|nonce|ph)$/;
const normS = s => s.replace(/\bp2\$\d+\$[0-9a-f]+\$[0-9a-f]+/g, '#pw')
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '#u')
  .replace(/\b(?=[0-9]*[a-f])[0-9a-f]{64}\b|\b(?=[0-9]*[a-f])[0-9a-f]{40}\b|\b(?=[0-9]*[a-f])[0-9a-f]{32}\b/gi, '#h')
  .replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)\b/g, '#ts');
const normV = (v, k) => typeof v === 'string' ? (k && KEYID.test(k) ? '#id' : normS(v)) : Array.isArray(v) ? v.map(x => normV(x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([kk, x]) => [normS(kk), normV(x, kk)])) : v;
const normBody = r => { if (r.error) return 'ERROR ' + normS(r.error); if (r.enc !== 'utf8') return r.enc + ':' + r.body; try { return JSON.stringify(normV(JSON.parse(r.body))) } catch (e) { return normS(r.body) } };
const normRow = j => JSON.stringify(normV(JSON.parse(j)));
// first differing place of two JSON texts (for the report)
function where(a, b) { let x, y; try { x = JSON.parse(a); y = JSON.parse(b) } catch (e) { let i = 0; while (i < a.length && a[i] === b[i]) i++; return { at: 'char ' + i, a: a.slice(Math.max(0, i - 40), i + 80), b: b.slice(Math.max(0, i - 40), i + 80) } }
  const go = (p, u, v) => { if (JSON.stringify(u) === JSON.stringify(v)) return null; if (u && v && typeof u === 'object' && typeof v === 'object' && Array.isArray(u) === Array.isArray(v)) { for (const k of new Set([...Object.keys(u), ...Object.keys(v)])) { const r = go(p + '.' + k, u[k], v[k]); if (r) return r } } return { at: p || '(root)', a: JSON.stringify(u), b: JSON.stringify(v) } };
  return go('', x, y) }

// ---- read both results
const load = f => { const S = []; let cur = null; for (const e of readJsonl(f)) { if (e.k === 'session') { cur = { ...e, res: [], db: null, miss: [] }; S.push(cur) } else if (e.k === 'res') cur.res.push(e); else if (e.k === 'miss') cur.miss.push(e); else if (e.k === 'db') cur.db = e.dump } return S };
const SA = load(RA.f), SB = load(RB.f);
let respDiff = 0, respRaw = 0, nReq = 0, fidA = 0, fidB = 0, dbDiff = 0, warns = 0; const shown = { resp: 0 };
let resMoneyA = 0, resMoneyB = 0, resMoneyDiff = 0, missA = 0, missB = 0; const acts = new Map();
const sumsA = {}, sumsB = {};
if (SA.length !== SB.length) { say('DIFF  sessions: A ' + SA.length + ' vs B ' + SB.length); dbDiff++ }
for (let i = 0; i < Math.min(SA.length, SB.length); i++) {
  const a = SA[i], b = SB[i]; warns += a.warn.length;
  if (a.res.length !== b.res.length) { say(`DIFF  session ${i + 1}: ${a.res.length} vs ${b.res.length} responses`); respDiff++ }
  for (let j = 0; j < Math.min(a.res.length, b.res.length); j++) {
    const x = a.res[j], y = b.res[j]; nReq++; fidA += x.fid ? 0 : 1; fidB += y.fid ? 0 : 1; if (x.action) acts.set(x.action, (acts.get(x.action) || 0) + 1);
    resMoneyA += x.money || 0; resMoneyB += y.money || 0; if ((x.money ?? null) !== (y.money ?? null)) resMoneyDiff++;
    if (x.status !== y.status || x.body !== y.body || x.ctype !== y.ctype || x.error !== y.error) respRaw++;
    const nx = normBody(x), ny = normBody(y);
    if (x.status !== y.status || x.ctype !== y.ctype || nx !== ny) { respDiff++;
      if (shown.resp++ < SHOW) { const w = where(nx, ny); say(`DIFF  response  session ${i + 1} #${x.n} ${x.method} ${x.action || ''}  status ${x.status}/${y.status}  at ${w ? w.at : '?'}\n        A: ${clip(w ? w.a : nx)}\n        B: ${clip(w ? w.b : ny)}`) } }
  }
  for (const [tag, L] of [['A', a.miss], ['B', b.miss]]) for (const m of L) { if (tag === 'A') missA += m.missed; else missB += m.missed;
    if (tag === 'B' && !a.miss.some(z => z.n === m.n && z.missed === m.missed)) say(`NOTE  session ${i + 1}: the test's direct DB write recorded before #${m.n} matched no row in B (${m.missed} op(s)) — ids in B probably differ from the recording (see README: random draws)`) }
  // database
  const da = a.db || {}, db = b.db || {}; let shownDb = 0;
  for (const t of [...new Set([...Object.keys(da), ...Object.keys(db)])].sort()) {
    const A = da[t], B = db[t]; if (!A || !B) { dbDiff++; say(`DIFF  db session ${i + 1} table ${t}: only in ${A ? 'A' : 'B'}`); continue }
    if (A.count !== B.count) { dbDiff++; say(`DIFF  db session ${i + 1} ${t}: rows ${A.count} vs ${B.count}`) }
    for (const kind of ['sums', 'jsonSums']) for (const c of new Set([...Object.keys(A[kind]), ...Object.keys(B[kind])])) {
      const k = t + '.' + c; sumsA[k] = (sumsA[k] || 0) + (A[kind][c] ?? 0); sumsB[k] = (sumsB[k] || 0) + (B[kind][c] ?? 0);
      if (A[kind][c] !== B[kind][c]) { dbDiff++; say(`DIFF  money session ${i + 1} ${t}.${c}: ${A[kind][c]} vs ${B[kind][c]}  (diff ${(B[kind][c] ?? 0) - (A[kind][c] ?? 0)})`) } }
    const cnt = (L, m, s) => { for (const r of L) m.set(r, (m.get(r) || 0) + s) };
    const m = new Map(); cnt(A.rows.map(normRow), m, 1); cnt(B.rows.map(normRow), m, -1);
    const onlyA = [...m].filter(([, v]) => v > 0), onlyB = [...m].filter(([, v]) => v < 0);
    if (onlyA.length || onlyB.length) { dbDiff++; say(`DIFF  db session ${i + 1} ${t}: ${onlyA.length} row(s) only in A, ${onlyB.length} only in B`);
      for (const [r] of [...onlyA.map(x => ['A ' + x[0]]), ...onlyB.map(x => ['B ' + x[0]])].slice(0, shownDb < SHOW ? 6 : 0)) { shownDb++; say('        ' + clip(r, 300)) } }
  }
}
// raw DB rows (no normalisation), info only
let dbRaw = 0; for (let i = 0; i < Math.min(SA.length, SB.length); i++) for (const t in SA[i].db || {}) { const x = SA[i].db[t], y = (SB[i].db || {})[t]; if (!y || x.rows.join('\n') !== y.rows.join('\n')) dbRaw++ }
const tabs = SA.reduce((a, s) => a + Object.keys(s.db || {}).length, 0), rows = SA.reduce((a, s) => a + Object.values(s.db || {}).reduce((x, t) => x + t.count, 0), 0);
const moneyKeys = Object.keys(sumsA).filter(k => sumsA[k] || sumsB[k]).sort();
say('');
say(`stream      ${path.resolve(streamF)}`);
say(`A           ${path.resolve(bA)}  md5 ${crypto.createHash('md5').update(fs.readFileSync(bA)).digest('hex')}`);
say(`B           ${path.resolve(bB)}  md5 ${crypto.createHash('md5').update(fs.readFileSync(bB)).digest('hex')}`);
say(`sessions    ${SA.length}   requests ${nReq}   final tables ${tabs}   final rows ${rows}   money columns with a non-zero sum ${moneyKeys.length}`);
say(`money total A ${moneyKeys.reduce((x, k) => x + sumsA[k], 0)}   B ${moneyKeys.reduce((x, k) => x + sumsB[k], 0)}   (all sessions, all money columns + JSON money keys)`);
fs.writeFileSync(path.join(OUT, 'money.json'), JSON.stringify(Object.fromEntries(moneyKeys.map(k => [k, { A: sumsA[k], B: sumsB[k] }])), null, 1));
say(`responses   ${respDiff} different (normalised)   ${respRaw} different raw`);
say(`database    ${dbDiff} difference(s) (counts, money sums, normalised rows)   ${dbRaw} table(s) differ raw`);
say(`resp money  A ${resMoneyA}   B ${resMoneyB}   responses whose money differs ${resMoneyDiff}   (sum of money keys in JSON responses; info — any such response is already a response difference)`);
say(`fidelity    replay A ≠ recording: ${fidA}   replay B ≠ recording: ${fidB}   (recorded overlap warnings: ${warns})   test writes that hit no row: A ${missA}  B ${missB}`);
// ---- coverage: router action names in bundle A vs actions the stream sends
const codeA = fs.readFileSync(bA, 'utf8').split('\n').filter(l => !l.startsWith('const ASSETS=')).join('\n'), names = new Set();
for (const m of codeA.matchAll(/\bcase\s+'([A-Za-z][A-Za-z0-9_]*)'\s*:|\baction\s*===?\s*'([A-Za-z][A-Za-z0-9_]*)'/g)) names.add(m[1] || m[2]);
const MONEYISH = /^fin|pay|inv|pos|exp|cash|refund|disc|chq|cheq|price|bill|bal|cost|wage|salary|debt|credit|fee|lab5|consign/i;
const never = [...names].filter(n => !acts.has(n)).sort(), extra = [...acts.keys()].filter(n => !names.has(n)).sort();
say(`coverage    ${[...acts.keys()].length} distinct actions sent; router names found in A: ${names.size}, never sent: ${never.length} (money-like names among them: ${never.filter(n => MONEYISH.test(n)).length}) — full lists in coverage.txt`);
fs.writeFileSync(path.join(OUT, 'coverage.txt'), [
  '# router names in bundle A (case labels + action === literals; heuristic: may include non-action case labels) never sent by the stream',
  '# * = money-like name (heuristic regex ' + MONEYISH.source + ')', ...never.map(n => (MONEYISH.test(n) ? '* ' : '  ') + n), '',
  '# actions sent by the stream (count)', ...[...acts].sort((p, q) => p[0] < q[0] ? -1 : 1).map(([k, v]) => '  ' + k + ' ' + v), '',
  '# sent but not found as a router name (handled by if-chains / wrappers)', ...extra.map(n => '  ' + n), ''].join('\n'));
const fail = respDiff || dbDiff || (STRICT && fidA);
say(fail ? 'RESULT  DIFFERENT' : 'RESULT  SAME — 0 response differences, 0 database differences, money sums identical');
console.log('elapsed ' + elapsed());
fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n') + '\n');
process.exit(fail ? 1 : 0);
