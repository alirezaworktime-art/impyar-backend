/* start with parts */
async function startLabOrderParts(db, req) {
  const me = await getLabActor(db, req); if (!me.recep && !me.sup) return { ok: false, error: 'شروع کار با حساب پذیرش یا سرپرست لابراتوار است.' };
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const steps0 = await listLabSteps(db, l.id);
  if (!['new', 'recv', 'redo'].includes(l.st) && !(l.st === 'making' && !steps0.length)) return { ok: false, error: 'این سفارش در حال ساخت است یا بسته شده.' };
  const defs = await loadLabDefinitions(db), d = parse(l.data, {}) || {}, P = req.parts.slice(0, 8), parts = [], ops = [db.prepare('DELETE FROM lab_step WHERE lab=?').bind(l.id)];
  let idx = 0;
  for (let i = 0; i < P.length; i++) {
    const x = P[i] || {}, wt = defs.wts.find(w => w.id === Number(x.wt)); if (!wt) return { ok: false, error: `نوع کارِ بخش ${i + 1} را انتخاب کنید.` };
    const proc = defs.procs.find(p => p.id === Number(x.proc || wt.proc)); if (!proc || !proc.steps.length) return { ok: false, error: `برای بخش ${i + 1} پروسه تعریف نشده؛ پروسه را انتخاب کنید.` };
    const teeth = (Array.isArray(x.teeth) ? x.teeth : []).map(v => tcut(v, 4)).filter(isToothCode).slice(0, 32);
    const label = tcut(x.label, 40) || (teeth.length ? teeth.join(' ') : 'بخش ' + (i + 1)), p = 'p' + (i + 1);
    parts.push({ p, label, teeth, wtid: wt.id, wt: wt.name, proc: proc.id, procName: proc.name });
    proc.steps.forEach(s => { const dp = defs.depts.find(z => z.id === Number(s.d));
      ops.push(db.prepare('INSERT INTO lab_step (id,lab,idx,dept,dname,grp,st,part) VALUES (?,?,?,?,?,?,?,?)').bind(uuid(), l.id, idx++, Number(s.d), dp ? dp.name : '؟', Number(s.g) ? (i + 1) * 100 + Number(s.g) : 0, 'pend', p)); });
  }
  if (parts.length < 2) return { ok: false, error: 'برای سفارش چندبخشی دست‌کم دو بخش لازم است.' };
  if (Array.isArray(d.parts)) d.partsOld = (d.partsOld || []).concat(d.parts).slice(-16); d.parts = parts; d.wt = parts.map(p => p.wt).join(' + '); d.wtid = parts[0].wtid; d.proc = parts[0].proc; d.procName = parts.map(p => p.procName).join(' + ');
  d.renew = (Number(d.renew) || 0) + (steps0.length ? 1 : 0);
  if (req.box !== undefined) d.box = tcut(req.box, 20); if (req.prio !== undefined) d.prio = req.prio === 'urgent' ? 'urgent' : '';
  const note = tcut(req.note, 500), msg = 'دریافت و شروع کار چندبخشی: ' + parts.map(p => p.label + ' ← ' + p.wt).join(' · ');
  ops.push(db.prepare(`UPDATE labs SET st='making' WHERE id=?`).bind(l.id), bump(db)); await db.batch(ops);
  const o2 = []; await saveCurrentLabStep(db, Object.assign({}, l, { st: 'making' }), d, o2, { st: 'making', at: nowIso(), by: me.name, note: msg + (note ? ' — ' + note : ''), lab: 1 }); await db.batch(o2);
  try { await closeClinicScanStep(db, l.id); } catch (e) { }
  return { ok: true };
}
/* orders list with Hani filters */
const L6_STAT = { wait: "l.st IN ('new','recv')", doing: "l.st='making' AND COALESCE(json_extract(l.data,'$.cur.all'),0)=0", staffdone: "l.st='making' AND json_extract(l.data,'$.cur.all')=1", done: "l.st='ready'", deliv: "l.st='done'", redo: "l.st='redo'",
  cancelInv: "l.st='cancel' AND EXISTS (SELECT 1 FROM lab_inv i WHERE i.lab=l.id AND i.st<>'void')", cancelNo: "l.st='cancel' AND NOT EXISTS (SELECT 1 FROM lab_inv i WHERE i.lab=l.id AND i.st<>'void')",
  mrj: "json_extract(l.data,'$.mrj') IS NOT NULL" }; /* mrj: m25 returned orders */
async function listLabOrdersFiltered(db, req) {
  await backfillLabAccounts(db);
  const v = String(req.view || 'all'), W = [], B = [];
  const V = { all: '', active: "l.st IN ('recv','making')", renewed: "(l.st='redo' OR COALESCE(json_extract(l.data,'$.redo'),0)>0 OR COALESCE(json_extract(l.data,'$.renew'),0)>0 OR EXISTS (SELECT 1 FROM lab_ret r WHERE r.lab=l.id))", done: "l.st IN ('ready','done')", edited: "COALESCE(json_extract(l.data,'$.edits'),0)>0", fresh: "l.st IN ('new','redo')", cancel: "l.st='cancel'" };
  if (v === 'del') W.push("json_extract(l.data,'$.del') IS NOT NULL"); else { W.push("json_extract(l.data,'$.del') IS NULL"); if (V[v]) W.push(V[v]); }
  const IN = (col, vals) => { W.push(`${col} IN (${vals.map(() => '?').join(',')})`); B.push(...vals); };
  const q = normalizeLabQuery(req.q); if (q) { if (/^\d+$/.test(q)) { W.push('(l.no=? OR l.name LIKE ?)'); B.push(Number(q), '%' + q + '%'); } else { W.push("(l.name LIKE ? OR json_extract(l.data,'$.doc') LIKE ? OR json_extract(l.data,'$.clinic') LIKE ?)"); B.push('%' + q + '%', '%' + q + '%', '%' + q + '%'); } }
  const ac = toShortTextList(req.accts).concat(toShortTextList(req.acct)); if (ac.length) IN("json_extract(l.data,'$.acct')", ac);
  const docs = toShortTextList(req.docs); if (docs.length) IN("json_extract(l.data,'$.doc')", docs);
  const wts = toShortTextList(req.wts).concat(toShortTextList(req.wt)).map(Number).filter(Boolean); if (wts.length) { const qm = wts.map(() => '?').join(','); W.push(`(CAST(json_extract(l.data,'$.wtid') AS INTEGER) IN (${qm}) OR EXISTS (SELECT 1 FROM json_each(l.data,'$.parts') pp WHERE CAST(json_extract(pp.value,'$.wtid') AS INTEGER) IN (${qm})))`); B.push(...wts, ...wts); }
  const cols = toShortTextList(req.colors); if (cols.length) IN("json_extract(l.data,'$.shade')", cols);
  if (Number(req.dept)) { const dp = (await loadLabDefinitions(db)).depts.find(x => x.id === Number(req.dept)); W.push("l.st='making' AND (EXISTS (SELECT 1 FROM lab_step s WHERE s.lab=l.id AND s.dept=? AND s.st='acc') OR json_extract(l.data,'$.cur.d') LIKE ?)"); B.push(Number(req.dept), '%' + (dp ? dp.name : '#') + '%'); }
  const stf = toShortTextList(req.staff); if (stf.length) { const qm = stf.map(() => '?').join(','); W.push(`EXISTS (SELECT 1 FROM lab_step s WHERE s.lab=l.id AND (s.acc_by IN (${qm}) OR s.done_by IN (${qm})))`); B.push(...stf, ...stf); }
  if (req.name) { W.push('l.name LIKE ?'); B.push('%' + tcut(req.name, 60) + '%'); }
  if (normalizeLabQuery(req.no)) { W.push('l.no=?'); B.push(Number(normalizeLabQuery(req.no)) || -1); }
  if (normalizeLabQuery(req.box)) { W.push("CAST(json_extract(l.data,'$.box') AS TEXT)=?"); B.push(String(Number(normalizeLabQuery(req.box)) || normalizeLabQuery(req.box))); }
  if (normalizeLabQuery(req.file)) { W.push("json_extract(l.data,'$.file') LIKE ?"); B.push('%' + normalizeLabQuery(req.file) + '%'); }
  if (L6_STAT[req.stat]) W.push(L6_STAT[req.stat]); else if (req.st && LAB_ST.includes(req.st)) { W.push('l.st=?'); B.push(req.st); }
  const dcol = req.dm === 'end' ? "COALESCE(json_extract(l.data,'$.readyAt'), CASE WHEN l.st IN ('ready','done') THEN l.upd END)" : 'l.created';
  if (isDay(req.from)) { W.push(dcol + '>=?'); B.push(req.from + 'T00:00:00'); } if (isDay(req.to)) { W.push(dcol + '<?'); B.push(addDaysTo(req.to, 1) + 'T00:00:00'); }
  const lcol = '(SELECT MAX(done_at) FROM lab_step s WHERE s.lab=l.id)';
  if (isDay(req.lfrom)) { W.push(lcol + '>=?'); B.push(req.lfrom + 'T00:00:00'); } if (isDay(req.lto)) { W.push(lcol + '<?'); B.push(addDaysTo(req.lto, 1) + 'T00:00:00'); }
  const lim = Math.min(200, Number(req.limit) || 100), off = Math.max(0, Number(req.page || 0)) * lim;
  const base = `FROM labs l LEFT JOIN plans p ON p.id=l.plan LEFT JOIN lab_acct a ON a.id=json_extract(l.data,'$.acct') WHERE ${W.join(' AND ')}`;
  const rows = (await db.prepare(`SELECT l.*, p.data AS pdata, a.id AS acct_id, a.name AS acct_name, a.code AS acct_code, ${lcol} AS last_at,
    (SELECT id FROM lab_inv i WHERE i.lab=l.id AND i.st<>'void' ORDER BY no LIMIT 1) AS inv_id, (SELECT MIN(no) FROM lab_inv i WHERE i.lab=l.id AND i.st<>'void') AS inv_no, (SELECT SUM(total) FROM lab_inv i WHERE i.lab=l.id AND i.st<>'void') AS inv_total,
    (SELECT COUNT(*) FROM lab_inv i WHERE i.lab=l.id AND i.st<>'void' AND i.fac IS NOT NULL) AS inv_fac, (SELECT COUNT(*) FROM lab_file f WHERE f.lab=l.id AND f.del=0 AND f.done=1) AS nf ${base} ORDER BY l.created DESC LIMIT ? OFFSET ?`).bind(...B, lim, off).all()).results;
  const total = (await db.prepare(`SELECT COUNT(*) n ${base}`).bind(...B).first()).n;
  const ids = rows.map(r => r.id), st = {};
  if (ids.length) for (const s of (await db.prepare(`SELECT * FROM lab_step WHERE lab IN (${ids.map(() => '?').join(',')}) ORDER BY idx`).bind(...ids).all()).results) (st[s.lab] = st[s.lab] || []).push(s);
  const items = rows.map(r => { const x = buildLabOrderRow(r, st[r.id]), S = st[r.id] || [], ld = S.filter(s => s.done_at).sort((a, b) => a.done_at < b.done_at ? 1 : -1)[0];
    x.acctCode = r.acct_code || ''; x.lastAt = r.last_at || ''; x.lastDept = ld ? ld.dname : ''; if (x.inv) { x.inv.fac = r.inv_fac || 0; }
    if (x.data.parts && r.st === 'making') x.cur = x.data.parts.map(p => { const ss = S.filter(s => s.part === p.p), c = ss.filter(s => s.st === 'acc')[0] || ss.filter(s => s.st === 'pend' && isLabStepAvailable(S, s, 'making'))[0]; return p.label + ': ' + (c ? c.dname : 'تمام'); }).join(' · ');
    return x; });
  const r = { ok: true, items, total, page: Number(req.page || 0), lim };
  /* pk3: the notes addressed to the lab on the order cards */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) await attachLabNotes(db, r.items); } catch (e) { console.error('pk3 l6List', e && e.message); }
  /* m23: paused prosthesis → flag on the open orders */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const S = await loadPausedProsthesisMap(db); r.items.forEach(x => markPausedLabOrder(S, x)); } } catch (e) { console.error('m23 l6List', e && e.message); }
  return r;
}