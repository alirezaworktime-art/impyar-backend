/* ---- a17 (owner 2026-11-10): paper-file (archive) implants consume stock — every implant line of a paper file takes one fixture out of inventory, like the surgery page. A ledger in kv (a17:<plan>) keeps the consumed keys so edits only add/return the difference. */
function paperFileImplantKeys(sg) {
  const out = {}; const S = (sg && Array.isArray(sg.sessions)) ? sg.sessions : [];
  for (const ses of S) { if (!ses || !ses.arc) continue; const day = String(ses.at || '').slice(0, 10) || tehranDay();
    for (const k of Object.keys(ses.imp || {}).slice(0, 40)) { const m = ses.imp[k] || {};
      if (m.b && m.d && m.l && m.src !== 'loan') out[['fix', day, k, nrm(m.b), nrm(m.sys || ''), nnum(m.d), nnum(m.l)].join('|')] = { kind: 'fix', b: m.b, sys: m.sys || '', d: m.d, l: m.l, k, day };
      /* healing / cover caps are not consumed for paper files (the paper editor has no such fields; v3 files defaulted ht to heal) */ } }
  return out;
}
async function syncPaperFileStock(db, id, by) {
  const o = await getRow(db, id); if (!o) return 0;
  const want = paperFileImplantKeys(parse(o.surg, null)), led = parse(await kvGet(db, 'a17:' + id), {}) || {}, ops = []; let n = 0;
  for (const key of Object.keys(want)) { if (led[key]) continue; const w = want[key]; const it = await invFind(db, { kind: w.kind, b: w.b, sys: w.sys, d: w.d, l: w.l || '' });
    ops.push(...invMoveOps(db, it.id, -1, 'use', by, 'پرونده‌ی کاغذی — دندان ' + tcut(w.k, 4), o.id, o.name, { day: w.day })); led[key] = it.id; n++; }
  for (const key of Object.keys(led)) { if (want[key]) continue;
    ops.push(...invMoveOps(db, led[key], 1, 'ret', by, 'پرونده‌ی کاغذی — حذف کاشت از پرونده (برگشت به انبار)', o.id, o.name, {})); delete led[key]; n++; }
  if (n) { ops.push(kvSet(db, 'a17:' + id, JSON.stringify(led)), invBump(db)); await db.batch(ops); }
  return n;
}
async function savePaperFileWithStock(db,req,role) { const r = await savePaperFileFirstForm(db, req, role); if (r && r.ok && r.id) { try { await syncPaperFileStock(db, r.id, req.by); } catch (e) { console.error('a17 fxArc', e && e.message); } } return r; }
async function saveArchiveFileWithStock(db,req,role) { const r = await savePaperFileCore(db, req, role); if (r && r.ok && r.id) { try { await syncPaperFileStock(db, r.id, req.by); } catch (e) { console.error('a17 arc6', e && e.message); } } return r; }
/* a17 backfill (owner 2026-11-10): paper files entered before a17 get their implants taken out of stock once, dated by the implant session; runs in chunks of 20 on the «list» call until kv a17back = done */
async function backfillPaperFileStock(db, by) {
  const st = await kvGet(db, 'a17back'); if (st === 'done') return;
  const rows = await db.prepare(`SELECT id FROM plans WHERE id > ? AND surg LIKE '%"arc":1%' ORDER BY id LIMIT 20`).bind(st || '').all();
  const R = (rows && rows.results) || []; for (const r of R) { try { await syncPaperFileStock(db, r.id, by || 'سامانه'); } catch (e) { console.error('a17 back', r.id, e && e.message); } }
  await db.batch([kvSet(db, 'a17back', R.length < 20 ? 'done' : R[R.length - 1].id)]);
}

/* a18: client only */
