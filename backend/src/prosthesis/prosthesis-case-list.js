async function prosList(db) {
  const { results } = await db.prepare(`SELECT id, name, data, pros, surg FROM plans WHERE pros IS NOT NULL AND pros<>'' AND NOT (json_valid(pros) AND json_extract(pros,'$.stage')='done' AND json_extract(pros,'$.repair') IS NULL AND COALESCE(json_extract(pros,'$.at'),'')<?)`).bind(new Date(Date.now() - 14 * 864e5).toISOString()).all(); /* perf2 */
  const open = await db.prepare(`SELECT id, plan, st, due, upd FROM labs WHERE st NOT IN ('done','cancel')`).all();
  const lab = {}; open.results.forEach(l => { lab[l.plan] = l; });
  const items = results.map(r => { const pr = parse(r.pros, {}), h = parse(r.data, {}).h || {}, sg = parse(r.surg, {}) || {};
    return { id: r.id, name: r.name, phone: h.phone || '', doc: h.doc || '', stage: pr.stage || 'heal', at: pr.at || '', ready: pr.ready || '', lab: lab[r.id] || null, fin: sg.finishedAt || '', map: pr.map || null,
      type: getProsthesisType(pr), redo: pr.redo || null, after: pr.after || '', wait: pr.wait ? 1 : 0, fail: pr.fail ? 1 : 0, repair: pr.repair ? pr.repair.kind : '', pause: pr.pause ? { until: pr.pause.until || '', stop: pr.pause.stop || '' } : null }; })
    .filter(x => x.stage !== 'done' || x.repair || (x.at && x.at >= new Date(Date.now() - 14 * 864e5).toISOString()));
  const r = { ok: true, items };
  /* fix7c W7: a lost prosthesis-only patient (not delivered) leaves the prosthesis list */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const D = new Set((await db.prepare(`SELECT id FROM plans WHERE ${F7C_DEAD}`).all()).results.map(x => x.id)); if (D.size) r.items = r.items.filter(x => !D.has(x.id)); } } catch (e) { }
  /* m22, owner 2026-11-13: (3) the list shows the doctor the prosthesis was handed over to */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const { results } = await db.prepare("SELECT id, json_extract(pros,'$.pdoc.name') pd FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.pdoc.name') IS NOT NULL").all(); const M = {}; results.forEach(x => { M[x.id] = x.pd; }); r.items.forEach(x => { if (M[x.id]) { x.pdoc = M[x.id]; x.doc0 = x.doc; x.doc = M[x.id]; } }); } } catch (e) { console.error('m22 prosList', e && e.message); }
  return r;
}
