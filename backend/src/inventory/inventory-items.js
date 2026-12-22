/* ---- inventory ---- */
const toEnD = v => String(v == null ? '' : v).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const nrm = v => toEnD(v).trim().replace(/\s+/g, ' ').toLowerCase();
const nnum = v => { const t = toEnD(v).trim().replace(/[\/٫,]/g, '.'); const f = parseFloat(t); return isFinite(f) && /^[\d.]+$/.test(t) ? String(f) : nrm(t).replace(/[×*]/g, 'x').replace(/\s/g, ''); };
const KINDS = ['fix', 'heal', 'cover', 'other'];
function invSpec(x) {
  x = x || {}; const kind = KINDS.includes(x.kind) ? x.kind : 'other';
  const o = { kind, b: tcut(x.b, 60), sys: tcut(x.sys, 60), d: tcut(toEnD(x.d), 20), l: tcut(toEnD(x.l), 20), name: tcut(x.name, 100), unit: tcut(x.unit, 20), min: Math.max(0, Math.min(9999, parseInt(x.min, 10) || 0)) };
  if (kind === 'other') { o.b = o.sys = o.d = o.l = ''; } else o.name = '';
  if (kind !== 'fix') o.l = '';
  o.k = kind === 'other' ? 'other|' + nrm(o.name) : [kind, nrm(o.b), nrm(o.sys), nnum(o.d), kind === 'fix' ? nnum(o.l) : ''].join('|');
  return o;
}
function invValid(o) { if (o.kind === 'other') return o.name ? '' : 'نام قلم را بنویسید.'; if (!o.b) return 'برند را بنویسید.'; if (o.kind === 'fix' && (!o.d || !o.l)) return 'قطر و طول فیکسچر را بنویسید.'; if (o.kind !== 'fix' && !o.d) return 'سایز را بنویسید.'; return ''; }
async function invFind(db, x, create = true) {
  const o = invSpec(x);
  let r = await db.prepare('SELECT * FROM inv_items WHERE k=?').bind(o.k).first();
  if (r || !create) return r;
  const id = uuid();
  await db.prepare('INSERT OR IGNORE INTO inv_items (id,k,kind,b,sys,d,l,name,unit,min,qty,upd,act) VALUES (?,?,?,?,?,?,?,?,?,?,0,?,1)').bind(id, o.k, o.kind, o.b, o.sys, o.d, o.l, o.name, o.unit || (o.kind === 'other' ? 'عدد' : ''), o.min, nowIso()).run();
  return db.prepare('SELECT * FROM inv_items WHERE k=?').bind(o.k).first();
}
const invBump = db => kvSet(db, 'iver', String(Date.now()));
function simpleStockMoveOps(db, item, delta, type, by, note, ref, refName) {
  const at = nowIso();
  return [db.prepare('UPDATE inv_items SET qty=qty+?, upd=?, act=1 WHERE id=?').bind(delta, at, item),
    db.prepare('INSERT INTO inv_moves (id,item,delta,qty,type,at,by,note,ref,refName) VALUES (?,?,?,(SELECT qty FROM inv_items WHERE id=?),?,?,?,?,?,?)').bind(uuid(), item, delta, item, type, at, tcut(by, 60), tcut(note, 300), tcut(ref, 60), tcut(refName, 200))];
}
async function readSimpleStockList(db, ver) {
  const v = (await kvGet(db, 'iver')) || '0';
  if (ver && String(ver) === v) return { ok: true, same: true, ver: v };
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const [it, mv, us] = await db.batch([
    db.prepare('SELECT id,kind,b,sys,d,l,name,unit,min,qty,upd FROM inv_items WHERE act=1 OR qty<>0'),
    db.prepare('SELECT m.id,m.item,m.delta,m.qty,m.type,m.at,m.by,m.note,m.ref,m.refName FROM inv_moves m ORDER BY m.at DESC LIMIT 300'),
    db.prepare(`SELECT item, -SUM(delta) AS n FROM inv_moves WHERE type IN ('use','out') AND at>=? GROUP BY item`).bind(since)]);
  return { ok: true, ver: v, items: it.results, moves: mv.results, usage: us.results };
}
async function saveSimpleStockMove(db, req) {
  const type = ['in', 'out', 'adj'].includes(req.type) ? req.type : '';
  if (!type) return { ok: false, error: 'نوع جابه‌جایی مشخص نیست.' };
  let it = null;
  if (req.item) it = await db.prepare('SELECT * FROM inv_items WHERE id=?').bind(String(req.item)).first();
  else if (req.spec) { const o = invSpec(req.spec), e = invValid(o); if (e) return { ok: false, error: e }; it = await invFind(db, req.spec); }
  if (!it) return { ok: false, error: 'این قلم در انبار پیدا نشد.' };
  const n = parseInt(toEnD(req.n), 10);
  if (!isFinite(n) || n < 0 || n > 100000 || (type !== 'adj' && n === 0)) return { ok: false, error: 'تعداد را درست وارد کنید.' };
  const delta = type === 'in' ? n : type === 'out' ? -n : n - (Number(it.qty) || 0);
  if (type === 'adj' && delta === 0) return { ok: true, id: it.id, qty: it.qty };
  await db.batch([...invMoveOps(db, it.id, delta, type, req.by, req.note, '', ''), invBump(db)]);
  const r = await db.prepare('SELECT qty FROM inv_items WHERE id=?').bind(it.id).first();
  return { ok: true, id: it.id, qty: r.qty };
}
async function invItem(db, req) {
  const it = await db.prepare('SELECT * FROM inv_items WHERE id=?').bind(String(req.id || '')).first();
  if (!it) return { ok: false, error: 'این قلم در انبار پیدا نشد.' };
  const min = Math.max(0, Math.min(9999, parseInt(toEnD(req.min), 10) || 0));
  const act = req.hide ? 0 : 1;
  if (req.hide && Number(it.qty)) return { ok: false, error: 'قلمی که موجودی دارد حذف نمی‌شود؛ اول موجودی را صفر کنید.' };
  await db.batch([db.prepare('UPDATE inv_items SET min=?, unit=?, act=?, upd=? WHERE id=?').bind(min, tcut(req.unit, 20) || it.unit || '', act, nowIso(), it.id), invBump(db)]);
  return { ok: true };
}