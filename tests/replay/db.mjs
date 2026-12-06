// Database helpers for the replay tool (tests/replay/*): snapshot a node:sqlite database, diff two snapshots into row operations,
// apply those operations to another database, and dump a database table by table for comparison
// (row counts, money column sums, money sums inside JSON text columns, full rows).
// usage: import { snapshot, diffSnap, applyOps, dumpDb, moneyIn, MONEY } from './db.mjs'
// Plain node (node:sqlite), deterministic, no dependencies. Never changes a number.

// a value as JSON-safe data (blobs become { $b64 })
const enc = v => v instanceof Uint8Array ? { $b64: Buffer.from(v).toString('base64') } : typeof v === 'bigint' ? Number(v) : v;
const dec = v => v && typeof v === 'object' && '$b64' in v ? new Uint8Array(Buffer.from(v.$b64, 'base64')) : v;
const qi = s => '"' + String(s).replace(/"/g, '""') + '"';

export const tableNames = db => db.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").all().map(r => r.name);
export const schemaSql = db => db.prepare("select type, name, sql from sqlite_master where sql is not null and name not like 'sqlite_%' order by rowid").all();
// primary key columns (in pk order) or null → the table is keyed by rowid
export const pkCols = (db, t) => { const c = db.prepare(`pragma table_info(${qi(t)})`).all().filter(r => r.pk > 0).sort((a, b) => a.pk - b.pk).map(r => r.name); return c.length ? c : null };

// { tables: { name: { pk, rows: Map(key → JSON row) } }, schema: [sql] }
export function snapshot(db) {
  const out = { schema: schemaSql(db).map(r => r.sql), tables: {} };
  for (const t of tableNames(db)) {
    const pk = pkCols(db, t), rows = new Map();
    const L = pk ? db.prepare(`select * from ${qi(t)}`).all() : db.prepare(`select rowid as "__rowid", * from ${qi(t)}`).all();
    for (const r of L) { const o = {}; for (const k in r) o[k] = enc(r[k]); rows.set(JSON.stringify(pk ? pk.map(c => o[c]) : [o.__rowid]), JSON.stringify(o)) }
    out.tables[t] = { pk, rows };
  }
  return out;
}

// operations that turn snapshot a into snapshot b
export function diffSnap(a, b) {
  const ops = [], had = new Set(a.schema);
  for (const s of b.schema) if (!had.has(s)) ops.push({ op: 'sql', sql: s });
  for (const t in b.tables) {
    const A = a.tables[t] ? a.tables[t].rows : new Map(), B = b.tables[t].rows, pk = b.tables[t].pk;
    const key = k => { const v = JSON.parse(k); return pk ? Object.fromEntries(pk.map((c, i) => [c, v[i]])) : { __rowid: v[0] } };
    for (const [k, r] of A) if (!B.has(k)) ops.push({ op: 'del', t, key: key(k) });
    for (const [k, r] of B) { const o = A.get(k); if (o === undefined) ops.push({ op: 'ins', t, row: JSON.parse(r) }); else if (o !== r) ops.push({ op: 'upd', t, key: key(k), row: JSON.parse(r) }) }
  }
  for (const t in a.tables) if (!b.tables[t]) ops.push({ op: 'sql', sql: `DROP TABLE ${qi(t)}` });
  return ops;
}

// apply operations from diffSnap (recorded "external" writes: rows the tests wrote straight into the database)
// returns how many update/delete ops matched NO row (a recorded key that does not exist here, e.g. because ids shifted)
export function applyOps(db, ops) { let missed = 0;
  const cols = r => Object.keys(r).map(c => c === '__rowid' ? 'rowid' : c);
  const where = k => Object.keys(k).map(c => (c === '__rowid' ? 'rowid' : qi(c)) + ' IS ?').join(' AND ');
  for (const o of ops) {
    if (o.op === 'sql') db.exec(o.sql);
    else if (o.op === 'ins') { const c = cols(o.row); db.prepare(`INSERT INTO ${qi(o.t)} (${c.map(x => x === 'rowid' ? x : qi(x)).join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...Object.values(o.row).map(dec)) }
    else if (o.op === 'del') { if (!Number(db.prepare(`DELETE FROM ${qi(o.t)} WHERE ${where(o.key)}`).run(...Object.values(o.key).map(dec)).changes)) missed++ }
    else if (o.op === 'upd') { const r = { ...o.row }; delete r.__rowid; const c = Object.keys(r);
      if (!Number(db.prepare(`UPDATE ${qi(o.t)} SET ${c.map(x => qi(x) + '=?').join(',')} WHERE ${where(o.key)}`).run(...c.map(x => dec(r[x])), ...Object.values(o.key).map(dec)).changes)) missed++ }
    else throw new Error('unknown op ' + o.op);
  }
  return missed;
}

// ---- dump for comparison
// money columns (substring, case-insensitive) — the agreed list, plus the ledger's exact debit/credit columns (fin_line.dr / .cr)
export const MONEY = /amount|price|total|sum|pay|paid|cash|fee|share|disc|refund|balance|debt|credit|^dr$|^cr$/i;
const num = v => typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null;
// money keys inside JSON text cells: sum of every numeric leaf whose key matches MONEY, per "column.key" (key = last object key)
function jsonMoney(col, v, acc) {
  if (typeof v !== 'string' || !/^\s*[[{]/.test(v)) return; let j; try { j = JSON.parse(v) } catch (e) { return }
  const walk = (x, k) => { if (Array.isArray(x)) x.forEach(y => walk(y, k)); else if (x && typeof x === 'object') for (const kk in x) walk(x[kk], kk); else if (k && MONEY.test(k)) { const n = num(x); if (n !== null) acc[col + '.' + k] = (acc[col + '.' + k] || 0) + n } };
  walk(j, null);
}
// money inside one response body (JSON text): sum of every numeric leaf whose key matches MONEY; null if not JSON
export function moneyIn(text) { const acc = {}; if (typeof text !== 'string' || !/^\s*[[{]/.test(text)) return null; try { JSON.parse(text) } catch (e) { return null }
  jsonMoney('r', text, acc); return Object.values(acc).reduce((a, b) => a + b, 0) }
// whole database: { table: { count, sums: {col: sum}, jsonSums: {"col.key": sum}, rows: [raw JSON rows sorted] } }
export function dumpDb(db) {
  const out = {};
  for (const t of tableNames(db)) {
    const rows = db.prepare(`select * from ${qi(t)}`).all().map(r => { const o = {}; for (const k in r) o[k] = enc(r[k]); return o });
    const cols = rows[0] ? Object.keys(rows[0]) : db.prepare(`pragma table_info(${qi(t)})`).all().map(r => r.name);
    const sums = {}, jsonSums = {};
    for (const c of cols) { if (MONEY.test(c)) sums[c] = rows.reduce((a, r) => a + (num(r[c]) ?? 0), 0); for (const r of rows) jsonMoney(c, r[c], jsonSums) }
    out[t] = { count: rows.length, sums, jsonSums, rows: rows.map(r => JSON.stringify(r)).sort() };
  }
  return out;
}
