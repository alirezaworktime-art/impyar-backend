/* step2 batch 11: the fix6b A4 version-tag layer of applyMoneyVisibility was folded into finance/026-fx4.js */
/* A2: plans confirmed before fix6b — a rounding gap of up to 1,000,000 toman does not stop surgery / discharge (step2 batch 11: folded into paymentShortageForStep, finance/026-fx4.js) */
/* A7: stocked fixtures that the surgery catalog never reaches; map them (rename / merge) or mark them «خارج از فهرست» */
const FX6_INVX = 'fx6b:invx';
async function matchStockToCatalog(db, req, role) {
  if (role !== 'inventory') return { ok: false, error: 'این بخش با ورود انباردار است.' };
  const op = ['list', 'map', 'out'].includes(req.op) ? req.op : 'list';
  const s = await settings(db), combos = new Map();
  for (const r of (Array.isArray(s.catalog) ? s.catalog : [])) for (const d of (r.d || [])) for (const l of (r.l || [])) { const sp = invSpec({ kind: 'fix', b: r.b, sys: r.sys, d, l }); if (sp.b && sp.d && sp.l && !combos.has(sp.k)) combos.set(sp.k, { b: sp.b, sys: sp.sys, d: sp.d, l: sp.l, k: sp.k }); }
  const outS = new Set((parse(await kvGet(db, FX6_INVX), []) || []).map(String));
  const saveOut = () => kvSet(db, FX6_INVX, JSON.stringify([...outS].slice(-2000)));
  if (op === 'out') {
    const it = await db.prepare("SELECT id FROM inv_items WHERE id=? AND kind='fix'").bind(tcut(req.item, 60)).first(); if (!it) return { ok: false, error: 'این قلم پیدا نشد.' };
    if (req.on) outS.add(it.id); else outS.delete(it.id); await db.batch([saveOut(), invBump(db)]); return { ok: true };
  }
  if (op === 'map') {
    const it = await db.prepare('SELECT * FROM inv_items WHERE id=?').bind(tcut(req.item, 60)).first(); if (!it || it.kind !== 'fix') return { ok: false, error: 'این قلم پیدا نشد.' };
    const c = combos.get(invSpec({ kind: 'fix', b: req.b, sys: req.sys, d: req.d, l: req.l }).k); if (!c) return { ok: false, error: 'این ترکیب در فهرست ایمپلنت‌های جراحی نیست.' };
    if (c.k === it.k) return { ok: true, same: 1 };
    const tg = await db.prepare('SELECT * FROM inv_items WHERE k=?').bind(c.k).first(), at = nowIso(), day = tehranDay(), by = tcut(req.by, 60);
    const note = 'تطبیق با فهرست جراحی: ' + [it.b, it.sys, (it.d || '') + '×' + (it.l || '')].filter(Boolean).join(' ') + ' ← ' + [c.b, c.sys, c.d + '×' + c.l].filter(Boolean).join(' ');
    const mv = (item, delta, qty, val, nt) => db.prepare('INSERT INTO inv_moves (id,item,delta,qty,type,at,by,note,ref,refName,val,day) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), item, delta, qty, 'adj', at, by, tcut(nt, 300), '', '', val, day);
    outS.delete(it.id);
    if (!tg) { await db.batch([db.prepare('UPDATE inv_items SET k=?, b=?, sys=?, d=?, l=?, upd=?, act=1 WHERE id=?').bind(c.k, c.b, c.sys, c.d, c.l, at, it.id), mv(it.id, 0, Number(it.qty) || 0, 0, note), saveOut(), invBump(db)]); return { ok: true, id: it.id }; }
    const q = Number(it.qty) || 0, cq = Number(it.cq) || 0, v = Number(it.val) || 0, tq = (Number(tg.qty) || 0) + q, tcq = (Number(tg.cq) || 0) + cq, tv = (Number(tg.val) || 0) + v, own = tq - tcq;
    const avg = own > 0 ? tv / own : (tg.avg != null ? tg.avg : it.avg);
    await db.batch([db.prepare('UPDATE inv_items SET qty=0, cq=0, val=0, act=0, upd=? WHERE id=?').bind(at, it.id), mv(it.id, -q, 0, -v, note + ' (یکی شد)'),
      db.prepare('UPDATE inv_items SET qty=?, cq=?, val=?, avg=?, upd=?, act=1 WHERE id=?').bind(tq, tcq, tv, avg == null ? null : avg, at, tg.id), mv(tg.id, q, tq, v, note), saveOut(), invBump(db)]);
    return { ok: true, id: tg.id, merged: 1 };
  }
  const items = (await db.prepare("SELECT id, k, b, sys, d, l, qty FROM inv_items WHERE kind='fix'").all()).results, have = new Set(items.map(i => i.k));
  const pick = i => ({ id: i.id, b: i.b || '', sys: i.sys || '', d: i.d || '', l: i.l || '', qty: Number(i.qty) || 0 });
  return { ok: true,
    orphans: items.filter(i => Number(i.qty) > 0 && !combos.has(i.k) && !outS.has(i.id)).map(pick).sort((a, b) => (a.b + a.sys).localeCompare(b.b + b.sys) || b.qty - a.qty),
    out: items.filter(i => outS.has(i.id)).map(pick), neg: items.filter(i => Number(i.qty) < 0 && combos.has(i.k)).map(pick),
    missing: [...combos.values()].filter(c => !have.has(c.k)).map(c => ({ b: c.b, sys: c.sys, d: c.d, l: c.l })),
    cat: [...combos.values()].map(c => ({ b: c.b, sys: c.sys, d: c.d, l: c.l })) };
}
