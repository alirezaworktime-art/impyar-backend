/* ---- lf2 (owner, 2026-11-09): «تعامل لابراتوار و پزشک» — each tooth of a new case is an abutment or a pontic (data.pt {tooth: 'a'|'p'});
   the lab's root cause «سایر» needs the cause typed (entry.causeTxt, case.causeTxt) ---- */
{ const _lf = lf; lf = async function (db, req, role) {
  const op = String((req && req.op) || 'list');
  let ctx = '';
  if (op === 'act' && role === 'lflab' && String(req.cause || '').trim() === 'سایر') { ctx = lfS(req.causeTxt, 200); if (!ctx) return { ok: false, error: 'علت «سایر» را بنویسید.' }; }
  const r = await _lf.apply(this, arguments);
  if (!r || !r.ok) return r;
  if (op === 'new' && r.id) { const c = await lfGet(db, r.id); if (c) { const P = req.pt && typeof req.pt === 'object' ? req.pt : {}; c.pt = Object.fromEntries((c.teeth || []).map(t => [t, P[t] === 'p' || P[String(t)] === 'p' ? 'p' : 'a'])); await lfPut(db, c); } }
  if (op === 'act' && role === 'lflab') { const c = await lfGet(db, req.id); if (c) { const e = c.thread[c.thread.length - 1]; if (e && e.role === 'lflab') { if (ctx) e.causeTxt = ctx; else delete e.causeTxt; } c.causeTxt = ctx; await lfPut(db, c); } }
  return r;
}; }
