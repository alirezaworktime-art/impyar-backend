/* labStart: receive and start the work. Layers folded in run order (outer first): m40, m36; then labStartWithSheet (lab8 + runLabBillingOps) → labStartCore (the base). */
async function labStart(db, req) {
  /* m40 (owner, 2026-11-17): not for a plain lab employee when called directly (req._m40in marks a call made from inside an allowed step operation; the dispatcher removes that mark from every incoming request) */
  if (req && !req._m40in && await getPlainLabEmployee(db, req)) return M40_NO;
  /* m36 (owner, 2026-11-16): lab data migration first; after the start the referral moves on and the work type of the stage is remembered */
  await removeLabQcSteps(db);
  const l36 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String((req && req.lid) || '')).first();
  const r = await labStartWithSheet(db, req);
  if (r && r.ok) {
    try { const from = req.from !== undefined && req.from !== '' && req.from !== null && Number(req.from) >= 0, f = l36 ? (parse(l36.data, {}) || {}).for : '';
      if (!from && req.wt && f && !(Array.isArray(req.parts) && req.parts.length)) { const m = parse(await kvGet(db, 'm36:stwt'), {}) || {}; if (String(m[f]) !== String(Number(req.wt))) { m[f] = Number(req.wt); await db.batch([kvSet(db, 'm36:stwt', JSON.stringify(m))]); } }
      await advanceLabReferral(db, req.lid, { next: req.asg }); } catch (e) { console.error('m36 after start', e && e.message); }
  }
  return r;
}
/* the lab8 and runLabBillingOps layers of labStart (used only by labStart) */
async function labStartWithSheet(db, req) {
  /* lab8 (owner, 2026-11-04): the box is checked against the box list; start and box change go to «نظارت» */
  const l0 = await db.prepare('SELECT st, data FROM labs WHERE id=?').bind(String(req.lid || '')).first(), b0 = l0 ? String((parse(l0.data, {}) || {}).box || '') : '';
  if (req.box !== undefined && String(req.box).trim()) { try { req = Object.assign({}, req, { box: await checkLabBox(db, req.box) }); } catch (x) { return { ok: false, error: x.message }; } }
  /* runLabBillingOps, owner 2026-11-03: multi-part start; a full restart drops the old parts */
  await initLabInvoiceTables(db);
  let r;
  if (Array.isArray(req.parts) && req.parts.length) r = await startLabOrderParts(db, req);
  else {
    const all = !(req.from !== '' && req.from !== null && req.from !== undefined && Number(req.from) >= 0); r = await labStartCore(db, req);
    if (r && r.ok && all) { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); const d = l ? parse(l.data, {}) || {} : {}; if (d.parts) { d.partsOld = (d.partsOld || []).concat(d.parts).slice(-16); delete d.parts; await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } }
  }
  if (r && r.ok) { const l1 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(), d = parse(l1 && l1.data, {}) || {}, from = req.from !== undefined && req.from !== '' && req.from !== null && Number(req.from) >= 0;
    await addLabEvent(db, req, req.lid, 'start', { detail: (from ? 'شروع اصلاح از مرحله‌ی ' + (Number(req.from) + 1) : 'دریافت و شروع کار') + (d.wt ? ' · ' + d.wt : '') + (d.procName ? ' · پروسه ' + d.procName : '') });
    if (String(d.box || '') !== b0) await addLabEvent(db, req, req.lid, 'box', { detail: 'جعبه: ' + (b0 || '—') + ' ← ' + (d.box || '—') }); }
  return r;
}
/* the base start (used only by labStart) */
async function labStartCore(db, req) {
  const me = await getLabActor(db, req); if (!me.recep && !me.sup) return { ok: false, error: 'شروع کار با حساب پذیرش یا سرپرست لابراتوار است.' };
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const steps0 = await l2Steps(db, l.id);
  if (!['new', 'recv', 'redo'].includes(l.st) && !(l.st === 'making' && !steps0.length)) return { ok: false, error: 'این سفارش در حال ساخت است یا بسته شده.' };
  const defs = await loadLabDefinitions(db), d = parse(l.data, {}) || {};
  const wt = defs.wts.find(w => w.id === Number(req.wt)), from = steps0.length && Number.isInteger(Number(req.from)) && Number(req.from) >= 0 && req.from !== '' && req.from !== null ? Number(req.from) : -1;
  if (from < 0 && !wt) return { ok: false, error: 'نوع کار را انتخاب کنید.' };
  const proc = defs.procs.find(p => p.id === Number(req.proc || (wt && wt.proc)));
  if (from < 0 && (!proc || !proc.steps.length)) return { ok: false, error: 'برای این نوع کار پروسه تعریف نشده؛ پروسه را انتخاب کنید.' };
  if (from >= 0 && !steps0.some(s => s.idx === from)) return { ok: false, error: 'مرحله‌ی انتخاب‌شده پیدا نشد.' };
  let designer = null; if (req.designer) { const s = defs.staff.find(x => x.id === String(req.designer)); if (!s) return { ok: false, error: 'طراح پیدا نشد.' }; designer = { id: s.id, name: s.name }; }
  const ops = await buildLabSteps(db, l, proc, defs, from, designer);
  if (from < 0) { d.wt = wt.name; d.wtid = wt.id; d.proc = proc.id; d.procName = proc.name; if (designer) d.designer = designer; else delete d.designer; d.renew = (Number(d.renew) || 0) + (steps0.length ? 1 : 0); }
  else if (designer) { d.designer = designer; ops.push(db.prepare(`UPDATE lab_step SET asg=?, asg_name=? WHERE lab=? AND idx>=? AND (dname LIKE '%طراح%')`).bind(designer.id, designer.name, l.id, from)); }
  if (req.box !== undefined) d.box = tcut(req.box, 20);
  if (req.colors !== undefined) d.colors = (Array.isArray(req.colors) ? req.colors : []).map(c => tcut(c, 12)).filter(Boolean).slice(0, 6);
  if (req.prio !== undefined) d.prio = req.prio === 'urgent' ? 'urgent' : '';
  const now = nowIso(), note = tcut(req.note, 500);
  const fromS = from >= 0 ? steps0.find(s => s.idx === from) : null;
  const msg = from >= 0 ? 'شروع اصلاح از مرحله‌ی «' + fromS.dname + '»' : (steps0.length ? 'شروع دوباره (همه‌ی مراحل): ' : 'دریافت و شروع کار: ') + wt.name + (designer ? ' · طراح: ' + designer.name : '');
  ops.push(db.prepare(`UPDATE labs SET st='making' WHERE id=?`).bind(l.id), bump(db));
  await db.batch(ops);
  const ops2 = []; await saveCurrentLabStep(db, Object.assign({}, l, { st: 'making' }), d, ops2, { st: 'making', at: now, by: me.name, note: msg + (note ? ' — ' + note : ''), lab: 1 });
  await db.batch(ops2);
  await closeClinicScanStep(db, l.id);
  return { ok: true };
}