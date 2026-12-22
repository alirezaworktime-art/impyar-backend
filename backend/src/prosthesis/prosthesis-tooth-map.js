async function saveProsthesisToothMap(db, req) {
  /* fix7c W8: no prosthesis case for a patient without surgery (prosthesis-only and paper files excepted) */
  { const o = await getRow(db, req.id); if (o && !o.pros && !canStartProsthesis(o)) return { ok: false, error: F7C_NOSURG }; }
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const src = req.map && typeof req.map === 'object' && !Array.isArray(req.map) ? req.map : {}, m = {};
  Object.keys(src).slice(0, 40).forEach(k => { if (/^[UL][RL][1-8]$/.test(k) && (src[k] === 'a' || src[k] === 'p')) m[k] = src[k]; });
  const pr = parse(o.pros, null) || { log: [], stage: 'heal', at: nowIso() };
  pr.map = m; pr.mapNote = tcut(req.note, 300); pr.mapBy = tcut(req.by, 60); pr.mapAt = nowIso();
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
  return { ok: true, pros: pr };
}