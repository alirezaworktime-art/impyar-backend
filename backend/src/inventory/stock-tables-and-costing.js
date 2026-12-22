/* ---- inv2: inventory v2 — receipt details (supplier, invoice, unit price, business day), moving-average valuation, returns, waste,
   stock-count sessions, purchase orders, purchase budget and the inventory reports (invReport) ---- */
const INV2_TYPES = ['in', 'out', 'adj', 'use', 'ret', 'waste'];
const INV2_PRICE = { inventory: 1, manager: 1, accountant: 1 };
const INV2_REV = { manager: 1, accountant: 1 };
const INV2_GRP = ['fix', 'hc', 'mem', 'graft', 'sut', 'oth'];
const I2_TOOTH = /^(UR|UL|LR|LL)[1-8]$/;
async function initStockTables(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_sup (id TEXT PRIMARY KEY, name TEXT, phone TEXT, note TEXT, act INTEGER DEFAULT 1, at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_cnt (id TEXT PRIMARY KEY, at TEXT, day TEXT, by TEXT, note TEXT, lines TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_budget (month TEXT, grp TEXT, amount INTEGER, PRIMARY KEY (month, grp))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_po (id TEXT PRIMARY KEY, no INTEGER, sup TEXT, day TEXT, due TEXT, st TEXT, note TEXT, by TEXT, at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_po_line (id TEXT PRIMARY KEY, po TEXT, item TEXT, qty INTEGER, price INTEGER)`)]);
  for (const c of ['sup TEXT', 'inv TEXT', 'price INTEGER', 'cost REAL', 'val INTEGER', 'day TEXT', 'cid TEXT', 'po TEXT']) { try { await db.prepare('ALTER TABLE inv_moves ADD COLUMN ' + c).run(); } catch (e) { } }
  for (const c of ['avg REAL', 'val INTEGER']) { try { await db.prepare('ALTER TABLE inv_items ADD COLUMN ' + c).run(); } catch (e) { } }
  try { await db.batch([db.prepare('CREATE INDEX IF NOT EXISTS inv_moves_day ON inv_moves(day)'), db.prepare('CREATE INDEX IF NOT EXISTS inv_moves_item ON inv_moves(item, day)'), db.prepare('CREATE INDEX IF NOT EXISTS inv_po_line_po ON inv_po_line(po)')]); } catch (e) { }
  if (!(await kvGet(db, 'inv2day'))) { await fillStockMoveDays(db); await kvSet(db, 'inv2day', nowIso()).run(); }
}
// business day (Tehran) for rows written before inv2 or restored from an older backup
async function fillStockMoveDays(db) {
  for (let k = 0; k < 400; k++) {
    const r = (await db.prepare(`SELECT id, at FROM inv_moves WHERE day IS NULL OR day='' LIMIT 500`).all()).results;
    if (!r.length) return;
    await db.batch(r.map(m => db.prepare('UPDATE inv_moves SET day=? WHERE id=?').bind(tehranDay(m.at) || tehranDay(), m.id)));
  }
}
const parseOptionalStockNumber = (v, max = 1e12) => { if (v === null || v === undefined || v === '') return null; const n = Math.round(Number(toEnD(v).replace(/[,٬،\s]/g, ''))); return Number.isFinite(n) && n >= 0 && n <= max ? n : NaN; };
function stockItemGroup(i) {
  if (!i) return 'oth'; if (i.kind === 'fix') return 'fix'; if (i.kind === 'heal' || i.kind === 'cover') return 'hc';
  const n = nrm(i.name);
  if (/ممبران|membrane|تگ|tag|pin/.test(n)) return 'mem'; if (/استخوان|graft|bone|بون|cgf|prf/.test(n)) return 'graft'; if (/بخیه|suture|نخ/.test(n)) return 'sut'; return 'oth';
}
async function loadStockItemCosts(db) { const M = {}; try { (await db.prepare('SELECT k, cost FROM fin_cost').all()).results.forEach(r => { M[r.k] = Number(r.cost) || 0; }); } catch (e) { } return M; }
const getFallbackUnitCost = (FC, i) => (i ? (FC[i.kind + ':' + i.b] || FC[i.kind] || 0) : 0);
// issue / adjustment: unit cost = moving average at that moment; the move that empties the item takes the whole remaining value
function invMoveOps(db, item, delta, type, by, note, ref, refName, x) {
  x = x || {}; const at = nowIso(), id = uuid(), day = x.day || tehranDay();
  return [db.prepare(`INSERT INTO inv_moves (id,item,delta,qty,type,at,by,note,ref,refName,sup,inv,price,cost,val,day,cid,po,cu) SELECT ?, id, ?, COALESCE(qty,0)+?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, avg, CASE WHEN avg IS NULL THEN NULL WHEN COALESCE(qty,0)-COALESCE(cq,0)+?+(CASE WHEN ?<0 THEN MIN(-?, COALESCE(cq,0)) ELSE 0 END)<=0 THEN -COALESCE(val,0) ELSE CAST(ROUND((?+(CASE WHEN ?<0 THEN MIN(-?, COALESCE(cq,0)) ELSE 0 END))*avg) AS INTEGER) END, ?, ?, NULL, CASE WHEN ?<0 THEN MIN(-?, COALESCE(cq,0)) ELSE 0 END FROM inv_items WHERE id=?`) /* sec8 X2 */
    .bind(id, delta, delta, type, at, tcut(by, 60), tcut(note, 300), tcut(ref, 60), tcut(refName, 200), x.sup || null, x.inv || null, delta, delta, delta, delta, delta, delta, day, x.cid || null, delta, delta, item),
    db.prepare('UPDATE inv_items SET qty=COALESCE(qty,0)+?, cq=CASE WHEN ?<0 THEN MAX(0, COALESCE(cq,0)+?) ELSE COALESCE(cq,0) END, val=COALESCE(val,0)+COALESCE((SELECT val FROM inv_moves WHERE id=?),0), upd=?, act=1 WHERE id=?').bind(delta, delta, delta, id, at, item)];
}
// receipt line: moving weighted average (qty_before ≤ 0 → avg = price); S carries the item state across the lines of one invoice
function stockReceiptOps(db, S, it, n, price, FC, x) {
  const s = S[it.id] || (S[it.id] = { q: (Number(it.qty) || 0) - (Number(it.cq) || 0), v: Number(it.val) || 0, st: Number(it.val) || 0, a: it.avg === null || it.avg === undefined ? null : Number(it.avg) }); /* sec8 X2: owned units only */
  const ops = [], at = nowIso(), day = x.day || tehranDay(), ins = (id, d, type, cost, val, pr, note) => db.prepare('INSERT INTO inv_moves (id,item,delta,qty,type,at,by,note,ref,refName,sup,inv,price,cost,val,day,cid,po) VALUES (?,?,?,(SELECT qty FROM inv_items WHERE id=?),?,?,?,?,\'\',\'\',?,?,?,?,?,?,NULL,?)')
    .bind(id, it.id, d, it.id, type, at, tcut(x.by, 60), tcut(note, 300), x.sup || null, x.inv || null, pr, cost, val, day, x.po || null);
  let cost = null, val = null, rv = null;
  if (price !== null) {
    if (s.a === null) { const fc = getFallbackUnitCost(FC, it); if (s.q > 0 && !fc) { s.v = s.q * price; rv = ins(uuid(), 0, 'adj', price, s.v, null, 'ارزش‌گذاری اولیه‌ی موجودی قبلی (بدون قیمت)'); } else s.v = s.q * fc; }
    cost = price; val = n * price; s.a = s.q <= 0 ? price : (s.v + val) / (s.q + n);
  } else if (s.a !== null) { cost = s.a; val = Math.round(n * s.a); }
  const q0 = s.q; if (val !== null) s.v += val; s.q += n;
  // a receipt that covers an earlier deficit: the missing units were consumed at this price, so the item value is reset to qty × price
  if (price !== null && q0 < 0) { const corr = Math.round(s.q * s.a) - s.v; if (corr) { s.v += corr; ops.push(ins(uuid(), 0, 'adj', price, corr, null, 'تسویه‌ی کسری قبلی با قیمت این رسید')); } }
  const dv = val === null && s.a === null ? 0 : s.v - s.st; s.st = s.v;
  if (rv) ops.push(rv);
  ops.push(db.prepare('UPDATE inv_items SET qty=COALESCE(qty,0)+?, val=COALESCE(val,0)+?, avg=?, upd=?, act=1 WHERE id=?').bind(n, dv, s.a, at, it.id));
  ops.push(ins(uuid(), n, 'in', cost, val, price, x.note));
  return ops;
}
function checkStockReceiptDay(v) { const td = tehranDay(); if (!v) return td; if (!isDay(v) || v > td || v < addDays(-30)) return ''; return v; }
async function getStockSupplier(db, id) { if (!id) return null; return db.prepare('SELECT * FROM inv_sup WHERE id=?').bind(tcut(id, 60)).first(); }