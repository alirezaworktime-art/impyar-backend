async function invMove(db, req) {
  /* fix7e: a stock move with a wrong count is refused before the item is looked up (no empty item is created) */
  { const type = ['in', 'out', 'adj', 'ret', 'waste'].includes(req && req.type) ? req.type : '';
    if (type && req && !req.item && req.spec) { const n = parseInt(toEnD(req.n), 10); if (!isFinite(n) || n < 0 || n > 100000 || (type !== 'adj' && n === 0)) return { ok: false, error: 'تعداد را درست وارد کنید.' }; } }
  const type = ['in', 'out', 'adj', 'ret', 'waste'].includes(req.type) ? req.type : '';
  if (!type) return { ok: false, error: 'نوع جابه‌جایی مشخص نیست.' };
  let it = null;
  if (req.item) it = await db.prepare('SELECT * FROM inv_items WHERE id=?').bind(String(req.item)).first();
  else if (req.spec) { const o = invSpec(req.spec), e = invValid(o); if (e) return { ok: false, error: e }; it = await invFind(db, req.spec); }
  if (!it) return { ok: false, error: 'این قلم در انبار پیدا نشد.' };
  const n = parseInt(toEnD(req.n), 10);
  if (!isFinite(n) || n < 0 || n > 100000 || (type !== 'adj' && n === 0)) return { ok: false, error: 'تعداد را درست وارد کنید.' };
  const sup = req.sup ? await getStockSupplier(db, req.sup) : null; if (req.sup && !sup) return { ok: false, error: 'تأمین‌کننده پیدا نشد.' };
  if (type === 'waste' && !tcut(req.note, 300)) return { ok: false, error: 'دلیل ضایعات را بنویسید (مثلاً شکسته، آلوده، تاریخ گذشته).' };
  if (type === 'in') {
    const price = parseOptionalStockNumber(req.price); if (Number.isNaN(price)) return { ok: false, error: 'قیمت واحد را درست وارد کنید.' };
    const day = checkStockReceiptDay(req.day); if (!day) return { ok: false, error: 'تاریخ رسید باید امروز یا حداکثر ۳۰ روز قبل باشد.' };
    const ops = stockReceiptOps(db, {}, it, n, price, await loadStockItemCosts(db), { by: req.by, note: req.note, sup: sup ? sup.id : null, inv: tcut(req.inv, 40) || null, day });
    await db.batch([...ops, invBump(db)]);
  } else {
    const delta = type === 'adj' ? n - (Number(it.qty) || 0) : -n;
    if (type === 'adj' && delta === 0) return { ok: true, id: it.id, qty: it.qty };
    await db.batch([...invMoveOps(db, it.id, delta, type, req.by, req.note, '', '', { sup: sup ? sup.id : null, inv: tcut(req.inv, 40) || null }), invBump(db)]);
  }
  const r = await db.prepare('SELECT qty FROM inv_items WHERE id=?').bind(it.id).first();
  return { ok: true, id: it.id, qty: r.qty };
}
// multi-line receipt (one invoice): validated first, then one atomic batch
async function invRecv(db, req) {
  const r = req.r && typeof req.r === 'object' ? req.r : {}, L = Array.isArray(r.lines) ? r.lines : [];
  if (!L.length) return { ok: false, error: 'حداقل یک ردیف وارد کنید.' }; if (L.length > 60) return { ok: false, error: 'حداکثر ۶۰ ردیف در یک رسید.' };
  const day = checkStockReceiptDay(r.day); if (!day) return { ok: false, error: 'تاریخ رسید باید امروز یا حداکثر ۳۰ روز قبل باشد.' };
  let po = null; if (r.po) { po = await db.prepare('SELECT * FROM inv_po WHERE id=?').bind(tcut(r.po, 60)).first(); if (!po) return { ok: false, error: 'سفارش خرید پیدا نشد.' }; if (po.st === 'cancel' || po.st === 'received') return { ok: false, error: 'این سفارش خرید ' + (po.st === 'cancel' ? 'لغو شده' : 'کامل دریافت شده') + ' است.' }; }
  const supId = po ? po.sup : r.sup; const sup = supId ? await getStockSupplier(db, supId) : null; if (supId && !sup) return { ok: false, error: 'تأمین‌کننده پیدا نشد.' };
  const invNo = tcut(r.inv, 40);
  if (invNo && sup && !r.again && await db.prepare(`SELECT id FROM inv_moves WHERE type='in' AND sup=? AND inv=? LIMIT 1`).bind(sup.id, invNo).first()) return { ok: false, dup: 1, error: 'این شماره فاکتور برای این تأمین‌کننده قبلاً ثبت شده است.' };
  const P = [];
  for (const [k, x] of L.entries()) {
    const n = parseInt(toEnD(x && x.n), 10), price = parseOptionalStockNumber(x && x.price), row = 'ردیف ' + (k + 1) + ': ';
    if (!isFinite(n) || n <= 0 || n > 100000) return { ok: false, error: row + 'تعداد را درست وارد کنید.' };
    if (Number.isNaN(price)) return { ok: false, error: row + 'قیمت واحد را درست وارد کنید.' };
    if (x.item) { const it = await db.prepare('SELECT * FROM inv_items WHERE id=?').bind(tcut(x.item, 60)).first(); if (!it) return { ok: false, error: row + 'قلم پیدا نشد.' }; P.push({ it, n, price }); }
    else if (x.spec) { const o = invSpec(x.spec), e = invValid(o); if (e) return { ok: false, error: row + e }; P.push({ spec: x.spec, n, price }); }
    else return { ok: false, error: row + 'قلم را انتخاب کنید.' };
  }
  for (const p of P) if (!p.it) p.it = await invFind(db, p.spec);
  const FC = await loadStockItemCosts(db), S = {}, ops = [], meta = { by: req.by, note: r.note, sup: sup ? sup.id : null, inv: invNo || null, day, po: po ? po.id : null };
  for (const p of P) ops.push(...stockReceiptOps(db, S, p.it, p.n, p.price, FC, meta));
  await db.batch([...ops, invBump(db)]);
  if (po) await refreshPurchaseOrderStatus(db, po.id);
  return { ok: true, n: P.length, total: P.reduce((a, p) => a + (p.price || 0) * p.n, 0), id: P[0].it.id };
}
// stock count session (انبارگردانی): counted qty for many items → adj moves with the count id; lines kept for the discrepancy report
async function invCount(db, req) {
  const c = req.c && typeof req.c === 'object' ? req.c : {}, L = (Array.isArray(c.lines) ? c.lines : []).slice(0, 3000);
  if (!L.length) return { ok: false, error: 'هیچ قلمی شمارش نشده است.' };
  const ids = [...new Set(L.map(x => tcut(x && x.item, 60)).filter(Boolean))], it = {};
  for (let i = 0; i < ids.length; i += 300) { const part = ids.slice(i, i + 300); (await db.prepare(`SELECT * FROM inv_items WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results.forEach(x => { it[x.id] = x; }); }
  const cid = uuid(), lines = [], ops = [], note = 'انبارگردانی' + (tcut(c.note, 200) ? ' — ' + tcut(c.note, 200) : ''), seen = new Set();
  for (const x of L) {
    const id = tcut(x && x.item, 60), n = parseInt(toEnD(x && x.n), 10); if (!it[id] || seen.has(id)) continue;
    if (!isFinite(n) || n < 0 || n > 100000) return { ok: false, error: 'تعداد شمارش‌شده‌ی «' + (it[id].name || it[id].b || '') + '» نامعتبر است.' };
    seen.add(id); const sys = Number(it[id].qty) || 0; lines.push({ item: id, sys, cnt: n });
    if (n !== sys) ops.push(...invMoveOps(db, id, n - sys, 'adj', req.by, note, '', '', { cid }));
  }
  if (!lines.length) return { ok: false, error: 'هیچ قلمی شمارش نشده است.' };
  ops.push(db.prepare('INSERT INTO inv_cnt (id,at,day,by,note,lines) VALUES (?,?,?,?,?,?)').bind(cid, nowIso(), tehranDay(), tcut(req.by, 60), tcut(c.note, 200), JSON.stringify(lines)), invBump(db));
  await db.batch(ops);
  return { ok: true, id: cid, n: lines.length, diff: lines.filter(l => l.cnt !== l.sys).length };
}
async function invSup(db, req) {
  const s = req.s && typeof req.s === 'object' ? req.s : {}, name = tcut(s.name, 80);
  if (!name) return { ok: false, error: 'نام تأمین‌کننده را بنویسید.' };
  const old = s.id ? await getStockSupplier(db, s.id) : null; if (s.id && !old) return { ok: false, error: 'تأمین‌کننده پیدا نشد.' };
  if (!old) { const same = (await db.prepare('SELECT id, name FROM inv_sup').all()).results.find(x => nrm(x.name) === nrm(name)); if (same) return { ok: true, id: same.id, same: 1 }; }
  const id = old ? old.id : 's' + hex(6);
  await db.batch([db.prepare('INSERT OR REPLACE INTO inv_sup (id,name,phone,note,act,at) VALUES (?,?,?,?,?,?)').bind(id, name, tcut(toEnD(s.phone), 30), tcut(s.note, 200), s.act === false || s.act === 0 ? 0 : 1, old ? old.at : nowIso()), invBump(db)]);
  return { ok: true, id };
}
async function invBudget(db, req) {
  const R = (Array.isArray(req.rows) ? req.rows : []).slice(0, 600), ops = [];
  for (const r of R) { const m = String(r && r.month || ''), g = String(r && r.grp || ''); if (!/^\d{4}-\d{2}$/.test(m) || !INV2_GRP.includes(g)) return { ok: false, error: 'ماه یا گروه نامعتبر است.' };
    const a = parseOptionalStockNumber(r.amount); if (Number.isNaN(a)) return { ok: false, error: 'مبلغ بودجه نامعتبر است.' };
    ops.push(a ? db.prepare('INSERT OR REPLACE INTO inv_budget (month,grp,amount) VALUES (?,?,?)').bind(m, g, a) : db.prepare('DELETE FROM inv_budget WHERE month=? AND grp=?').bind(m, g)); }
  if (!ops.length) return { ok: false, error: 'چیزی برای ذخیره نیست.' };
  await db.batch(ops); return { ok: true, n: ops.length };
}