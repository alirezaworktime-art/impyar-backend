// test-only server: runs the worker bundle on node:sqlite (D1 shim). Fresh DB per run.
import http from 'node:http'; import { DatabaseSync } from 'node:sqlite'; import { pathToFileURL } from 'node:url';
const { APP_DIR, DB_FILE, PORT, HOST = '127.0.0.1', FAKE_NOW } = process.env;
// golden safety net: FAKE_NOW=<epoch ms> starts the server clock there (it still advances), so dates in the data are the same every run
if (FAKE_NOW) { const RD = Date, t0 = RD.now(), base = Number(FAKE_NOW), now = () => base + (RD.now() - t0);
  globalThis.Date = class extends RD { constructor(...a) { super(...(a.length ? a : [now()])) } static now() { return now() } }; }
const sdb = new DatabaseSync(DB_FILE); sdb.exec('PRAGMA journal_mode=WAL');
// replay proof: RECORD=<file.jsonl> appends every request + response (and the tests' direct DB writes) — tests/replay/record.mjs. Unset → not loaded.
const rec = process.env.RECORD ? await (await import('./replay/record.mjs')).recorder(process.env.RECORD, sdb) : null;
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
const worker = (await import(pathToFileURL(APP_DIR + '/worker.js').href)).default;
// an idle connection stays open longer than any pause of a suite: with the 5 s default the next request sometimes met a closing connection (ECONNRESET)
http.createServer({ keepAliveTimeout: 120000 }, async (q, s) => { try { const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks);
  const req = new Request('http://' + (q.headers.host || 'x') + q.url, { method: q.method, headers: q.headers, body: ['GET', 'HEAD'].includes(q.method) ? undefined : body });
  const go = () => worker.fetch(req, { DB }); const r = rec ? await rec.wrap(q.method, req.url, q.headers, body, go) : await go(); const h = {}; r.headers.forEach((v, k) => { if (k !== 'strict-transport-security') h[k] = v }); s.writeHead(r.status, h); s.end(Buffer.from(await r.arrayBuffer()))
} catch (e) { console.error('srv', e); s.writeHead(500); s.end('err') } }).listen(Number(PORT), HOST, () => console.log('listening ' + PORT));
