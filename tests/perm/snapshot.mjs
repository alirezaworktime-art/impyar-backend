// perm snapshot: the RUNTIME permission table — which role gets past the role gate of handle() for which action.
//
// usage: node tests/perm/snapshot.mjs [--bundle <worker.js>] [--db <seeded.db>] [--port N]   (--port: first of
//            roles+1 consecutive free ports, any 1024-65519; default 9250 → 9250-9258 for 8 roles)
//            runs and prints a summary (no file written)
//        node tests/perm/snapshot.mjs --write      … and writes tests/perm/baseline.json
//        node tests/perm/snapshot.mjs --compare    … and compares with tests/perm/baseline.json: prints every difference
//                                                  (+ action = newly allowed, - action = newly denied); exit 1 on any
//        --out <file>   write/compare this file instead of the baseline · --why <role>  print that role's denials with the gate text
// default bundle: dist/worker.js (npm run build). Needs Node 22+ (node:sqlite); no browser, no network.
//
// How: the bundle runs in tests/srv.mjs (node:sqlite D1 shim) on a THROWAWAY database in the OS temp folder (a fresh one,
// or a copy of --db), one server per role (ports --port+1.., killed at the end). The role passwords are the test passwords
// of tests/ex.mjs (the PW export is imported on its own, without starting ex.mjs's server/Chrome; never printed); they
// are stored in kv exactly as ex.mjs does. For every action of contract/api.json a minimal request {action, password}
// is sent. A reply {ok:false} whose error is one of the role-gate texts of handle() (authorizeAndRouteAction in core/action-router.js, after login and
// before routeEarlyActions) = DENIED; anything else (ok, validation error, server error, 'auth' of backup/import keys) = ALLOWED.
// Handler-internal role checks after the gate (finHandle, m43, surgEdit…) count as ALLOWED here, except finHandle's
// manager-write refusal, which uses the very same text as the manager gate. Money is never touched outside the temp copy.
// The gate texts are checked against the bundle first: if one is missing the gate changed → exit 2 (update DENY below).
// 'عملیات ناشناخته' (unknown action) is recorded per role as "unknown": the contract lists an action the server lacks.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..', '..');
const argv = process.argv.slice(2), arg = k => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
const BUNDLE = path.resolve(arg('--bundle') || path.join(root, 'dist/worker.js')), SEED = arg('--db') ? path.resolve(arg('--db')) : null;
const PORT0 = Number(arg('--port') || 9250), OUT = path.resolve(arg('--out') || path.join(here, 'baseline.json'));
const WHY = arg('--why'); // --why <role>: print each denied action of that role with its gate text
const WRITE = argv.includes('--write'), COMPARE = argv.includes('--compare');
const die = (m, c = 2) => { console.error('perm: ' + m); process.exit(c); };
if (!fs.existsSync(BUNDLE)) die('bundle not found: ' + BUNDLE + ' (run npm run build, or pass --bundle)');
if (!Number.isInteger(PORT0) || PORT0 < 1024 || PORT0 > 65535 - 16) die('--port must be an integer in 1024-65519');
// ports PORT0 (template) and PORT0+1.. (one per role) must be free: checked up front so a busy port fails fast and clearly
const net = await import('node:net');
const free = p => new Promise(r => { const s = net.createServer(); s.once('error', () => r(false)); s.listen(p, '127.0.0.1', () => s.close(() => r(true))); });

// the role-gate texts of handle() (login → role allowlists, ONLY map, apptSave, invGet, invMove/invItem, oclin/lf blocks)
const DENY = [
  'این کار با ورود پزشک طرح درمان ممکن نیست.', 'این کار با ورود منشی ممکن نیست.', 'این کار با ورود پزشک ممکن نیست.',
  'این کار با ورود انباردار ممکن نیست.', 'این کار با ورود لابراتوار ممکن نیست.', 'این کار با ورود حسابدار ممکن نیست.',
  'ورود مدیر فقط برای دیدن گزارش‌هاست.', 'این کار با ورود سایر کلینیک‌ها ممکن نیست.', 'این کارتابل در این نسخه نیست.',
  'این بخش در این نسخه نیست.', 'فقط مدیر رمز را عوض می‌کند.', 'این بخش فقط برای ورود تعامل لابراتوار و پزشک است.',
  'نوبت را منشی ثبت می‌کند.', 'این کار با این ورود ممکن نیست.', 'دسترسی به انبار ندارید.', 'ثبت ورود و خروج انبار فقط با ورود انباردار ممکن است.'];
const UNKNOWN = 'عملیات ناشناخته';
const bundleTxt = fs.readFileSync(BUNDLE, 'utf8');
const missing = DENY.filter(t => !bundleTxt.includes("error: '" + t + "'"));
if (missing.length) die('role-gate text(s) not in the bundle any more (the gate changed; review and update DENY): ' + missing.join(' | '));

// the actions: contract/api.json (tools/contract-gen.mjs)
const api = JSON.parse(fs.readFileSync(path.join(root, 'contract/api.json'), 'utf8')), ACTIONS = Object.keys(api.actions).sort(), NOAUTH = new Set(api.noAuth || []);
// the test passwords: only the PW export line of tests/ex.mjs is imported (ex.mjs itself would start a server and Chrome)
const exSrc = fs.readFileSync(path.join(root, 'tests/ex.mjs'), 'utf8'), pwLine = (exSrc.match(/^export const PW = \{[^\n]*\};?\s*$/m) || [])[0];
if (!pwLine) die('tests/ex.mjs has no one-line "export const PW = {...}"');
const { PW } = await import('data:text/javascript,' + encodeURIComponent(pwLine));
const ROLES = Object.keys(PW).sort();
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
{ const busy = []; for (let p = PORT0; p <= PORT0 + ROLES.length; p++) if (!(await free(p))) busy.push(p);
  if (busy.length) die('port(s) in use: ' + busy.join(', ') + ' (this run needs ' + PORT0 + '-' + (PORT0 + ROLES.length) + '; pass --port <first free port>)'); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perm-')), app = path.join(tmp, 'app'); fs.mkdirSync(app);
fs.copyFileSync(BUNDLE, path.join(app, 'worker.js'));
const procs = new Set();
const cleanup = () => { for (const p of procs) { try { p.kill(); } catch (e) { } } try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { } };
process.on('exit', cleanup); process.on('SIGINT', () => { cleanup(); process.exit(130); });
const W = ms => new Promise(r => setTimeout(r, ms));
async function server(db, port) {
  const p = spawn(process.execPath, ['--no-warnings', path.join(root, 'tests/srv.mjs')], { env: { ...process.env, APP_DIR: app, DB_FILE: db, PORT: String(port), FAKE_NOW: String(Date.UTC(2026, 10, 20, 6, 30)) }, stdio: ['ignore', 'pipe', 'pipe'] });
  procs.add(p); let log = ''; p.stdout.on('data', d => log += d); p.stderr.on('data', d => log += d);
  for (let i = 0; i < 300 && !/listening/.test(log); i++) { if (p.exitCode !== null) break; await W(50); }
  if (!/listening/.test(log)) { p.kill(); die('server did not start on port ' + port + ' (port busy?)'); }
  const stop = () => new Promise(r => { if (p.exitCode !== null) { procs.delete(p); return r(); } p.once('exit', () => { procs.delete(p); r(); }); p.kill(); });
  return { url: `http://127.0.0.1:${port}/`, stop }; }
async function post(url, body) { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
  try { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal }); const tx = await r.text();
    try { return JSON.parse(tx); } catch (e) { return { ok: false, error: 'non-json ' + r.status }; } }
  catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'timeout' : 'fetch ' + e.message }; } finally { clearTimeout(t); } }

// template database: tables created by the server itself (a call without password runs init), then the role passwords
const tpl = path.join(tmp, 'tpl.db');
if (SEED) fs.copyFileSync(SEED, tpl);
{ const s = await server(tpl, PORT0); await post(s.url, { action: 'ping' }); await s.stop(); }
{ const d = new DatabaseSync(tpl); for (const [r, pw] of Object.entries(PW)) d.prepare('INSERT OR REPLACE INTO kv (k, v, t) VALUES (?, ?, 0)').run('pw:' + r, sha('ipk|' + pw)); d.close(); }
// a role without a shared password in this version (accountant) gets a personal account made by the manager, as
// tests/dm5/seed.mjs does; a role that still cannot log in (oclin: removed in this version) is recorded as such
const LOGIN = {};
{ const s = await server(tpl, PORT0);
  for (const r of ROLES) { let j = await post(s.url, { action: 'ping', password: PW[r] });
    if (j.ok === false && j.error === 'auth') { await post(s.url, { action: 'userSave', password: PW.manager, u: { name: 'perm-' + r, role: r, pw: PW[r] } }); j = await post(s.url, { action: 'ping', password: PW[r] }); LOGIN[r] = j.ok === false && j.error === 'auth' ? 'none' : 'personal'; }
    else LOGIN[r] = 'shared'; }
  await s.stop(); }
{ const d = new DatabaseSync(tpl); d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close(); }

const allowed = {}, unknown = {}, odd = [];
const t0 = Date.now();
for (const [ri, role] of ROLES.entries()) { if (LOGIN[role] === 'none') { allowed[role] = []; unknown[role] = []; continue; }
  const db = path.join(tmp, role + '.db'); fs.copyFileSync(tpl, db); // a fresh copy per role: what one role's calls change never reaches the next
  const s = await server(db, PORT0 + 1 + ri); allowed[role] = []; unknown[role] = [];
  const who = await post(s.url, { action: 'ping', password: PW[role] });
  if (who.error === 'auth') { await s.stop(); die('login failed for role ' + role); }
  for (const a of ACTIONS) { const r = await post(s.url, { action: a, password: PW[role] });
    if (r && r.ok === false && DENY.includes(r.error)) { if (WHY === role) console.log('  denied ' + a + ': ' + r.error); continue; }
    if (r && r.ok === false && r.error === 'auth' && !NOAUTH.has(a)) { await s.stop(); die(`'auth' for ${role}/${a}: the login stopped working mid-run (an action changed the passwords?)`); }
    // the same text is also the default of op routers (inv3 without op): only an action without ops counts as unknown
    if (r && r.ok === false && r.error === UNKNOWN && !Object.keys(api.actions[a].ops || {}).length) unknown[role].push(a);
    if (r && r.ok === false && /^(timeout|fetch |non-json)/.test(r.error || '')) odd.push(role + '/' + a + ': ' + r.error);
    allowed[role].push(a); }
  await s.stop(); }
const snap = { about: 'Runtime permission table from tests/perm/snapshot.mjs: role → actions that pass the role gate of handle(). Do not edit; run --write after an intended change.',
  deniedWhen: 'reply {ok:false} with one of the role-gate texts of handle()', login: Object.fromEntries(ROLES.map(r => [r, LOGIN[r]])), actions: ACTIONS,
  allowed: Object.fromEntries(ROLES.map(r => [r, allowed[r]])), unknown: Object.fromEntries(ROLES.filter(r => unknown[r].length).map(r => [r, unknown[r]])) };
const J = o => JSON.stringify(o, null, 1) + '\n';
console.log(`perm: ${ACTIONS.length} actions × ${ROLES.length} roles in ${((Date.now() - t0) / 1000).toFixed(0)}s — allowed: ` + ROLES.map(r => r + ' ' + (LOGIN[r] === 'none' ? '(cannot log in)' : allowed[r].length + (LOGIN[r] === 'personal' ? ' (personal account)' : ''))).join(', '));
if (Object.keys(snap.unknown).length) console.log('perm: WARNING unknown actions (contract lists them, the server does not know them): ' + J(snap.unknown).replace(/\s+/g, ' '));
if (odd.length) console.log('perm: note — no normal reply (counted ALLOWED): ' + odd.join('; '));
if (WRITE) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, J(snap)); console.log('perm: wrote ' + path.relative(root, OUT)); }
if (COMPARE) { if (!fs.existsSync(OUT)) die('no baseline at ' + OUT + ' (run with --write first)');
  const B = JSON.parse(fs.readFileSync(OUT, 'utf8')), d = [];
  const bA = new Set(B.actions || []), nA = new Set(ACTIONS);
  for (const a of ACTIONS) if (!bA.has(a)) d.push(`new action ${a} (allowed for: ${ROLES.filter(r => allowed[r].includes(a)).join(', ') || 'nobody'})`);
  for (const a of bA) if (!nA.has(a)) d.push(`action gone ${a}`);
  for (const r of uniqRoles(B)) { const was = new Set((B.allowed || {})[r] || []), now = new Set(allowed[r] || []);
    if (!(r in (B.allowed || {}))) d.push(`new role ${r}`); if (!(r in allowed)) d.push(`role gone ${r}`);
    for (const a of now) if (!was.has(a) && bA.has(a)) d.push(`${r}: + ${a}`);
    for (const a of was) if (!now.has(a) && nA.has(a)) d.push(`${r}: - ${a}`); }
  for (const r of ROLES) if ((B.login || {})[r] !== LOGIN[r]) d.push(`${r}: login ${(B.login || {})[r]} → ${LOGIN[r]}`);
  if (J(B.unknown || {}) !== J(snap.unknown)) d.push('unknown-action list changed: ' + J(snap.unknown).replace(/\s+/g, ' '));
  console.log(d.length ? 'PERMISSIONS DIFFERENT (' + d.length + '):\n  ' + d.join('\n  ') : 'same  permissions (' + ROLES.length + ' roles, ' + ACTIONS.length + ' actions)');
  cleanup(); process.exit(d.length ? 1 : 0); }
function uniqRoles(B) { return [...new Set([...Object.keys(B.allowed || {}), ...ROLES])].sort(); }
cleanup();
