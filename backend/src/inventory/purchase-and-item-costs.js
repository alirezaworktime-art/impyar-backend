/* ---- pa9: «خرید و بهای انبار» for the storekeeper — purchases + supplier balances (read only), inventory cost per patient
   (no revenue / profit / doctor shares), and item purchase costs (view + edit; the same fin_cost table the accountant edits) ---- */
async function handleStockPurchaseCosts(db, req, role) {
  if (role !== 'inventory') return { ok: false, error: 'این بخش برای انباردار است.' };
  const op = String(req.op || ''), from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  if (op === 'buy') {
    const j = await finJournal(db, { from, to, src: 'buy' }), v = await finParties(db, { acc: '2101', all: 1 });
    return { ok: true, from, to,
      buys: j.docs.map(d => ({ no: d.no, day: d.day, desc: d.desc, pname: ((d.lines || []).find(l => l.pname) || {}).pname || '', amount: (d.lines || []).reduce((a, l) => a + (Number(l.dr) || 0), 0) })),
      vendors: v.rows.map(r => ({ pname: r.pname || '', buy: r.cr || 0, paid: r.dr || 0, owe: -(r.bal || 0), last: r.last || '' })) };
  }
  if (op === 'cost') {
    const j = await finProfit(db, { from, to });
    return { ok: true, from, to, rows: j.rows.filter(r => r.imp).map(r => ({ name: r.name || '', docs: r.docs || '', imp: r.imp })).sort((a, b) => b.imp - a.imp) };
  }
  if (op === 'items' || op === 'costSave') {
    const kinds = (await db.prepare(`SELECT DISTINCT kind, b FROM inv_items WHERE kind IN ('fix','heal','cover','abut','other') ORDER BY kind, b`).all()).results;
    if (op === 'costSave') {
      const ok = {}; kinds.forEach(x => { ok[x.kind + ':' + (x.b || '')] = 1; });
      const rows = (Array.isArray(req.rows) ? req.rows : []).slice(0, 500).filter(r => r && ok[String(r.k)]);
      if (rows.length) await db.batch(rows.map(r => db.prepare('INSERT OR REPLACE INTO fin_cost (k,cost) VALUES (?,?)').bind(tcut(r.k, 80), pAmt(r.cost))));
      return { ok: true, n: rows.length };
    }
    const co = (await db.prepare('SELECT * FROM fin_cost').all()).results;
    return { ok: true, kinds, costs: co };
  }
  return { ok: false, error: 'درخواست نامعتبر.' };
}
