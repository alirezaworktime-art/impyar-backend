async function invReport(db, req, role) {
  const kind = INV2_KINDS.includes(req.kind) ? req.kind : ''; if (!kind) return { ok: false, error: 'نوع گزارش نامعتبر است.' };
  const td = tehranDay(), to = isDay(req.to) ? req.to : td; let from = isDay(req.from) ? req.from : addDays(-29, td);
  if (['asof', 'stock', 'low', 'suggest', 'stale', 'age', 'fore'].includes(kind) && from > to) from = to; // these use only «تا» (or today)
  if (from > to) return { ok: false, error: 'تاریخ «از» بعد از «تا» است.' }; if (countDaysBetween(from, to) > 1830) return { ok: false, error: 'بازه‌ی گزارش حداکثر پنج سال است.' };
  const C = await loadStockReportContext(db), F = makeStockReportFilter(req.f), q = { from, to, F, role, p: req.p && typeof req.p === 'object' ? req.p : {} };
  const r = await R2[kind](db, C, q); if (r && r.ok === false) return r;
  const ids = new Set(); const walk = a => (a || []).forEach(x => { if (x && x.item) ids.add(x.item); if (x && Array.isArray(x.items)) x.items.forEach(i => ids.add(i)); });
  Object.keys(r).forEach(k => { if (Array.isArray(r[k])) walk(r[k]); }); if (r.cur) walk(r.cur.per);
  return Object.assign({ ok: true, kind, from, to, today: td, items: buildStockItemMap(C, [...ids]), sups: C.S }, r);
}