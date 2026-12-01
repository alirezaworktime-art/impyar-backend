// t-sec1: request fields starting with "_" are server-internal and must be dropped at the entry (security audit 2026-11-30, C1/C4/C20).
import fs from 'node:fs';
const { h } = await import('../ex.mjs');
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++ };
try {
  h.sql("INSERT OR REPLACE INTO kv (k, v, t) VALUES ('sec1:probe', '1', 0)");
  const r = await h.call('staff', 'ping', { _fx4ok: 'sec1:probe' });
  ok(r && r.ok !== false, 'a normal request with an extra _field still works');
  ok(h.sql("SELECT k FROM kv WHERE k='sec1:probe'").length === 1, 'forged _fx4ok does not delete a kv row');
  const pwBefore = h.sql("SELECT count(*) n FROM kv WHERE k LIKE 'pw:%'")[0].n;
  for (const k of ['pw:manager', 'pw:staff']) await h.call('staff', 'ping', { _fx4ok: k });
  ok(h.sql("SELECT count(*) n FROM kv WHERE k LIKE 'pw:%'")[0].n === pwBefore, 'role passwords survive forged _fx4ok');
  const m = await h.call('staff', 'ping', { _role: 'manager', _user: { id: 'x', roles: ['manager'] } });
  ok(m && m.ok !== false, 'forged _role/_user are ignored, request still answered');
  const src = fs.readFileSync(process.env.WORKER, 'utf8');
  ok(/sec1: fields starting with _ are server-internal/.test(src), 'bundle contains the entry filter');
} catch (e) { ok(false, 'exception: ' + (e && e.stack || e)) }
await h.stop();
console.log(bad ? bad + ' FAILED' : 'ALL OK'); process.exit(bad ? 1 : 0);
