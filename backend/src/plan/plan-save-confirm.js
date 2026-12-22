async function save(db, rec, extra) { /* folded (step2 batch 13): base (saveCore) → fix6b → m18 → m50a */
  let r;
  { /* fix6b A4: version the form was opened with (data.updatedAt); the answer carries the saved version */
    const pre = await checkPlanVersion(db, rec);
    if (pre.err) r = pre.err;
    else { r = await saveCore(db, rec, extra); if (r && r.ok && !r.stale && rec && rec.data) r.ver = String(rec.data.updatedAt || ''); } }
  /* m18 (2): the doctor (or anyone) changes the treatments or the total of a confirmed plan before surgery → the consultant confirms it again */
  try { if (r && r.ok && !r.stale && !extra && r.status === 'modified') { const o = await getRow(db, r.id), d = o ? (parse(o.data, {}) || {}) : {};
    if (o && d.fx4chg && (!o.queue || o.queue === 'done') && !Number(o.surgN)) { await db.batch([db.prepare("UPDATE plans SET queue='consult', consultAt=? WHERE id=?").bind(nowIso(), o.id), bump(db)]); r.toConsult = 1; } } } catch (e) { }
  /* m50a (A): a plan saved with h.gen (or m50b h.rdoc) makes / closes the reception «gen» task */
  try { if (r && r.ok && !r.stale && rec && rec.id && rec.data && typeof rec.data === 'object' && rec.data.h) await syncGeneralDentistTask(db, String(rec.id), rec.data.h, rec.name); } catch (e) { console.error('m50a gen', e && e.message); }
  return r;
}
async function saveCore(db, rec, extra) { /* the base save; called only by save */
  if (!rec || !rec.data) return { ok: false, error: 'اطلاعات فرم نرسید.' };
  if (JSON.stringify(rec.data).length > 400000) return { ok: false, error: 'اطلاعات فرم بیش از حد بزرگ است.' };
  const now = nowIso();
  if (rec.data.updatedAt && String(rec.data.updatedAt) > new Date(Date.now() + 120000).toISOString()) rec.data.updatedAt = now;
  let o = rec.id ? await getRow(db, rec.id) : null;
  if (o) { const old0 = parse(o.data, {}); if (old0.updatedAt && rec.data.updatedAt && String(old0.updatedAt) > String(rec.data.updatedAt)) return { ok: true, id: o.id, status: o.status, stale: true }; }
  if (o) o.status = (o.status === 'confirmed' || o.status === 'modified') ? 'modified' : 'draft';
  else o = { id: tcut(rec.id, 60) || uuid(), createdAt: now, status: 'draft', edits: 0 };
  o.name = tcut(rec.name, 200); o.nid = tcut(rec.nid, 30); o.updatedAt = now;
  if (o.queue === 'waiting') o.queue = 'reviewing';
  rec.data.status = o.status;
  const old = parse(o.data, {});
  keepFileNumberAndArchive(old, rec.data); /* fx1 */
  { if (old.arc) rec.data.arc = old.arc; else delete rec.data.arc; if (old.parts) rec.data.parts = old.parts; else delete rec.data.parts; if (old.ctot != null) rec.data.ctot = old.ctot; else delete rec.data.ctot; rec.data.h = rec.data.h || {}; if (old.h && old.h.file) rec.data.h.file = old.h.file; else if (old.h) delete rec.data.h.file; } /* fx5: money split, paper debt and file number are written only by confirm / savePaperFileWithStock / savePatientFileNumber */
  if (o.status === 'modified') { const ch = ['s', 'sx', 's2', 'brand'].some(k => JSON.stringify(old[k] === undefined ? null : old[k]) !== JSON.stringify(rec.data[k] === undefined ? null : rec.data[k])) || (Number(rec.total) || 0) !== (Number(o.total) || 0); if (old.fx4chg) rec.data.fx4chg = old.fx4chg; else if (ch) rec.data.fx4chg = { at: now }; else delete rec.data.fx4chg; if (old.fx4c) rec.data.fx4c = old.fx4c; } /* fx4: a confirmed plan changed after the patient signed */
  if (!(old.updatedAt && rec.data.updatedAt && String(old.updatedAt) > String(rec.data.updatedAt))) { o.data = JSON.stringify(rec.data); o.total = Number(rec.total) || 0; }
  if (extra) extra(o, now);
  const ops = [putRow(db, o)];
  if (o.queue) ops.push(bump(db));
  await db.batch(ops);
  return { ok: true, id: o.id, status: o.status };
}
const toConsult = async (db, rec) => { const ex = rec && rec.id ? await getRow(db, String(rec.id)) : null; if (ex && ['surgery', 'surgdone', 'surgpart'].includes(ex.queue || '')) return { ok: false, error: 'این بیمار در مرحله‌ی جراحی است؛ ارسال دوباره به مشاور ممکن نیست. برای درمان تازه، طرح جدید بسازید.' }; return toConsult0(db, rec); };
const toConsult0 = (db, rec) => save(db, rec, (o, now) => { o.queue = 'consult'; o.consultAt = now; if (!o.queuedAt) o.queuedAt = now; });
async function confirm(db, req) { /* folded (step2 batch 13): base (confirmCore) → fix6b → fix7a → fix7e */
  { /* fix7e: the consultant confirms (again) a plan of a patient who is already in the surgery room — no surgery booking task / «surgery today» appointment */
    const rec = req && req.record, o = rec && rec.id ? await getRow(db, String(rec.id)) : null;
    if (o && o.queue === 'surgery' && req.next) req = Object.assign({}, req, { next: '' }); }
  /* fix7a A13: confirming the same plan twice (two tabs, double tap) is not an «edit» */
  const rec = req && req.record, o0 = rec && rec.id ? await getRow(db, String(rec.id)) : null;
  const d0 = o0 ? (parse(o0.data, {}) || {}) : null, was = fx7aConf(o0);
  let out;
  { /* fix6b A4 / A2 / A3: version check, confirmed with the one-split discount, earlier surgery difference set to zero */
    const pre = await checkPlanVersion(db, rec);
    if (pre.err) out = pre.err;
    else {
      if (rec && rec.data && typeof rec.data === 'object') rec.data.fx6b = 1; /* A2: confirmed with the one-split discount */
      const r = await confirmCore(db, req);
      if (r && r.ok && rec && rec.data) r.ver = String(rec.data.updatedAt || '');
      if (r && r.ok && pre.sgd === 'zero') await clearSurgeryDifference(db, r.id, req);
      out = r; } }
  if (out && out.ok && was && rec && rec.data) { try {
      const J = v => JSON.stringify(v === undefined ? null : v), same = ['s', 'sx', 's2', 'brand', 'pay'].every(k => J(d0[k]) === J(rec.data[k])) && (Number(o0.total) || 0) === (Number(rec.total) || 0);
      if (same) await db.prepare(`UPDATE plans SET edits=?, data=json_set(data,'$.edits',?) WHERE id=? AND json_valid(data)`).bind(Number(o0.edits) || 0, Number(o0.edits) || 0, o0.id).run();
    } catch (e) { console.error('fx7a confirm', e && e.message); } }
  return out;
}
async function confirmCore(db, req) { /* the base confirm; called only by confirm */
  const rec = req.record;
  if (!rec || !rec.data) return { ok: false, error: 'اطلاعات فرم نرسید.' };
  if (JSON.stringify(rec.data).length > 400000) return { ok: false, error: 'اطلاعات فرم بیش از حد بزرگ است.' };
  const now = nowIso();
  let o = rec.id ? await getRow(db, rec.id) : null;
  if (!o) o = { id: tcut(rec.id, 60) || uuid(), createdAt: now, edits: 0 };
  const was = o.status === 'confirmed' || o.status === 'modified';
  o.name = tcut(rec.name, 200); o.nid = tcut(rec.nid, 30); o.total = Number(rec.total) || 0; o.status = 'confirmed';
  if (['waiting', 'reviewing', 'consult', 'consulting', 'undecided', 'lost'].includes(o.queue)) { o.queue = 'done'; o.doneAt = now; o.doneDay = tehranDay(); }
  o.jalali = String(rec.jalali || '');
  o.fileName = String(req.fileName || '').replace(/[\/\\:*?"<>|]+/g, ' ').slice(0, 180);
  o.edits = was ? (Number(o.edits) || 0) + 1 : (Number(o.edits) || 0);
  o.updatedAt = now; o.emailStatus = ''; o.emailError = '';
  rec.data.status = 'confirmed'; rec.data.edits = o.edits;
  { const od = parse(o.data, {}) || {}; if (od.arc && od.h && od.h.arc && !od.fx4c) { rec.data.arc = Object.assign({}, od.arc, rec.data.arc || {}); if (rec.data.arc.vt == null) rec.data.arc.vt = (req._prev && Number(req._prev.total)) || 0; } /* fx4 */
    const pt = rec.data.parts; if (pt && typeof pt === 'object') { const S0 = Math.max(0, Number(pt.S) || 0), P0 = Math.max(0, Number(pt.P) || 0), T0 = Number(o.total) || 0; if (S0 + P0 > 0 && T0) { const s2 = Math.round(S0 * T0 / (S0 + P0)); rec.data.parts = { S: s2, P: T0 - s2 }; } else delete rec.data.parts; }
    rec.data.fx4c = 1; delete rec.data.fx4chg; rec.data.ctot = Number(o.total) || 0; { const od5 = parse(o.data, {}) || {}; if (o.data) { rec.data.h = rec.data.h || {}; if (od5.h && od5.h.file) rec.data.h.file = od5.h.file; else delete rec.data.h.file; } } }
  keepFileNumberAndArchive(parse(o.data, {}) || {}, rec.data); /* fx1 */
  o.data = JSON.stringify(rec.data);
  const ops = [putRow(db, o), bump(db), closeTasks(db, o.id, ['fol1', 'fol4', 'fol3'], 'طرح تأیید شد')];
  const nx0 = String(req.next || ''), hh = (rec.data && rec.data.h) || {}, PO = !!hh.pOnly, nx = PO ? '' : nx0;
  if (PO) { { const now4 = nowIso(), t4 = prosthesisTypeOfPlan(rec.data); ops.push(db.prepare(`UPDATE plans SET pros=? WHERE id=? AND (pros IS NULL OR pros='')`).bind(JSON.stringify({ stage: 'impr', at: now4, type: t4, pOnly: 1, log: [{ k: 'impr', at: now4, by: 'مشاور', note: 'فقط پروتز (ایمپلنت در جای دیگر)؛ طرح تأیید شد' }] }), o.id)); }
    if (nx0 === 'book' && !(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='impr' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'impr', tehranDay(), 'قالب‌گیری (فقط پروتز؛ طرح پذیرفته شد)'));
    if (nx0 === 'today' && !(await db.prepare(`SELECT id FROM appts WHERE plan=? AND kind='impr' AND day=? AND st='set'`).bind(o.id, tehranDay()).first())) ops.push(db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), o.id, o.name || '', tcut(hh.phone, 30), tehranDay(), '', 30, 'impr', tcut(hh.doc, 80), 'قالب‌گیری امروز (فقط پروتز)', 'set', '', nowIso(), 'مشاور', '')); }
  const hasBook = nx === 'book' && await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='book' AND done=0`).bind(o.id).first(); const hasToday = nx === 'today' && await db.prepare(`SELECT id FROM appts WHERE plan=? AND kind='surg' AND day=? AND st='set'`).bind(o.id, tehranDay()).first();
  if (nx === 'book' && !hasBook) ops.push(taskIns(db, o, 'book', tehranDay(), 'نوبت جراحی (بیمار طرح را پذیرفت)')); if (nx === 'today' && !hasToday) ops.push(db.prepare('INSERT INTO appts (id,plan,name,phone,day,time,dur,kind,doc,note,st,sms,created,by,task) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), o.id, o.name || '', tcut(hh.phone, 30), tehranDay(), '', 120, 'surg', tcut(hh.doc, 80), 'جراحی خارج نوبت', 'set', '', nowIso(), 'مشاور', ''));  const sg = String(req.sign || '');
  if (sg && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(sg) && sg.length < 300000) ops.push(db.prepare('UPDATE plans SET sign=? WHERE id=?').bind(sg, o.id));
  await db.batch(ops);
  return { ok: true, id: o.id, emailStatus: '', emailError: '' };
}
async function setPlanFileStatus(db, req) {
  const sets = [], args = [];
  [['fileId', 300], ['emailStatus', 20], ['emailError', 500]].forEach(([k, n]) => { if (req[k] !== undefined) { sets.push(k + '=?'); args.push(tcut(req[k], n)); } });
  if (req.emailStatus === 'sent') { sets.push('emailedAt=?'); args.push(nowIso()); }
  if (!sets.length) return { ok: true };
  await db.prepare(`UPDATE plans SET ${sets.join(', ')} WHERE id=?`).bind(...args, String(req.id || '')).run();
  return { ok: true };
}