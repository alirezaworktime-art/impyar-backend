/* purchase orders: open → partial → received (from the linked receipts) or cancel */
async function refreshPurchaseOrderStatus(db, id) {
  const po = await db.prepare('SELECT * FROM inv_po WHERE id=?').bind(id).first(); if (!po || po.st === 'cancel') return;
  const L = (await db.prepare(`SELECT l.item, l.qty, COALESCE((SELECT SUM(delta) FROM inv_moves m WHERE m.po=l.po AND m.item=l.item AND m.type='in'),0) AS got FROM inv_po_line l WHERE l.po=?`).bind(id).all()).results;
  const any = await db.prepare(`SELECT COUNT(*) n FROM inv_moves WHERE po=? AND type='in'`).bind(id).first();
  const st = L.length && L.every(l => l.got >= l.qty) ? 'received' : (any && any.n ? 'partial' : 'open');
  if (st !== po.st) await db.prepare('UPDATE inv_po SET st=? WHERE id=?').bind(st, id).run();
}
async function invPo(db, req, role) {
  const op = String(req.op || 'list');
  if (op === 'list') { const L = (await db.prepare(`SELECT * FROM inv_po WHERE st IN ('open','partial') OR day>=? ORDER BY no DESC LIMIT 300`).bind(addDays(-120)).all()).results; return { ok: true, items: L }; }
  if (op === 'get') { const po = await db.prepare('SELECT * FROM inv_po WHERE id=?').bind(tcut(req.id, 60)).first(); if (!po) return { ok: false, error: 'سفارش خرید پیدا نشد.' };
    const L = (await db.prepare(`SELECT l.*, COALESCE((SELECT SUM(delta) FROM inv_moves m WHERE m.po=l.po AND m.item=l.item AND m.type='in'),0) AS got FROM inv_po_line l WHERE l.po=? ORDER BY rowid`).bind(po.id).all()).results;
    return { ok: true, po, lines: L }; }
  if (role !== 'inventory') return { ok: false, error: 'ثبت سفارش خرید فقط با ورود انباردار ممکن است.' };
  if (op === 'cancel') { const po = await db.prepare('SELECT * FROM inv_po WHERE id=?').bind(tcut(req.id, 60)).first(); if (!po) return { ok: false, error: 'سفارش خرید پیدا نشد.' };
    if (po.st === 'received') return { ok: false, error: 'سفارش کامل دریافت شده و لغو نمی‌شود.' };
    await db.prepare(`UPDATE inv_po SET st='cancel', note=? WHERE id=?`).bind(tcut((po.note ? po.note + ' — ' : '') + 'لغو: ' + tcut(req.note, 120), 300), po.id).run(); return { ok: true, id: po.id }; }
  if (op !== 'new') return { ok: false, error: 'عملیات نامعتبر' };
  const x = req.po && typeof req.po === 'object' ? req.po : {}, L = Array.isArray(x.lines) ? x.lines : [];
  const sup = await getStockSupplier(db, x.sup); if (!sup) return { ok: false, error: 'تأمین‌کننده را انتخاب کنید.' };
  if (!L.length || L.length > 60) return { ok: false, error: 'بین ۱ تا ۶۰ ردیف وارد کنید.' };
  const day = isDay(x.day) ? x.day : tehranDay(), due = isDay(x.due) ? x.due : ''; if (due && due < day) return { ok: false, error: 'تاریخ تحویل نباید قبل از تاریخ سفارش باشد.' };
  const P = [];
  for (const [k, l] of L.entries()) { const n = parseInt(toEnD(l && l.n), 10), price = parseOptionalStockNumber(l && l.price), row = 'ردیف ' + (k + 1) + ': ';
    if (!isFinite(n) || n <= 0 || n > 100000) return { ok: false, error: row + 'تعداد را درست وارد کنید.' }; if (Number.isNaN(price)) return { ok: false, error: row + 'قیمت را درست وارد کنید.' };
    if (l.item) { const it = await db.prepare('SELECT id FROM inv_items WHERE id=?').bind(tcut(l.item, 60)).first(); if (!it) return { ok: false, error: row + 'قلم پیدا نشد.' }; P.push({ id: it.id, n, price }); }
    else if (l.spec) { const o = invSpec(l.spec), e = invValid(o); if (e) return { ok: false, error: row + e }; P.push({ spec: l.spec, n, price }); }
    else return { ok: false, error: row + 'قلم را انتخاب کنید.' }; }
  for (const p of P) if (!p.id) p.id = (await invFind(db, p.spec)).id;
  const id = uuid(), mx = await db.prepare('SELECT MAX(no) m FROM inv_po').first(), no = ((mx && mx.m) || 0) + 1;
  await db.batch([db.prepare('INSERT INTO inv_po (id,no,sup,day,due,st,note,by,at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, no, sup.id, day, due, 'open', tcut(x.note, 300), tcut(req.by, 60), nowIso()),
    ...P.map(p => db.prepare('INSERT INTO inv_po_line (id,po,item,qty,price) VALUES (?,?,?,?,?)').bind(uuid(), id, p.id, p.n, p.price)), invBump(db)]);
  return { ok: true, id, no };
}