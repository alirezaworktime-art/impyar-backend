/* ---- m10 (owner, 2026-11-11): reception sees what is left of the prosthesis part on try-in / delivery appointments ---- */
queue0 = (orig => async function (db, v, sv, role, td) {
  const r = await orig.apply(this, arguments);
  if (role === 'staff' && r && r.ok) { try {
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && ['tryin', 'rscr', 'rabt', 'deliv'].includes(a.kind) && a.st === 'set' && a.day >= td && !a.owe);
    const M = {}; for (const id of [...new Set(A.map(a => a.plan))].slice(0, 100)) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const s = await fx4Short(db, o, 'deliv'); if (s > 0) M[id] = s; }
    A.forEach(a => { if (M[a.plan]) { a.owe = M[a.plan]; a.oweP = 1; } });
  } catch (e) { console.error('m10 owe', e && e.message); } }
  return r; })(queue0);
