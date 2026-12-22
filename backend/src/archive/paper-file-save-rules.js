/* ---- m2 (owner 2026-11-10): paper files — All on X / overdenture lines keep their bases (teeth + brand/size per base) and the overdenture counts jaws; the file kind «کامل / فقط ایمپلنت / فقط پروتز» (data.arc.only, data.h.iOnly / pOnly) with the rules of the main form. */
const M2_AX = { aox: 1, ovd: 1 };
const M2_NO_I = { pros: 1, crw: 1, tmp: 1, esx: 1, dnt: 1 /* m43d */ };
const M2_NO_P = { ext: 1, ext2: 1, ext3: 1, imp: 1, gbr1: 1, gbr2: 1, gbr3: 1, gbr4: 1, sino1: 1, sino2: 1, sinc1: 1, sinc2: 1, alv1: 1, alv2: 1, alv3: 1, hard1: 1, hard2: 1, hard3: 1, tn1: 1, tn2: 1, tn3: 1, sgd: 1, sub: 1, vip: 1, ram: 1, unc: 1, fgg: 1, reimp: 1 };
const formatFdiToothNumber = t => (({ UR: '1', UL: '2', LL: '3', LR: '4' })[String(t).slice(0, 2)] || '') + String(t).slice(2);
const M29_SUB = { exam: ['aexam', 'معاینه'], fup: ['afup', 'پیگیری'] };
/* the kind of a paper file: only = 'i' (implant only), 'p' (prosthesis only) or '' (complete) */
async function storePaperFileKind(db, id, only) {
  try { const o = await getRow(db, id); if (o) { const d = parse(o.data, {}) || {}; d.arc = d.arc || {}; d.h = d.h || {};
    const was = d.arc.only || ''; d.arc.only = only; if (only === 'i') { d.h.iOnly = 1; delete d.h.pOnly; } else if (only === 'p') { d.h.pOnly = 1; delete d.h.iOnly; } else { delete d.h.iOnly; delete d.h.pOnly; }
    if (was !== only || only) await db.batch([db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(d), o.id), bump(db)]); } } catch (e) { console.error('m2 only', e && e.message); }
}
/* saves a paper file: form checks → patient, payments, balance (writePaperFile) → stock → file kind → follow-up tasks:
   m29 (owner, 2026-11-14): the reimplant task of «فیلد شدن ایمپلنت» (book / reimp) and the sub-stages «معاینه» / «پیگیری» (aexam / afup task, data.arc.sub).
   Called only for the current form (req.arc.v6). */
async function savePaperFile(db, req, role) {
  const a = req.arc;
  const td = tehranDay(), sub = a.open && M29_SUB[a.stage] ? String(a.stage) : '';
  const id0 = tcut(req.id, 80), o0 = id0 ? await getRow(db, id0) : null, d0 = o0 ? (parse(o0.data, {}) || {}) : {}, a0 = d0.arc || {}, sub0 = a0.sub && a0.sub.k ? a0.sub : null;
  let sdue = '';
  if (sub) { sdue = isDay(a.due) ? a.due : ''; if (!sdue) return { ok: false, error: 'تاریخ ' + M29_SUB[sub][1] + ' را درست بزنید.' };
    if (sdue < td && !(sub0 && sub0.k === sub && sub0.due === sdue)) return { ok: false, error: 'تاریخ ' + M29_SUB[sub][1] + ' نمی‌تواند گذشته باشد.' }; }
  const oldL = {}; (Array.isArray(a0.lines) ? a0.lines : []).forEach(l => { if (l && l.k === 'ifail') oldL[l.id] = l; });
  /* a sub-stage is not a treatment stage: the form is written without it, and the task and arc.sub follow below */
  let form = a;
  if (sub) { form = Object.assign({}, a); if (o0) { delete form.open; delete form.type; delete form.stage; delete form.due; } else { form.open = false; form.stage = ''; form.due = ''; } }
  /* amounts are digits only */
  { const e = findAmountListError(a.pays, 'پرداخت') || amountError(a.rem, 'مانده‌ی بدهی') || (Array.isArray(a.lines) ? a.lines.map(l => l && amountError(l.price, 'تعرفه')).find(Boolean) : '') || '';
  if (e) return { ok: false, error: e }; }
  const only = ['i', 'p'].includes(a.only) ? a.only : '';
  if (only && Array.isArray(a.lines)) { const N = only === 'i' ? M2_NO_I : M2_NO_P; const bad = a.lines.find(l => l && N[l.k]); /* «فقط پروتز»: the page sends no implant line for All on X / overdenture */
    if (bad) return { ok: false, error: (only === 'i' ? 'فقط ایمپلنت' : 'فقط پروتز') + ': درمان «' + bad.k + '» در این نوع درمان نیست.' }; }
  const r = await writePaperFile(db, req, form, role); if (!r.ok || !r.id) return r;
  try { await syncPaperFileStock(db, r.id, req.by); } catch (e) { console.error('a17 arc6', e && e.message); }
  await storePaperFileKind(db, r.id, only);
  try { const o = await getRow(db, r.id); if (!o) return r; const d = parse(o.data, {}) || {}, arc = d.arc || (d.arc = {}), h = d.h || {}, who = tcut(req.by, 60) || '', now = nowIso(), ops = []; let ch = false;
    const shut = (tid, note) => db.prepare('UPDATE tasks SET done=1, doneAt=?, note=? WHERE id=? AND done=0').bind(now, note, String(tid));
    const seen = {};
    (Array.isArray(arc.lines) ? arc.lines : []).forEach(l => { if (!l || l.k !== 'ifail') return; seen[l.id] = 1; const ol = oldL[l.id];
      if (ol && Number(ol.rm || 0) === Number(l.rm || 0) && ol.day === l.day && (ol.teeth || []).join() === (l.teeth || []).join()) { if (ol.rmT) { l.rmT = ol.rmT; l.rmDue = ol.rmDue; ch = true; } return; }
      if (ol && ol.rmT) ops.push(shut(ol.rmT, 'جایگزین با ویرایش پرونده‌ی جا مانده'));
      if (l.rm) { let due = addMonths(l.rm, l.day); if (due < td) due = td; const tid = uuid();
        ops.push(db.prepare('INSERT INTO tasks (id,plan,name,phone,kind,due,done,doneAt,note,by,created,info) VALUES (?,?,?,?,?,?,0,\'\',?,?,?,?)').bind(tid, o.id, o.name || '', tcut(h.phone, 30), 'book', due, 'کاشت دوباره — دندان ' + (l.teeth || []).map(formatFdiToothNumber).join('، ') + ' · ' + toPersianDigits(l.rm) + ' ماه بعد از فیلد شدن (پرونده‌ی جا مانده)', who, now, 'reimp'));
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
}
