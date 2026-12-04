// Fake clinic service for tests/deploy: node app.mjs <instance>. Reads $IMPYAR_ROOT/etc/clinics/<k>.env (PORT, DB_FILE, APP_DIR),
// answers GET /health with {"ok":true}. What the "new code" does is read from markers in the installed worker.js:
//   FAKE_CRASH        exits at once (the service fails)            FAKE_HEALTH500   /health answers 500
//   FAKE_LOGERR       writes an error line to the journal          FAKE_RMDB        moves the database file away
//            FAKE_SQL=<sql>   runs <sql> on the database at start (a "migration")
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const ROOT = process.env.IMPYAR_ROOT, k = process.argv[2];
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, 'etc/clinics', k + '.env'), 'utf8').split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const map = p => path.join(ROOT, p);                     // env paths are server paths (/opt/clinics/...)
const log = m => { const d = new Date(), z = n => String(n).padStart(2, '0');
  fs.appendFileSync(path.join(ROOT, 'fake', 'journal-' + k + '.log'), `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())} ${m}\n`); };
const w = fs.readFileSync(map(env.APP_DIR + '/worker.js'), 'utf8');
const sq = w.match(/FAKE_SQL=(.*)/);
if (sq) { const db = new DatabaseSync(map(env.DB_FILE)); db.exec(sq[1]); db.close(); }
if (w.includes('FAKE_RMDB')) fs.renameSync(map(env.DB_FILE), map(env.DB_FILE) + '.moved');   // the new code "loses" the database file
if (w.includes('FAKE_CRASH')) { log('Error: fake crash at start'); process.exit(1); }
if (w.includes('FAKE_LOGERR')) log('Error: fake error after start');
log('listening');
http.createServer((req, res) => {
  if (req.url === '/health') { const bad = w.includes('FAKE_HEALTH500'); res.writeHead(bad ? 500 : 200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: !bad })); return; }
  res.writeHead(200); res.end('ok');
}).listen(Number(env.PORT), '127.0.0.1');
