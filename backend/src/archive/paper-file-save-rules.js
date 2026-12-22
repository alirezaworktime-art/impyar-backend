/* ---- m2 (owner 2026-11-10): paper files — All on X / overdenture lines keep their bases (teeth + brand/size per base) and the overdenture counts jaws; the file kind «کامل / فقط ایمپلنت / فقط پروتز» (data.arc.only, data.h.iOnly / pOnly) with the rules of the main form. */
const M2_AX = { aox: 1, ovd: 1 };
const M2_NO_I = { pros: 1, crw: 1, tmp: 1, esx: 1, dnt: 1 /* m43d */ };
const M2_NO_P = { ext: 1, ext2: 1, ext3: 1, imp: 1, gbr1: 1, gbr2: 1, gbr3: 1, gbr4: 1, sino1: 1, sino2: 1, sinc1: 1, sinc2: 1, alv1: 1, alv2: 1, alv3: 1, hard1: 1, hard2: 1, hard3: 1, tn1: 1, tn2: 1, tn3: 1, sgd: 1, sub: 1, vip: 1, ram: 1, unc: 1, fgg: 1, reimp: 1 };
/* m29: an «ifail» line (فیلد شدن ایمپلنت) costs nothing, keeps no ds / sut, and keeps «کاشت مجدد N ماه بعد» (rm, 1–24) */
function checkPaperFileLines(L,td) {
  const r = checkPaperFileLinesCore(L, td); if (r && !r.err && Array.isArray(L)) {
  r.lines.forEach((o, i) => { const x = L[i]; if (!x) return;
    /* «فیل اولیه»: the flag per tooth; the failed implants of a session can carry their own tariff (fp) */
    if ((o.k === 'imp' || o.k === 'sub' || o.k === 'reimp') && x.imp && typeof x.imp === 'object') { let nf = 0; o.teeth.forEach(t => { const m = x.imp[t]; if (m && m.f && o.imp[t]) { o.imp[t].f = 1; nf++; } });
      if (nf && x.fp !== undefined && x.fp !== null && x.fp !== '') { o.fp = a6Amt(x.fp); o.amt = (o.n - nf) * o.price + nf * o.fp; } }
    if (!M2_AX[o.k]) return;
    if (x.imp && typeof x.imp === 'object') o.imp = Object.fromEntries(o.teeth.map(t => { const m = x.imp[t]; return m && typeof m === 'object' ? [t, Object.assign({ b: tcut(m.b, 60), d: tcut(fxNum(m.d), 8), l: tcut(fxNum(m.l), 8) }, m.f ? { f: 1 } : {})] : null; }).filter(Boolean));
    if (o.k === 'ovd' && o.teeth.length) { const j = new Set(o.teeth.map(t => t.slice(0, 1))).size || 1; o.n = j; o.amt = o.n * o.price; } });
  }
  try { if (r && Array.isArray(r.lines) && Array.isArray(L)) r.lines.forEach((o, i) => { if (o.k !== 'ifail') return; const x = L[i] || {}; o.price = 0; o.amt = 0; delete o.ds; delete o.sut; const m = parseInt(fxNum(x.rm == null ? '' : x.rm), 10); if (m >= 1 && m <= 24) o.rm = m; }); } catch (e) { console.error('m29 lines', e && e.message); }
  return r;
}
/* m33 (owner, 2026-11-16): the «بیمار مشابه» answer names who was found (file no., last digits of mobile, entry date, what matched) so a namesake can be told apart */
async function savePaperFile(db, req, role) {
  const r = await savePaperFileWithFollowUps.apply(this, arguments);
  try { if (r && r.ok === false && r.ack === 'dup' && Array.isArray(r.dup) && r.dup.length) {
    const a = (req && req.arc) || {}, nn = normN(a.name), ph = a6Ph(a.phone), ni = String(a.nid || '').replace(/[^\d]/g, '');
    const parts = [];
    for (const d of r.dup.slice(0, 5)) { const o = await getRow(db, d.id); if (!o) continue; const x = parse(o.data, {}) || {}, h = x.h || {};
      const p = a6Ph(h.phone), n2 = String(o.nid || h.nid || '').replace(/[^\d]/g, ''), why = [];
      if (nn && normN(o.name) === nn) why.push('نام'); if (ph.length === 10 && p === ph) why.push('موبایل'); if (ni.length >= 8 && n2 === ni) why.push('کد ملی');
      const f = d.f || h.file || h.pfile || '', day = String(o.createdAt || '').slice(0, 10);
      parts.push([o.name || d.name || '', f ? 'پرونده ' + f : 'بدون شماره پرونده', p ? 'موبایل …' + p.slice(-4) : 'بدون موبایل', n2 ? 'کد ملی …' + n2.slice(-3) : '', day ? 'ثبت ' + day : '', why.length ? 'یکسان: ' + why.join(' و ') : ''].filter(Boolean).join('، ')); }
    if (parts.length) r.error = 'A6DUP|' + parts.join(' ؛ '); } } catch (e) { console.error('m33 dup', e && e.message); }
  return r;
}
/* m29 (owner, 2026-11-14): «فیلد شدن ایمپلنت» reimplant task (book / reimp) and the sub-stages «معاینه» / «پیگیری» (aexam / afup task, data.arc.sub); called only by savePaperFile */
const m29Tooth = t => (({ UR: '1', UL: '2', LL: '3', LR: '4' })[String(t).slice(0, 2)] || '') + String(t).slice(2);
const M29_SUB = { exam: ['aexam', 'معاینه'], fup: ['afup', 'پیگیری'] };
async function savePaperFileWithFollowUps(db, req, role) {
  const a = req && req.arc && typeof req.arc === 'object' ? req.arc : null; if (!a || !a.v6) return savePaperFileWithKind.apply(this, arguments);
  const td = tehranDay(), sub = a.open && M29_SUB[a.stage] ? String(a.stage) : '';
  const id0 = tcut(req.id, 80), o0 = id0 ? await getRow(db, id0) : null, d0 = o0 ? (parse(o0.data, {}) || {}) : {}, a0 = d0.arc || {}, sub0 = a0.sub && a0.sub.k ? a0.sub : null;
  let sdue = '';
  if (sub) { sdue = isDay(a.due) ? a.due : ''; if (!sdue) return { ok: false, error: 'تاریخ ' + M29_SUB[sub][1] + ' را درست بزنید.' };
    if (sdue < td && !(sub0 && sub0.k === sub && sub0.due === sdue)) return { ok: false, error: 'تاریخ ' + M29_SUB[sub][1] + ' نمی‌تواند گذشته باشد.' }; }
  const oldL = {}; (Array.isArray(a0.lines) ? a0.lines : []).forEach(l => { if (l && l.k === 'ifail') oldL[l.id] = l; });
  let req2 = req;
  if (sub) { const a2 = Object.assign({}, a); if (o0) { delete a2.open; delete a2.type; delete a2.stage; delete a2.due; } else { a2.open = false; a2.stage = ''; a2.due = ''; } req2 = Object.assign({}, req, { arc: a2 }); }
  const r = await savePaperFileWithKind.call(this, db, req2, role); if (!r || !r.ok || !r.id) return r;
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
}
/* the m2 base with the fix7d amount checks (m1 layer) in front; called only by savePaperFileWithFollowUps */
async function savePaperFileWithKind(db, req, role) {
  /* fix7d M7 (m1 layer): amounts are digits only */
  { const a = (req && req.arc) || {};
  const e = fx7AmtList(a.pays, 'پرداخت') || amountError(a.rem, 'مانده‌ی بدهی') || (Array.isArray(a.lines) ? a.lines.map(l => l && amountError(l.price, 'تعرفه')).find(Boolean) : '') || '';
  if (e) return { ok: false, error: e }; }
  const a = req && req.arc && typeof req.arc === 'object' ? req.arc : null, only = a && ['i', 'p'].includes(a.only) ? a.only : '';
  if (a && only && Array.isArray(a.lines)) { const N = only === 'i' ? M2_NO_I : M2_NO_P; const bad = a.lines.find(l => l && N[l.k]); /* «فقط پروتز»: the page sends no implant line for All on X / overdenture */
    if (bad) return { ok: false, error: (only === 'i' ? 'فقط ایمپلنت' : 'فقط پروتز') + ': درمان «' + bad.k + '» در این نوع درمان نیست.' }; }
  const r = await saveArchiveFileWithStock(db, req, role);
  if (r && r.ok && r.id && a) { try { const o = await getRow(db, r.id); if (o) { const d = parse(o.data, {}) || {}; d.arc = d.arc || {}; d.h = d.h || {};
    const was = d.arc.only || ''; d.arc.only = only; if (only === 'i') { d.h.iOnly = 1; delete d.h.pOnly; } else if (only === 'p') { d.h.pOnly = 1; delete d.h.iOnly; } else { delete d.h.iOnly; delete d.h.pOnly; }
    if (was !== only || only) await db.batch([db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(d), o.id), bump(db)]); } } catch (e) { console.error('m2 only', e && e.message); } }
  return r;
}

/* «فیل اولیه» in the implant sessions of a paper file (rs = fail, counted by the failure reports; the fixture still leaves the store) */
function paperFileSessionsFromLines(lines,now,hdoc) {
  const S = paperFileSessionsFromLinesCore(lines, now, hdoc);
  try { S.forEach(ses => { const day = String(ses.at || '').slice(0, 10), used = {};
    lines.filter(l => l.day === day && (l.k === 'imp' || l.k === 'sub' || l.k === 'reimp')).forEach(l => (l.teeth || []).forEach(t => { if (!((l.imp || {})[t] || {}).f) return;
      const k = Object.keys(ses.imp || {}).find(x => !used[x] && x.replace(/b+$/, '') === t); if (!k) return; used[k] = 1; ses.imp[k].rs = 'fail'; ses.imp[k].note = 'پرونده‌ی کاغذی — فیل اولیه'; })); }); } catch (e) { console.error('m2 fail', e && e.message); }
  return S;
}

/* m4: client only */
