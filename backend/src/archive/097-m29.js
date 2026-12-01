/* ---- m29 (owner, 2026-11-14): paper files («پرونده‌ی جا مانده») — (1) treatment «فیلد شدن ایمپلنت» (kind 'ifail': date, doctor, teeth, free) with «کاشت مجدد N ماه بعد»:
   a reception task (book / reimp) on that date; (2) sub-stages «معاینه» and «پیگیری» as the patient's next step: a dated reception task (aexam / afup), the main
   treatment stage (plans.pros) is not touched; stored as data.arc.sub ---- */
try { ARC6_K.ifail = 1; if (typeof M1_ARC === 'object' && M1_ARC) M1_ARC.ifail = 'فیلد شدن ایمپلنت'; } catch (e) { }
const m29Tooth = t => (({ UR: '1', UL: '2', LL: '3', LR: '4' })[String(t).slice(0, 2)] || '') + String(t).slice(2);
const M29_SUB = { exam: ['aexam', 'معاینه'], fup: ['afup', 'پیگیری'] };
{ const _l = a6Lines; a6Lines = function (L, td) { const r = _l.apply(this, arguments);
  try { if (r && Array.isArray(r.lines) && Array.isArray(L)) r.lines.forEach((o, i) => { if (o.k !== 'ifail') return; const x = L[i] || {}; o.price = 0; o.amt = 0; delete o.ds; delete o.sut; const m = parseInt(fxNum(x.rm == null ? '' : x.rm), 10); if (m >= 1 && m <= 24) o.rm = m; }); } catch (e) { console.error('m29 lines', e && e.message); }
  return r; }; }
{ const _s = arc6Save; arc6Save = async function (db, req, role) {
  const a = req && req.arc && typeof req.arc === 'object' ? req.arc : null; if (!a || !a.v6) return _s.apply(this, arguments);
  const td = tehranDay(), sub = a.open && M29_SUB[a.stage] ? String(a.stage) : '';
  const id0 = tcut(req.id, 80), o0 = id0 ? await getRow(db, id0) : null, d0 = o0 ? (parse(o0.data, {}) || {}) : {}, a0 = d0.arc || {}, sub0 = a0.sub && a0.sub.k ? a0.sub : null;
  let sdue = '';
  if (sub) { sdue = isDay(a.due) ? a.due : ''; if (!sdue) return { ok: false, error: 'تاریخ ' + M29_SUB[sub][1] + ' را درست بزنید.' };
    if (sdue < td && !(sub0 && sub0.k === sub && sub0.due === sdue)) return { ok: false, error: 'تاریخ ' + M29_SUB[sub][1] + ' نمی‌تواند گذشته باشد.' }; }
  const oldL = {}; (Array.isArray(a0.lines) ? a0.lines : []).forEach(l => { if (l && l.k === 'ifail') oldL[l.id] = l; });
  let req2 = req;
  if (sub) { const a2 = Object.assign({}, a); if (o0) { delete a2.open; delete a2.type; delete a2.stage; delete a2.due; } else { a2.open = false; a2.stage = ''; a2.due = ''; } req2 = Object.assign({}, req, { arc: a2 }); }
  const r = await _s.call(this, db, req2, role); if (!r || !r.ok || !r.id) return r;
  try { const o = await getRow(db, r.id); if (!o) return r; const d = parse(o.data, {}) || {}, arc = d.arc || (d.arc = {}), h = d.h || {}, who = tcut(req.by, 60) || '', now = nowIso(), ops = []; let ch = false;
    const shut = (tid, note) => db.prepare('UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=? AND done=0').bind(now, note, String(tid));
    const seen = {};
    (Array.isArray(arc.lines) ? arc.lines : []).forEach(l => { if (!l || l.k !== 'ifail') return; seen[l.id] = 1; const ol = oldL[l.id];
      if (ol && Number(ol.rm || 0) === Number(l.rm || 0) && ol.day === l.day && (ol.teeth || []).join() === (l.teeth || []).join()) { if (ol.rmT) { l.rmT = ol.rmT; l.rmDue = ol.rmDue; ch = true; } return; }
      if (ol && ol.rmT) ops.push(shut(ol.rmT, 'جایگزین با ویرایش پرونده‌ی جا مانده'));
      if (l.rm) { let due = addMonths(l.rm, l.day); if (due < td) due = td; const tid = uuid();
        ops.push(db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',?,?,?,?)').bind(tid, o.id, o.name || '', tcut(h.phone, 30), 'book', due, 'کاشت دوباره — دندان ' + (l.teeth || []).map(m29Tooth).join('، ') + ' · ' + pr2N(l.rm) + ' ماه بعد از فیلد شدن (پرونده‌ی جا مانده)', who, now, 'reimp'));
        l.rmT = tid; l.rmDue = due; ch = true; } });
    Object.values(oldL).forEach(ol => { if (!seen[ol.id] && ol.rmT) ops.push(shut(ol.rmT, 'ردیف «فیلد شدن ایمپلنت» از پرونده حذف شد')); });
    if (sub) { const same = sub0 && sub0.k === sub && sub0.due === sdue;
      if (!same) { ops.push(closeTasks(db, o.id, ['aexam', 'afup'], 'جایگزین با ویرایش پرونده‌ی جا مانده')); ops.push(taskIns(db, { id: o.id, name: o.name }, M29_SUB[sub][0], sdue, 'پرونده‌ی جا مانده', h.phone)); }
      arc.sub = same ? sub0 : { k: sub, due: sdue, at: now, by: who }; ch = true; }
    else if (sub0) { if (a.open === undefined) { arc.sub = sub0; ch = true; } else { ops.push(closeTasks(db, o.id, ['aexam', 'afup'], 'مرحله‌ی بعدی بیمار در پرونده‌ی جا مانده عوض شد')); } }
    if (ch) ops.unshift(db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(d), o.id));
    if (ops.length) { ops.push(bump(db)); await db.batch(ops); }
  } catch (e) { console.error('m29 arc6Save', e && e.message); }
  return r;
}; }
