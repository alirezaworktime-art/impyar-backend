/* the other sheets: «2», «محاسبات پزشکان», «محاسبات بیماران», BANK, «اطلاعات ايمپلنت» */
async function buildExcelSheet(db, req) {
  await initExcelTables(db);
  const kind = String(req.kind || ''), from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  if (kind === 'bank') {
    const { results } = await db.prepare('SELECT id, name, nid, data, createdAt FROM plans ORDER BY createdAt').all();
    const rows = results.map(r => { const d = parse(r.data, {}) || {}, h = d.h || {}; return { plan: r.id, name: r.name || h.name || '', file: h.file || '', nid: r.nid || h.nid || '', graphy: h.graphy || '', phone: h.phone || '', since: r.createdAt }; });
    rows.sort((a, b) => (parseDigitsOrZero(a.file) || 1e12) - (parseDigitsOrZero(b.file) || 1e12));
    return { ok: true, rows };
  }
  if (kind === 'info') { const s = await settings(db); return { ok: true, catalog: s.catalog || [] }; }
  const inv = (await db.prepare(`SELECT * FROM fin_inv WHERE st='ok' AND day>=? AND day<=? ORDER BY day, no`).bind(from, to).all()).results;
  const plans = {}; for (const v of inv) { if (v.plan && !plans[v.plan] && !v.plan.startsWith('x:')) { const o = await getRow(db, v.plan); if (o) { const d = parse(o.data, {}) || {}; plans[v.plan] = { h: d.h || {}, nid: o.nid || '' }; } } }
  const hdr = v => { const p = plans[v.plan] || { h: {} }; return { file: v.pfile || p.h.file || '', nid: v.nid || p.nid || p.h.nid || '', name: v.pname || p.h.name || '', phone: v.phone || p.h.phone || '' }; };
  if (kind === 'docs' || kind === 'pats') {
    const rows = []; inv.forEach(v => parse(v.lines, []).forEach(l => { const H = hdr(v), fee = Number(l.xfee !== undefined ? l.xfee : l.fee) || 0;
      rows.push({ day: v.day, no: v.no, inv: v.id, name: H.name, file: H.file, nid: H.nid, doc: l.pname || 'کلینیک', svc: l.name, qty: l.qty, tariff: l.qty ? Math.round(fee / l.qty) : 0, fee, init: l.initName || '', discD: fee - (l.xfee === undefined && l.feeNet !== undefined && l.feeNet !== null ? Number(l.feeNet) || 0 : fee), final: (l.xfee === undefined && l.feeNet !== undefined && l.feeNet !== null ? Number(l.feeNet) || 0 : fee), bill: l.amt, note: l.why || '', phone: H.phone, by: v.by }); }));
    return { ok: true, from, to, rows };
  }
  if (kind === 's2') {
    const svcs = (await db.prepare('SELECT id, name FROM fin_svc ORDER BY ord, name').all()).results.map(s => s.name);
    const pays = (await db.prepare(`SELECT plan, kind, amount, at FROM pays WHERE st<>'del' AND at>=? AND at<?`).bind(tehStart(from), tehStart(addDays(1, to))).all()).results; /* sec8 X6 */
    const rows = [];
    const PD8 = new Set(); /* sec8 X7 */
    for (const v of inv) { const H = hdr(v), L = parse(v.lines, []), byDoc = {};
      L.forEach(l => { const dn = l.pname || 'کلینیک'; const m = byDoc[dn] = byDoc[dn] || {}; m[l.name] = (m[l.name] || 0) + (Number(l.qty) || 0); });
      const pd8 = v.plan + '|' + v.day, P = PD8.has(pd8) ? [] : pays.filter(p => p.plan === v.plan && tehranDay(p.at) === v.day); PD8.add(pd8); const cash = P.filter(p => p.kind !== 'chq').reduce((a, p) => a + (Number(p.amount) || 0), 0), chq = P.filter(p => p.kind === 'chq').reduce((a, p) => a + (Number(p.amount) || 0), 0);
      const bal = v.plan ? await db.prepare('SELECT COALESCE(SUM(dr-cr),0) b FROM fin_line WHERE live=1 AND acc=? AND party=? AND day<?').bind('1106', v.party, v.day).first() : { b: 0 };
      const prevD = bal.b > 0 ? bal.b : 0, prevC = bal.b < 0 ? -bal.b : 0;
      let first = true;
      Object.entries(byDoc).forEach(([dn, m]) => { const r = { day: v.day, no: v.no, inv: v.id, plan: v.plan, file: H.file, nid: H.nid, name: H.name, phone: H.phone, doc: dn, c: m, by: v.by };
        if (first) Object.assign(r, { total: v.total, discC: v.discC, discD: v.discD, remC: 0, parts: v.parts, prevD, prevC, cash, chq, rem: v.total - v.discC - 0 - v.discD + v.parts + prevD - prevC - cash - chq }); first = false; rows.push(r); }); }
    return { ok: true, from, to, svcs, rows };
  }
  return { ok: false, error: 'نوع شیت ناشناخته' };
}