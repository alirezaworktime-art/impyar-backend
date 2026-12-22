/* ---- pos: card readers (fin_bank kind='pos') ---- */
let POS_INIT = false;
async function posInit(db) {
  if (POS_INIT) return; await finInit(db);
  if (!(await kvGet(db, 'posSeed1'))) {
    for (const n of []) { const ex = await db.prepare(`SELECT id FROM fin_bank WHERE kind='pos' AND name=?`).bind(n).first(); if (!ex) await saveFinanceCatalogItem(db, { t: 'bank', x: { name: n, kind: 'pos' } }); }
    await kvSet(db, 'posSeed1', nowIso()).run();
  }
  POS_INIT = true;
}
async function posList(db) { await posInit(db); await seedClinicAccounts(db); const r = await db.prepare(`SELECT id, name, acc, active FROM fin_bank WHERE kind='pos' AND id<>'pos-main' ORDER BY rowid`).all(); return { ok: true, items: r.results }; }
async function posSave(db, req) {
  await posInit(db); const x = req.x || {}, name = tcut(x.name, 80);
  if (x.id) { const o = await db.prepare(`SELECT * FROM fin_bank WHERE id=? AND kind='pos'`).bind(String(x.id)).first(); if (!o) return { ok: false, error: 'این کارتخوان پیدا نشد.' };
    return saveFinanceCatalogItem(db, { t: 'bank', x: { id: o.id, name: name || o.name, kind: 'pos', accno: o.accno || '', active: x.active === undefined ? !!o.active : !!x.active } }); }
  if (!name) return { ok: false, error: 'نام کارتخوان را بنویسید.' };
  if (await db.prepare(`SELECT id FROM fin_bank WHERE kind='pos' AND name=? AND id<>'pos-main'`).bind(name).first()) return { ok: false, error: 'کارتخوانی با این نام هست.' };
  return saveFinanceCatalogItem(db, { t: 'bank', x: { name, kind: 'pos' } });
}