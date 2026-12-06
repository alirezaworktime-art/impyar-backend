// Request recorder for the backend replay proof. Loaded by tests/srv.mjs ONLY when the env RECORD=<file.jsonl> is set
// (RECORD unset → this file is never imported and the server behaves exactly as before).
// usage: RECORD=/abs/path/stream.jsonl node tools/test-all.mjs <bundle>      (every server the tests start appends to the file)
//        or simply: node tests/replay/stream.mjs                             (builds tests/replay/streams/full.jsonl)
// What it appends, one JSON object per line, in the order the server handled them (requests are handled one at a time while recording):
//   {k:'start', sid, t, ops}                 a new server (= fresh database); ops = its initial content (empty for the tests)
//   {k:'ext',   sid, n, ops}                 rows the tests wrote straight into the database (h.sql) since the previous request
//   {k:'req',   sid, n, t, method, url, headers, body, bodyEnc, res: {status, headers, body, enc, len}}
//                                            every request (POST bodies and responses in full; big GET responses as sha256 only)
//   {k:'warn',  sid, n, msg}                 the tests wrote into the database WHILE a request ran (that write cannot be replayed exactly)
// Recording also makes the server deterministic per request (tests/replay/det.mjs: clock frozen at the request's start, Math.random /
// crypto seeded by the request number), so ids the server makes are the same in the recording and in every replay.
// The stream holds test passwords and fake data only; keep it out of git (tests/replay/streams/ — see README.md).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { installDet } from './det.mjs'; import { snapshot, diffSnap } from './db.mjs';

const BIG = 65536; // GET/HEAD responses above this size are recorded as sha256 + length
const utf8 = b => { const s = b.toString('utf8'); return Buffer.from(s, 'utf8').equals(b) ? s : null };
const packBody = (b, hashOnly) => { if (hashOnly) return { body: crypto.createHash('sha256').update(b).digest('hex'), enc: 'sha256', len: b.length };
  const s = utf8(b); return s !== null ? { body: s, enc: 'utf8', len: b.length } : { body: b.toString('base64'), enc: 'b64', len: b.length } };

export async function recorder(file, sdb) {
  file = path.resolve(file); fs.mkdirSync(path.dirname(file), { recursive: true });
  const put = o => fs.appendFileSync(file, JSON.stringify(o) + '\n');
  const det = installDet();
  const dataVersion = () => sdb.prepare('PRAGMA data_version').get().data_version; // changes only when ANOTHER connection commits
  const totalChanges = () => sdb.prepare('select total_changes() as n').get().n;   // rows this connection (the server) changed
  const sid = process.pid + '-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex');
  let snap = snapshot(sdb), dv = dataVersion(), n = 0, chain = Promise.resolve();
  put({ k: 'start', sid, v: 1, t: det.now(), ops: diffSnap({ schema: [], tables: {} }, snap) });
  return {
    // run(): the worker's fetch for this request; returns its Response (unchanged)
    wrap(method, url, headers, body, run) {
      const p = chain.then(async () => {
        const seq = ++n, dv0 = dataVersion();
        if (dv0 !== dv) { const s2 = snapshot(sdb), ops = diffSnap(snap, s2); if (ops.length) put({ k: 'ext', sid, n: seq, ops }); snap = s2 }
        const tc0 = totalChanges(), t = det.now(), b = Buffer.from(body || []), ev = { k: 'req', sid, n: seq, t, method, url, headers };
        const pb = packBody(b, false); ev.body = pb.body; ev.bodyEnc = pb.enc;
        det.begin(seq, t); let res, err;
        try { res = await run(); const rb = Buffer.from(await res.clone().arrayBuffer()), h = {}; res.headers.forEach((v, k) => h[k] = v);
          ev.res = { status: res.status, headers: h, ...packBody(rb, (method === 'GET' || method === 'HEAD') && rb.length > BIG) } }
        catch (e) { err = e; ev.res = { error: String(e && e.message || e) } }
        finally { det.end() }
        put(ev);
        const dv1 = dataVersion(); if (dv1 !== dv0) put({ k: 'warn', sid, n: seq, msg: 'external database write while this request ran' });
        if (dv1 !== dv0 || totalChanges() !== tc0) snap = snapshot(sdb); dv = dv1;
        if (err) throw err; return res;
      });
      chain = p.catch(() => { }); return p;
    }
  };
}
