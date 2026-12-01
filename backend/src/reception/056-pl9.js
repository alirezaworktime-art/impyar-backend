/* ---- pl9: reception sees who still owes the surgery part (deposit only) on the booking list and the surgery appointment ---- */
queue0 = (orig => async function (db, v, sv, role, td) {
  const r = await orig.apply(this, arguments);
  if (role === 'staff' && r && r.ok) { try {
    const T = (Array.isArray(r.tasks) ? r.tasks : []).filter(t => t && t.kind === 'book' && !Number(t.done) && t.plan);
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && a.kind === 'surg' && a.st === 'set' && a.day >= td);
    const ids = [...new Set(T.map(t => t.plan).concat(A.map(a => a.plan)))].slice(0, 150), M = {};
    for (const id of ids) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const s = await fx3Short(db, o, 'surg'); if (s > 0) M[id] = s; }
    T.forEach(t => { if (M[t.plan]) t.owe = M[t.plan]; }); A.forEach(a => { if (M[a.plan]) a.owe = M[a.plan]; });
  } catch (e) { console.error('pl9 owe', e && e.message); } }
  return r;
})(queue0);
