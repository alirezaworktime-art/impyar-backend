// Shared pieces of the golden safety net (snap.mjs = screens, flows.mjs = UI write paths). Not run on its own.
//   await deterministic()  fixed clock (FAKE_NOW, also for the test server), seeded Math.random, numbered crypto.randomUUID.
//                          Call it BEFORE importing ../dm5/lib.mjs (that import starts the test server).
//   BROWSER_CLOCK          init script: the same fixed clock inside the page
//   watch(pg, ev, where)   records page errors, console errors, dialogs, POST bodies and CAUGHT exceptions (DevTools
//                          Debugger.setPauseOnExceptions 'all') into ev({ k, where, ... }); returns the CDP session
//   dumpDb(h)              the whole database table by table: count, money sums, rows (ids/timestamps/tokens normalised, never numbers)
//   normTrace(trace)       the trace as written to trace.json
//   normText(s)            a screen's visible text as written to texts.json (whitespace collapsed, clock times masked)
//   READ / actKey / neverNoise / screenNoiseOk   the noise policy (bottom of this file; selftest.mjs checks it)
// Port: ex.mjs picks the test server port as 20000 + floor(Math.random() * 2000) from its first Math.random() call. That call
// still advances the seeded sequence (so names and national ids are the same as before), but returns the value that puts the
// server on the first FREE port of 9200..9249 (probed from a per-process offset), so two golden runs never share a server and
// stay out of other tools' ports. GOLDEN_PORT=<9200..9249> pins it. Use: const PORT = await deterministic();
import crypto from 'node:crypto'; import net from 'node:net';
export const FAKE_NOW = Date.UTC(2026, 10, 15, 6, 30); // fixed day: 2026-11-15 10:00 Tehran
export const PORTS = [9200, 9249];
const free = p => new Promise(r => { const s = net.createServer(); s.once('error', () => r(false)); s.listen(p, '127.0.0.1', () => s.close(() => r(true))) });
export async function deterministic() {
  process.env.FAKE_NOW = String(FAKE_NOW);
  { const RD = Date, t0 = RD.now(), now = () => FAKE_NOW + (RD.now() - t0); globalThis.Date = class extends RD { constructor(...a) { super(...(a.length ? a : [now()])) } static now() { return now() } }; }
  // same random sequence every run (patient names, national ids, uuids made by the test helpers)
  let s = 20261115; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 };
  const [lo, hi] = PORTS, span = hi - lo + 1; let want = Number(process.env.GOLDEN_PORT) || 0;
  if (want && (want < lo || want > hi)) throw new Error(`GOLDEN_PORT must be ${lo}..${hi}`);
  for (let i = 0, o = process.pid % span; i < span && !want; i++) if (await free(lo + (o + i) % span)) want = lo + (o + i) % span;
  if (!want) throw new Error(`no free port in ${lo}..${hi}`);
  // ex.mjs computes 20000 + Math.floor(r * 2000); r = (want - 20000 + 0.5) / 2000 gives exactly want (negative r below 20000)
  let portDone = false; Math.random = () => { const v = rnd(); if (!portDone && /\/tests\/ex\.mjs:/.test(new Error().stack)) { portDone = true; return (want - 20000 + 0.5) / 2000 } return v };
  let uc = 0; crypto.randomUUID = () => { uc++; const x = (uc.toString(16)).padStart(12, '0'); return `00000000-0000-4000-8000-${x}` };
  return want;
}
// the test server must be OURS (a busy port would silently send the run to another server)
export function assertOwnServer(h, port) {
  if (!/listening/.test(h.log()) || !h.url.includes(':' + port + '/')) { console.error('test server did not start on port ' + port + ' (busy?): ' + h.log().slice(0, 300)); process.exit(3); }
}
export const BROWSER_CLOCK = `(() => { const RD = Date, t0 = RD.now(), base = ${FAKE_NOW}, now = () => base + (RD.now() - t0);
  window.Date = class extends RD { constructor(...a) { super(...(a.length ? a : [now()])) } static now() { return now() } }; })();`;
export const normBody = b => { try { const j = JSON.parse(b); delete j.password; delete j.sendId; delete j.t; return j } catch (e) { return String(b || '').slice(0, 200) } };
export async function watch(pg, ev, where) {
  const cdp = await pg.context().newCDPSession(pg); await cdp.send('Debugger.enable'); await cdp.send('Debugger.setPauseOnExceptions', { state: 'all' });
  // a page left paused (a resume lost when two exceptions come back to back) would hang every later evaluate / screenshot for
  // good (seen once: snap killed after 1 h): a watchdog resumes any pause older than 1 s
  let pausedAt = 0; cdp.on('Debugger.resumed', () => { pausedAt = 0 });
  const dog = setInterval(() => { if (pausedAt && Date.now() - pausedAt > 1000) cdp.send('Debugger.resume').catch(() => { }) }, 1000); dog.unref();
  pg.on('close', () => clearInterval(dog));
  cdp.on('Debugger.paused', async e => { pausedAt = Date.now(); const d = e.data && (e.data.description || e.data.value) || e.reason; ev({ k: 'caught', where: where(), msg: String(d).split('\n')[0].slice(0, 200) }); try { await cdp.send('Debugger.resume') } catch (x) { } });
  pg.on('pageerror', e => ev({ k: 'pageerror', where: where(), msg: e.message.slice(0, 200) }));
  pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text())) ev({ k: 'console', where: where(), msg: m.text().slice(0, 200) }) });
  pg.on('dialog', d => { ev({ k: 'dialog', where: where(), msg: d.message().slice(0, 120) }); d.dismiss().catch(() => { }) });
  pg.on('request', r => { if (r.method() === 'POST') { const b = normBody(r.postData()); ev({ k: 'req', where: where(), action: b && b.action, body: b }) } });
  return cdp;
}
const MONEY = /^(amount|total|cost|price|paid|sum|net|disc|share|fee|tariff|left|remain|due_amount|cash|value|qty|count|n)$/i;
const ID = /^(id|plan|task|lid|aid|sid|tok|token|ph|pk|salt|by_id|sendId|t|at|created|updated|doneAt|ts|time_at|modified)$/i;
const normV = (k, v) => ID.test(k) && typeof v === 'string' ? '#' : (ID.test(k) && typeof v === 'number' && v > 1e12 ? '#t' : v);
export const normS = s => typeof s === 'string' ? s.replace(/\bp2\$\d+\$[0-9a-f]+\$[0-9a-f]+/g, '#pw').replace(/\b[0-9a-f]{64}\b/g, '#h').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '#u').replace(/#u-[0-9a-z]{6,9}\b/g, '#u-#t').replace(/\b20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z\b/g, '#ts').replace(/\b1[7-9]\d{11}\b/g, '#t') : s;
export function dumpDb(h) {
  const tables = h.sql("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").map(r => r.name);
  const db = {};
  for (const t of tables) { const rows = h.sql(`select * from "${t}"`); const cols = rows[0] ? Object.keys(rows[0]) : [];
    const sums = {}; for (const c of cols) if (MONEY.test(c)) sums[c] = rows.reduce((a, r) => a + (Number(r[c]) || 0), 0);
    const norm = rows.map(r => JSON.stringify(Object.fromEntries(cols.map(c => [c, normS(normV(c, r[c]))])))).sort();
    db[t] = { count: rows.length, sums, rows: norm };
  }
  return db;
}
export const normTrace = trace => trace.map(e => e.body ? { ...e, body: JSON.parse(normS(JSON.stringify(e.body))) } : e);
export const moneySums = db => Object.fromEntries(Object.entries(db).filter(([, v]) => Object.keys(v.sums).length).map(([k, v]) => [k, v.sums]));
// timer-driven background polls (the page's prio:'poll' calls) are not UI actions: every 'queue', and 'invGet' / 'labList' with a version
export const isPoll = b => !!b && ((b.action === 'queue' && 'ver' in b) || (['invGet', 'labList'].includes(b.action) && !!b.ver));
// counts the page's own UI requests in flight (polls left out, they never stop); settle(min) waits until none has been in flight
// for quietMs (default 700 ms; at most 12 s). snap.mjs and flows.mjs call it before every screenshot / after every action, so a list that lands
// late is not caught half drawn (the largest source of golden noise before).
export function tracker(pg) {
  let n = 0; const counted = r => { if (r.method() !== 'POST') return false; try { return !isPoll(JSON.parse(r.postData() || '{}')) } catch (e) { return true } };
  pg.on('request', r => { if (counted(r)) n++ }); const end = r => { if (counted(r)) n = Math.max(0, n - 1) };
  pg.on('requestfinished', end); pg.on('requestfailed', end);
  const W = ms => new Promise(r => setTimeout(r, ms));
  return { busy: () => n, settle: async (min = 400, quietMs = 700) => { await W(min); let quiet = 0; for (let i = 0; i < 120 && quiet * 100 < quietMs; i++) { await W(100); quiet = n ? 0 : quiet + 1 } } };
}
// ---- noise policy (cmp.mjs and x2.mjs): what may NEVER be accepted as tool noise, whatever noise.json says.
// Money and data are never noise: database money sums and row counts, a flow step's money fingerprint, a flow step's own request
// not being sent / not answered ok, a broken step, a run / file / table / step missing, the visible text of a screen, a screenshot
// that exists in only one run, the app's question sheets / dialogs and the tool's own notes (ask, dialog, flow, shotfail, eval),
// and any request that is not a KNOWN READ. Requests are an allowlist: only the actions (or action:op) in READ may be noise;
// every other action, an unknown one, or a body that is not a JSON object with an action, is a possible write and never noise
// (a write that comes and goes between two runs is a real problem to fix, not noise).
export const READ = new Set(['get', 'list', 'queue', 'events', 'posList', 'apptList', 'm1Rep', 'stats', 'accReport', 'cashDay', 'refundList',
  'finCatalog', 'finInvList', 'finChqoList', 'finLedger', 'finDash', 'invGet', 'labList', 'labDefs', 'prosList', 'surgEditList', 'rxGet',
  'intakeGet', 'm43Get', 'm14Cat', 'userList', 'auditList', 'fileGet', 'ping',
  'dm6:load', 'lb:list', 'fxNote:list', 'fxFile:get', 'labFile:plist', 'm54Pat:get']);
// action key of a request body: action, plus ':' + op when the body has an op (dm6:reqNew, lb:arrived, fxFile:set ...)
export const actKey = b => b && typeof b === 'object' && typeof b.action === 'string' ? b.action + (b.op !== undefined && b.op !== '' ? ':' + b.op : '') : '';
export const isRead = b => READ.has(actKey(b));
// a request key is '<where>[@role] <JSON body>[ => <server answer>]'; the body may itself contain ' => '
export function bodyOfKey(key) {
  const i = key.indexOf(' '); if (i < 0) return null; const rest = key.slice(i + 1);
  for (let end = rest.length; end > 0; end = rest.lastIndexOf(' => ', end - 1)) { try { return JSON.parse(rest.slice(0, end)) } catch (e) { } }
  return null;
}
export const NOISY_ERRORS = /^(pageerror|console|caught) /;     // the only error kinds that may be noise (or 'gone' = info)
export function neverNoise(tag, area, key) {
  if (area === 'run' || area === 'steps' || area === 'text') return true;
  if (area === 'db') return !/:row[-+]:/.test(key);          // only single rows (exact normalised content) may be noise, never money / counts / a table
  if (area === 'requests') return !isRead(bodyOfKey(key));
  if (area === 'errors') return !NOISY_ERRORS.test(key);
  if (area === 'screens') return /^only-/.test(key);          // a screen reached in one run only is never noise
  return false;
}
// a screenshot noise box may not cover more than MAX_BOX_SHARE of the screen (a whole-screen box would hide any change there),
// and a box over BIG_BOX_SHARE may only carry a small max delta (anti-aliasing / sub-pixel shifts, not new content)
export const MAX_BOX_SHARE = 0.12, BIG_BOX_SHARE = 0.02, BIG_BOX_MX = 64;
export const boxArea = b => b ? (b[2] - b[0] + 1) * (b[3] - b[1] + 1) : 0;
export const screenNoiseOk = (box, mx, w, h) => !!box && boxArea(box) <= MAX_BOX_SHARE * w * h && (boxArea(box) <= BIG_BOX_SHARE * w * h || mx <= BIG_BOX_MX);
// visible text of a screen (snap.mjs texts.json): whitespace collapsed per line; clock times (hh:mm[:ss], Latin or Persian digits)
// become #:# because the test clock runs on from 10:00 with real time, so a run that is a few seconds slower may show the next
// minute. Nothing else is masked: amounts, counts, names and dates are compared exactly and are never noise.
export const normText = s => String(s || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
  .replace(/(^|[^0-9۰-۹])[0-9۰-۹]{1,2}[:：][0-9۰-۹]{2}([:：][0-9۰-۹]{2})?(?![0-9۰-۹])/g, '$1#:#');
