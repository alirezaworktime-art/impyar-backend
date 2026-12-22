/* ---- fix5: one-time repair — settlements that only reflect the cash discount ---- */
async function repairCashDiscountSettlements(db) {
  if (await kvGet(db, 'fix5a')) return;
  const rnd = v => v >= 1e6 ? Math.round(v / 1e6) * 1e6 : Math.round(v);
  const { results } = await db.prepare(`SELECT id, name, data, surg, settle FROM plans WHERE settle='pending' AND surg IS NOT NULL AND json_valid(surg)`).all();
  for (const o of results) {
    const sg = parse(o.surg, null), pay = (parse(o.data, {}) || {}).pay || {}; if (!sg || !sg.finished) continue;
    const disc = Number(toEnD(pay.disc)) || 0, cs = Number(toEnD(pay.cs)); if (!(disc > 0) || !(cs >= 100 || pay.cash)) continue;
    const a = Number(sg.actual) || 0, d = Number(sg.diff) || 0, cut = rnd(a * disc / 100); if (!cut || d !== cut) continue;
    const settled = Number(sg.settledDiff) || 0;
    sg.fix5 = { at: nowIso(), oldActual: a, oldDiff: d }; sg.actual = a - cut; sg.diff = 0;
    await db.batch([db.prepare(`UPDATE plans SET surg=?, settle=? WHERE id=? AND settle='pending'`).bind(JSON.stringify(sg), settled ? 'done' : '', o.id), bump(db)]);
    await db.prepare('INSERT INTO audit (at,user,role,action,target,info,ip) VALUES (?,?,?,?,?,?,?)').bind(nowIso(), 'سیستم', 'system', 'fix5', o.id, JSON.stringify({ patient: tcut(o.name, 60), note: 'اختلاف هزینه برابر تخفیف نقدی بود؛ تسویه برداشته شد', oldDiff: d }), '').run();
  }
  await kvSet(db, 'fix5a', nowIso()).run();
}