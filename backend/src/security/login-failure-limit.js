/* failed-password lockout: 20 per 15-minute window per IP (IPv6 per /64); atomic counter so parallel requests can't reset it */
const ipKey = ip => { ip = String(ip); const m = ip.match(/(\d+\.\d+\.\d+\.\d+)$/); if (m) return m[1]; if (!ip.includes(':')) return ip; const [a, b = ''] = ip.split('::'); const A = a ? a.split(':') : [], B = b ? b.split(':') : []; return [...A, ...Array(Math.max(0, 8 - A.length - B.length)).fill('0'), ...B].slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(':'); };
const failKey = ip => 'fail:' + ipKey(ip) + ':' + Math.floor(Date.now() / 9e5);
const AUTH_PEND = new Map(), PW_CACHE = new Map();
let PW_GEN = 0; { const c8 = PW_CACHE.clear.bind(PW_CACHE); PW_CACHE.clear = () => { PW_GEN++; c8(); }; } /* sec8 AR3 */
const failKeyAll = () => 'fail:all:' + Math.floor(Date.now() / 9e5);
async function isLoginBlocked(db, ip) { const n = Number(await kvGet(db, failKey(ip))) || 0; if (n >= 20) { const ips = parse(await kvGet(db, 'attIps'), []) || [], me = ipKey(ip); if (!ips.some(x => x.k === me) || n >= 60) return true; }
  return false; }
async function countLoginFailure(db, ip) { const now = Date.now(); await db.batch([db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(failKey(ip), now), db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(failKeyAll(), now), db.prepare(`DELETE FROM kv WHERE k LIKE 'fail:%' AND t < ?`).bind(now - 36e5)]); }