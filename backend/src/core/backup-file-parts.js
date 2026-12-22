/* the JSON backup sends file contents in parts, so a large photo archive never breaks it */
const FX5_FILE_BUDGET = 120e6;
async function loadBackupFilesPart(db, after, budget) {
  const meta = (await db.prepare('SELECT id, LENGTH(data) n FROM files WHERE id>? ORDER BY id').bind(String(after || '')).all()).results, take = []; let sum = 0, next = '';
  for (const m of meta) { if (take.length && sum + (Number(m.n) || 0) > budget) { next = take[take.length - 1]; break; } take.push(m.id); sum += Number(m.n) || 0; }
  const rows = []; for (let i = 0; i < take.length; i += 50) { const ids = take.slice(i, i + 50); rows.push(...(await db.prepare(`SELECT * FROM files WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all()).results); }
  return { rows, next };
}
async function sendBackupFilesPart(db, req) { const r = await loadBackupFilesPart(db, tcut(req.after, 80), Math.min(FX5_FILE_BUDGET, Math.max(1e6, Number(req.max) || 20e6))); return { ok: true, at: nowIso(), part: 'files', tables: { files: r.rows }, next: r.next }; }
