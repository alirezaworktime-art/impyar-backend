async function labList(db, ver, role) {
  /* m36: lab data migration before the lab reads its list */
  if (role === 'lab') await removeLabQcSteps(db);
  const r = await labListCore(db, ver, role);
  /* pk3: the lab reads the notes addressed to it on its order cards */
  try { if (role === 'lab' && r && r.ok && !r.same && Array.isArray(r.items) && r.items.length) await attachLabNotes(db, r.items); } catch (e) { console.error('pk3 labList', e && e.message); }
  /* m23: paused prosthesis → flag on the open orders */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const S = await m23Paused(db); r.items.forEach(x => m23Mark(S, x)); } } catch (e) { console.error('m23 labList', e && e.message); }
  /* m36: the last start work-type per «ساخت برای» goes to the lab */
  if (r && r.ok && role === 'lab') { try { r.m36 = { stwt: parse(await kvGet(db, 'm36:stwt'), {}) || {} }; } catch (e) { } }
  return r;
}
/* the open orders (and those closed in the last 30 days); used only by labList */
async function labListCore(db, ver, role) {
  const v = (await kvGet(db, 'lver')) || '0';
  if (ver && String(ver) === v) return { ok: true, same: true, ver: v };
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { results } = await db.prepare(`SELECT l.*, p.data AS pdata, p.pros AS ppros, (SELECT COUNT(*) FROM lab_file f WHERE f.lab=l.id AND f.del=0 AND f.done=1) AS nf FROM labs l LEFT JOIN plans p ON p.id=l.plan WHERE l.st NOT IN ('done','cancel') OR l.upd>=? ORDER BY l.due`).bind(since).all();
  const items = results.map(r => { const h = parse(r.pdata, {}).h || {}; return { id: r.id, plan: r.plan, name: r.name, st: r.st, due: r.due, created: r.created, upd: r.upd, data: parse(r.data, {}), log: parse(r.log, []),
    no: r.no || null, nf: r.nf || 0, ptype: r.ppros ? pr2Type(parse(r.ppros, {})) : '', age: h.age || '', doc: h.doc || '', phone: (role === 'lab' || role === 'manager') ? '' : (h.phone || '') }; });
  if (role === 'lab') await attachLabSteps(db, items);
  return { ok: true, ver: v, items };
}