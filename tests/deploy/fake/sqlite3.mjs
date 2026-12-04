// Fake `sqlite3` CLI for tests/deploy (node:sqlite): sqlite3 [-readonly] [-cmd ".timeout N"] DB ["SQL; SQL" | ".backup 'file'"]
// Prints like the real CLI in list mode: one row per line, columns joined by '|'. Exit 1 + message on stderr on any error.
// FAKE_SQLITE_FAIL=<substring>: fail every call whose SQL contains it (to test error paths).
import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs';
const a = process.argv.slice(2); let ro = false, i = 0;
while (i < a.length && a[i].startsWith('-')) { if (a[i] === '-readonly') ro = true; else if (a[i] === '-cmd') i++; i++; }
const file = a[i], sql = a[i + 1] ?? fs.readFileSync(0, 'utf8');
const die = m => { process.stderr.write('Error: ' + m + '\n'); process.exit(1); };
if (process.env.FAKE_SQLITE_FAIL && sql.includes(process.env.FAKE_SQLITE_FAIL)) die('fake failure');
if (ro && !fs.existsSync(file)) die('unable to open database "' + file + '"');
let db; try { db = new DatabaseSync(file, { readOnly: ro }); } catch (e) { die(e.message); }
try {
  const t = sql.trim();
  const m = t.match(/^\.backup\s+'?([^']+)'?$/);
  if (m) { await backup(db, m[1]); process.exit(0); }
  const parts = []; let cur = '', q = null;            // split on ; outside quotes
  for (const ch of t) { if (q) { if (ch === q) q = null; } else if (ch === "'" || ch === '"') q = ch; else if (ch === ';') { parts.push(cur); cur = ''; continue; } cur += ch; }
  if (cur.trim()) parts.push(cur);
  const st = parts.map(s => s.trim()).filter(Boolean);
  for (let k = 0; k < st.length; k++) {
    const s = st[k];
    if (/^(select|pragma|with)\b/i.test(s)) {
      const rows = db.prepare(s).all();
      for (const r of rows) console.log(Object.values(r).map(v => v === null ? '' : String(v)).join('|'));
    } else db.exec(s);
  }
} catch (e) { die(e.message); }
