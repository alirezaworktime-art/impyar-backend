const COLS = ['id', 'name', 'nid', 'status', 'jalali', 'total', 'emailStatus', 'emailError', 'emailTo', 'emailedAt',
  'fileId', 'fileName', 'edits', 'createdAt', 'updatedAt', 'data', 'queue', 'queuedAt', 'doneAt', 'consultAt', 'doneDay',
  'surg', 'surgN', 'surgAt', 'settle'];
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
const json = o => new Response(JSON.stringify(o), { headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, CORS) });
const nowIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const tcut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } };
const TEH_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
function tehranDay(d) { try { return TEH_FMT.format(d ? new Date(d) : new Date()); } catch (e) { return ''; } }
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }

let READY = false;
async function init(db) {
  if (READY) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, name TEXT, nid TEXT, status TEXT, jalali TEXT, total REAL, emailStatus TEXT, emailError TEXT, emailTo TEXT, emailedAt TEXT,
      fileId TEXT, fileName TEXT, edits INTEGER, createdAt TEXT, updatedAt TEXT, data TEXT, queue TEXT, queuedAt TEXT, doneAt TEXT, consultAt TEXT, doneDay TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS plans_queue ON plans(queue)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_items (id TEXT PRIMARY KEY, k TEXT UNIQUE, kind TEXT, b TEXT, sys TEXT, d TEXT, l TEXT, name TEXT, unit TEXT, min INTEGER, qty INTEGER, upd TEXT, act INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_moves (id TEXT PRIMARY KEY, item TEXT, delta INTEGER, qty INTEGER, type TEXT, at TEXT, by TEXT, note TEXT, ref TEXT, refName TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS inv_moves_at ON inv_moves(at)`)
  ]);
  // surgery-day columns (added after launch; ALTER fails harmlessly when the column already exists)
  for (const c of ['surg TEXT', 'surgN INTEGER', 'surgAt TEXT', 'settle TEXT', 'photo TEXT']) { try { await db.prepare('ALTER TABLE plans ADD COLUMN ' + c).run(); } catch (e) { } }
  await db.prepare(`CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, plan TEXT, name TEXT, phone TEXT, kind TEXT, due TEXT, done INTEGER, doneAt TEXT, note TEXT, by TEXT, created TEXT, info TEXT)`).run();
  await initTreatmentFlowTables(db);
  await initStockTables(db);
  await initConsignmentAssetTables(db);
  await initLabWorkflowTables(db);
  await initProsthesisReferrals(db);
  READY = true;
}
const kvGet = async (db, k) => { const r = await db.prepare('SELECT v FROM kv WHERE k=?').bind(k).first(); return r ? r.v : null; };
const kvSet = (db, k, v) => db.prepare('INSERT INTO kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, t=excluded.t').bind(k, v, Date.now());
const bump = db => kvSet(db, 'qver', String(Date.now()));
const getRow = (db, id) => db.prepare('SELECT * FROM plans WHERE id=?').bind(String(id || '')).first();
function putRow(db, o) {
  const v = COLS.map(c => o[c] === undefined || o[c] === null ? '' : (c === 'total' || c === 'edits' || c === 'surgN' ? Number(o[c]) || 0 : String(o[c])));
  return db.prepare(`INSERT INTO plans (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${COLS.filter(c => c !== 'id').map(c => c + '=excluded.' + c).join(',')}`).bind(...v);
}
