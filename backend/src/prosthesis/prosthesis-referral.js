/* ---------- pref: reception refers a patient to the prosthesis doctor (today) ---------- */
let L3_READY = false;
async function initProsthesisReferrals(db) { if (L3_READY) return; try { await db.prepare('ALTER TABLE plans ADD COLUMN pref TEXT').run(); } catch (e) { } L3_READY = true; }
async function listProsthesisReferrals(db, td) {
  await initProsthesisReferrals(db);
  const { results } = await db.prepare(`SELECT id, name, pref, pros FROM plans WHERE pref IS NOT NULL AND pref<>'' AND json_valid(pref) AND json_extract(pref,'$.day')=?`).bind(td || tehranDay()).all();
  return results.map(r => { const p = parse(r.pref, {}) || {}, pr = parse(r.pros, null); return { id: r.id, name: r.name || '', at: p.at || '', by: p.by || '', aid: p.aid || '', kind: p.kind || '', stage: pr ? pr.stage || '' : '' }; }).sort((a, b) => String(a.at).localeCompare(String(b.at)));
}