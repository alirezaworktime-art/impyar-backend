async function loadPurchaseOrderData(db, from, to) {
  const P = (await db.prepare(`SELECT * FROM inv_po WHERE day>=? AND day<=? OR st IN ('open','partial') ORDER BY no`).bind(from, to).all()).results, ids = P.map(p => p.id), L = {}, MV = {};
  for (let i = 0; i < ids.length; i += 300) { const part = ids.slice(i, i + 300), ph = part.map(() => '?').join(',');
    (await db.prepare(`SELECT * FROM inv_po_line WHERE po IN (${ph}) ORDER BY rowid`).bind(...part).all()).results.forEach(l => { (L[l.po] = L[l.po] || []).push(l); });
    (await db.prepare(`SELECT * FROM inv_moves WHERE type='in' AND po IN (${ph}) ORDER BY day, at`).bind(...part).all()).results.forEach(m => { (MV[m.po] = MV[m.po] || []).push(m); }); }
  return { P, L, MV };
}
R2.po = async (db, C, q) => {
  const { P, L, MV } = await loadPurchaseOrderData(db, q.from, q.to), td = tehranDay();
  const rows = P.filter(p => !q.F.sup || p.sup === q.F.sup).map(p => { const ord = (L[p.id] || []).reduce((a, l) => a + l.qty, 0), got = (MV[p.id] || []).reduce((a, m) => a + Number(m.delta), 0), val = (L[p.id] || []).reduce((a, l) => a + l.qty * (l.price || 0), 0);
    const open = p.st === 'open' || p.st === 'partial'; return { id: p.id, no: p.no, day: p.day, due: p.due || '', sup: p.sup, supName: C.S[p.sup] || '', st: p.st, lines: (L[p.id] || []).length, ord, got, left: Math.max(0, ord - got), val, late: open && p.due && p.due < td ? countDaysBetween(p.due, td) : 0, note: p.note || '', by: p.by || '' }; });
  return { rows };
};
R2.po3 = async (db, C, q) => {
  const { P, L, MV } = await loadPurchaseOrderData(db, q.from, q.to), rows = [];
  P.filter(p => p.st !== 'cancel' && (!q.F.sup || p.sup === q.F.sup)).forEach(p => (L[p.id] || []).forEach(l => { if (!q.F.itemOk(C.I[l.item])) return; const ms = (MV[p.id] || []).filter(m => m.item === l.item), got = ms.reduce((a, m) => a + Number(m.delta), 0);
    const pm = ms.filter(m => m.price !== null && m.price !== undefined), pn = pm.reduce((a, m) => a + Number(m.delta), 0), ip = pn ? Math.round(pm.reduce((a, m) => a + Number(m.delta) * Number(m.price), 0) / pn) : null;
    const st = []; if (got < l.qty) st.push('short'); if (got > l.qty) st.push('over'); if (ip !== null && l.price && ip !== l.price) st.push('price');
    rows.push({ po: p.id, no: p.no, day: p.day, sup: p.sup, supName: C.S[p.sup] || '', item: l.item, qty: l.qty, price: l.price, got, ip, dq: got - l.qty, dp: ip !== null && l.price ? ip - l.price : null, invs: [...new Set(ms.map(m => m.inv).filter(Boolean))].join('، '), st: st.length ? st : ['ok'], pst: p.st }); }));
  return { rows };
};
R2.lead = async (db, C, q) => {
  const { P, MV } = await loadPurchaseOrderData(db, q.from, q.to), A = {}, ev = [];
  P.filter(p => p.day >= q.from && p.day <= q.to && (!q.F.sup || p.sup === q.F.sup)).forEach(p => { const days = [...new Set((MV[p.id] || []).map(m => m.day))];
    days.forEach(d => { const lt = countDaysBetween(p.day, d), on = !p.due || d <= p.due ? 1 : 0, x = A[p.sup] || (A[p.sup] = { sup: p.sup, name: C.S[p.sup] || '', n: 0, sum: 0, min: null, max: null, on: 0, pos: new Set() });
      x.n++; x.sum += lt; x.min = x.min === null ? lt : Math.min(x.min, lt); x.max = x.max === null ? lt : Math.max(x.max, lt); x.on += on; x.pos.add(p.id); ev.push({ no: p.no, sup: p.sup, supName: C.S[p.sup] || '', day: p.day, due: p.due || '', recv: d, lt, on }); }); });
  return { rows: Object.values(A).map(x => ({ sup: x.sup, name: x.name, pos: x.pos.size, n: x.n, avg: Math.round(x.sum / x.n * 10) / 10, min: x.min, max: x.max, on: x.on, rate: Math.round(x.on / x.n * 1000) / 10 })), ev };
};