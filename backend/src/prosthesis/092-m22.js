/* ---- m22 (owner, 2026-11-13): (1) implant «Root» = a fifth price group (rt), default 21,000,000; (2) «تحویل مجدد روکش نهایی» (prosthesis session + paper file) and «بستن هیلینگ مجدد» (paper file), each with an optional amount; (3) the prosthesis of a patient can be handed over to another doctor (prosAct op 'doc'); (4) a paper file never makes the patient a creditor from the earlier payments typed in it (the bill follows what the file says was paid); (5) lab ↔ prosthesis: cancelling the only order, «آماده» while the prosthesis is paused, sending a ready order back to «جدید», a second open order for the same step ---- */
try { M1_BR.rt = 'هزینه جراحی رووت'; M14_BR.rt = 'هزینه جراحی رووت'; } catch (e) { }
try { ARC6_K.heal2 = 1; A13_TY.deliv2 = 1; A13_TEETH.deliv2 = 1; M1_ARC.heal2 = 'بستن هیلینگ'; PK4_TY.deliv2 = 'تحویل مجدد روکش نهایی'; L5_W.deliv2 = 'تحویل مجدد روکش نهایی'; PK4_SVC.deliv2 = PK4_SVC.deliv; } catch (e) { console.error('m22 init', e && e.message); }
{ const _m = m1ArcSvcs; m1ArcSvcs = function (l) { if (l && l.k === 'pros' && l.ty === 'deliv2') return _m.call(this, Object.assign({}, l, { ty: 'deliv', redo: 1 })); return _m.apply(this, arguments); }; }
/* (2) second delivery of the final crown: a prosthesis session of its own kind; the stage does not move, nothing is asked from the payment gate */
{ const _p = prosSess; prosSess = async function (db, req) {
  if (!req || req.work !== 'deliv2') return _p.apply(this, arguments);
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const pr = parse(o.pros, null);
  if (!pr || !pr.stage) return { ok: false, error: 'برای این بیمار پرونده‌ی پروتز باز نشده است.' };
  const had = pr.stage === 'done' || (Array.isArray(pr.sess) && pr.sess.some(s => (s.ty || s.work) === 'deliv'));
  if (!had) return { ok: false, error: '«تحویل مجدد» بعد از اولین تحویل روکش ثبت می‌شود؛ برای بار اول «تحویل روکش» را بزنید.' };
  if (pr.stage === 'pause' || pr.stage === 'fail') return { ok: false, error: pr.stage === 'pause' ? 'درمان پروتز متوقف است؛ اول «ادامه‌ی درمان» را بزنید.' : 'شکست ایمپلنت ثبت شده است.' };
  let pt = pk4Pt(req.pt); if (!Object.keys(pt).length && pr.map) pt = pk4Pt(pr.map);
  if (!Object.keys(pt).length) return { ok: false, error: 'دندان‌های پایه / پونتیک این جلسه را بزنید.' };
  const now = nowIso(), by = tcut(req.by, 60) || 'پزشک', amt = pk4Num(req.amt), note = tcut(req.note, 500);
  const n = (Array.isArray(pr.sess) ? pr.sess : []).filter(s => s.ty === 'deliv2').length + 1;
  const s = { at: now, by, work: 'deliv2', ty: 'deliv2', result: '', note, pt, redo: 1, re2: 1, cem: '', amt, aid: tcut(req.aid, 60) };
  pr.sess = (Array.isArray(pr.sess) ? pr.sess : []).concat([s]).slice(-60); pr.lastSess = s;
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'جلسه‌ی پروتز: تحویل مجدد روکش نهایی (بار ' + pr2N(n + 1) + ') · ' + pk4Roles(pt) + (amt ? ' · مبلغ ' + amt : '') + (note ? ' · ' + note : '') }]).slice(-80);
  const ops = [db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)];
  if (s.aid) ops.push(db.prepare("UPDATE appts SET st='done' WHERE id=? AND plan=? AND st='set'").bind(s.aid, o.id));
  await db.batch(ops);
  return { ok: true, msg: '', stage: pr.stage, re2: n };
}; }
/* (3) hand the prosthesis over to another doctor */
{ const _a = prosAct; prosAct = async function (db, req) {
  if (!req || req.op !== 'doc') return _a.apply(this, arguments);
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const pr = parse(o.pros, null); if (!pr || !pr.stage) return { ok: false, error: 'برای این بیمار پرونده‌ی پروتز باز نشده است.' };
  const doc = tcut(String(req.doc || '').trim(), 80), why = tcut(String(req.note || '').trim(), 200), by = tcut(req.by, 60) || '';
  if (doc.length < 2) return { ok: false, error: 'پزشک تازه را انتخاب کنید.' };
  const h = (parse(o.data, {}) || {}).h || {}, from = (pr.pdoc && pr.pdoc.name) || h.doc || '';
  if (from === doc) return { ok: false, error: 'پروتز این بیمار همین حالا با «' + doc + '» است.' };
  if (why.length < 3) return { ok: false, error: 'دلیل واگذاری را بنویسید.' };
  const now = nowIso(); pr.pdoc = { name: doc, from, at: now, by, note: why };
  pr.pdocs = (Array.isArray(pr.pdocs) ? pr.pdocs : []).concat([pr.pdoc]).slice(-20);
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'واگذاری ادامه‌ی پروتز' + (from ? ' از «' + from + '»' : '') + ' به «' + doc + '» — ' + why }]).slice(-80);
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db)]);
  return { ok: true, pros: pr, evt: ['واگذاری پروتز به پزشک دیگر', (from ? from + ' ← ' : '') + doc + ' · ' + why] };
}; }
{ const _l = prosList; prosList = async function (db) {
  const r = await _l.apply(this, arguments);
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) { const { results } = await db.prepare("SELECT id, json_extract(pros,'$.pdoc.name') pd FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.pdoc.name') IS NOT NULL").all(); const M = {}; results.forEach(x => { M[x.id] = x.pd; }); r.items.forEach(x => { if (M[x.id]) { x.pdoc = M[x.id]; x.doc0 = x.doc; x.doc = M[x.id]; } }); } } catch (e) { console.error('m22 prosList', e && e.message); }
  return r;
}; }
/* (5) lab ↔ prosthesis */
const m22OpenLabs = async (db, plan) => (await db.prepare("SELECT id, st, no, data FROM labs WHERE plan=? AND st NOT IN ('done','cancel')").bind(plan).all()).results;
{ const _a2 = prosAct; prosAct = async function (db, req) { const r = await _a2.apply(this, arguments);
  try { if (r && r.ok && req && req.op === 'resume') { const o = await getRow(db, String(req.id || '')), pr = o ? parse(o.pros, null) : null;
    if (o && pr && (PR2_TEST.includes(pr.stage) || pr.stage === 'deliv') && (await m22OpenLabs(db, o.id)).some(l => l.st === 'ready') && !(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0").bind(o.id).first()))
      await db.batch([taskIns(db, o, 'labready', tehranDay(), 'کار لابراتوار آماده است|' + (PR2_AK[pr.stage] || 'tryin') + '|' + pr.stage), bump(db)]); } } catch (e) { console.error('m22 resume', e && e.message); }
  return r; }; }
