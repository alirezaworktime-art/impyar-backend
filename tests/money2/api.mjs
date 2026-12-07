// API-only harness for t-money2 (no browser): the bundle in tests/srv.mjs on a fresh DB in the OS temp folder.
// Same start-up as tests/ex.mjs, without Chrome. The role passwords: only the one-line PW export of tests/ex.mjs is imported
// (as tests/perm/snapshot.mjs does); roles that need a personal login (accountant, inventory …) get a user with a random
// test password made here. Passwords are never printed.
import { fileURLToPath } from 'node:url'; import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { DatabaseSync } from 'node:sqlite';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..', '..');
const exSrc = fs.readFileSync(path.join(root, 'tests/ex.mjs'), 'utf8'), pwLine = (exSrc.match(/^export const PW = \{[^\n]*\};?\s*$/m) || [])[0];
if (!pwLine) throw new Error('tests/ex.mjs has no one-line PW export');
const PW = { ...(await import('data:text/javascript,' + encodeURIComponent(pwLine))).PW };
export const W = ms => new Promise(r => setTimeout(r, ms));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const WORKER = path.resolve(process.env.WORKER || path.join(root, 'dist/worker.js'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm2-')), app = path.join(dir, 'app'); fs.mkdirSync(app);
fs.copyFileSync(WORKER, path.join(app, 'worker.js'));
const db = path.join(dir, 'd.db'); let port, p, log = '';
for (let t = 0; t < 5; t++) { // a random port in 22000-23999; if it is busy (the server exits before «listening») try another one
  port = 22000 + Math.floor(Math.random() * 2000); log = ''; let gone = false;
  p = spawn(process.execPath, ['--no-warnings', path.join(root, 'tests/srv.mjs')], { env: { ...process.env, APP_DIR: app, DB_FILE: db, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', d => log += d); p.stderr.on('data', d => log += d); p.on('exit', () => { gone = true });
  for (let i = 0; i < 150 && !gone && !/listening/.test(log); i++) await W(100);
  if (/listening/.test(log)) break; try { p.kill('SIGTERM') } catch (e) { }
}
if (!/listening/.test(log)) throw new Error('t-money2: the test server did not start (5 ports tried)');
const url = `http://127.0.0.1:${port}/`;
const call = async (role, action, body = {}) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, password: role ? PW[role] : undefined, ...body }) })).json();
await call(null, 'ping');
{ const s = new DatabaseSync(db); for (const [r, pw] of Object.entries(PW)) s.prepare('INSERT OR REPLACE INTO kv (k, v, t) VALUES (?, ?, 0)').run('pw:' + r, sha('ipk|' + pw)); s.close() }
for (const r of Object.keys(PW)) { const j = await call(r, 'ping'); if (j.ok !== false || j.error !== 'auth') continue;
  const pw = 'tm2' + crypto.randomBytes(8).toString('hex'); const u = await call('manager', 'userSave', { u: { name: 'آزمون ' + r, role: r, pw } }); if (u.ok !== false) PW[r] = pw; }
const sql = q => { const d = new DatabaseSync(db); try { return d.prepare(q).all() } finally { d.close() } };
const run = (q, ...a) => { const d = new DatabaseSync(db); try { return d.prepare(q).run(...a) } finally { d.close() } };
export const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 864e5));
export const h = { url, call, sql, run, log: () => log, roles: Object.keys(PW), stop: async () => { p.kill('SIGTERM') } };
process.on('exit', () => { try { p.kill('SIGTERM') } catch (e) { } try { fs.rmSync(dir, { recursive: true, force: true }) } catch (e) { } });
