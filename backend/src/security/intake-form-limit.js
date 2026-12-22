/* ---- fix5: separate counter for the public intake form ---- */
const ikKey = ip => 'failik:' + ipKey(ip) + ':' + Math.floor(Date.now() / 9e5);
async function isIntakeFormBlocked(db, ip) { return (Number(await kvGet(db, ikKey(ip))) || 0) >= 20; }
async function countIntakeFormFailure(db, ip) { await db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(ikKey(ip), Date.now()).run(); }
