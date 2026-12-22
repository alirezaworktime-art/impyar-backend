/* perf1: FNV-1a hash of a role's queue */
const qHash = t => { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + t.length.toString(36); };
/* the work list of a role; { same: true } when the page already has this version (ver) or this content (qh). The built list is kept in Q_CACHE for 20 seconds per role, version and day */
async function queue(db, ver, role, qh) {
  /* fix7a: «جراحی خارج نوبت» of a past day that never reached the surgeon (closeMissedTodaySurgeries) */
  try { await closeMissedTodaySurgeries(db); } catch (e) { console.error('fx7a tick', e && e.message); }
  const v = (await kvGet(db, 'qver')) || '0', sv = (await kvGet(db, 'sver')) || '0';
  if (ver && String(ver) === v) return { ok: true, same: true, ver: v, sv };
  const td = tehranDay(), ck = role + '|' + v + '|' + td, hit = Q_CACHE.get(ck);
  let r;
  if (hit && Date.now() - hit.t < 20000) r = hit.r;
  else {
    r = await buildRoleQueue(db, v, sv, role, td);
    if (role === 'staff' || role === 'surgery') { try { r.pref = await listProsthesisReferrals(db, td); } catch (e) { r.pref = []; } }
    if (role === 'staff') { try { r.psess = await listTodayProsthesisSessions(db, td); } catch (e) { r.psess = []; } }
    r.qh = qHash(JSON.stringify(r)); /* perf1 */
    if (Q_CACHE.size > 30) Q_CACHE.clear();
    Q_CACHE.set(ck, { t: Date.now(), r });
  }
  if (qh && r.qh === qh) return { ok: true, same: true, ver: v, sv, qh };
  /* fix6a: «سفارش لاب ثبت نشده» list (staff f6no, surgery labNeed) */
  if (r && r.ok !== false && !r.same && (role === 'staff' || role === 'surgery')) { try { const L = await listProsthesisWithoutLabOrder(db); if (role === 'surgery') r.labNeed = L.map(x => { const y = Object.assign({}, x); delete y.phone; return y; }); else r.f6no = L; } catch (e) { console.error('fix6a noOrd', e && e.message); } }
  /* fix6b A4: every plan the client opens carries its version */
  try { if (r && Array.isArray(r.items)) r.items.forEach(it => tagPlanDataVersion(it.data)); } catch (e) { }
  try { /* R8: the consultant's note when the plan came back to the plan doctor */
    if (r && Array.isArray(r.items) && ['doctor', 'staff', 'manager'].includes(role)) { const ids = r.items.filter(x => x.queue === 'waiting' || x.queue === 'reviewing').map(x => x.id);
      if (ids.length) { const b = await db.prepare(`SELECT id, json_extract(data,'$.fx7back.note') n, json_extract(data,'$.fx7back.by') w FROM plans WHERE id IN (${ids.map(() => '?').join(',')}) AND json_valid(data) AND json_extract(data,'$.fx7back.at')=queuedAt`).bind(...ids).all();
        const m = {}; b.results.forEach(x => m[x.id] = (x.n || '') + (x.w ? ' (' + x.w + ')' : '')); r.items.forEach(x => { if (m[x.id]) x.back = m[x.id]; else delete x.back; }); } }
  } catch (e) { console.error('fx7a back', e && e.message); }
  return r;
}
const Q_CACHE = new Map(), S_CACHE = { t: 0, r: null };
async function buildRoleQueue(db, v, sv, role, td) {
  /* m53a (owner, 2026-11-18): the flow-gap tick (refreshPatientFlowTasks) runs at most once a minute when reception loads its queue */
  if (role === 'staff' && Date.now() - M53_T > 60000) { M53_T = Date.now(); try { await refreshPatientFlowTasks(db); } catch (e) { console.error('m53a tick', e && e.message); } }
  const want = ROLE_Q[role] || [];
  let sql = `SELECT * FROM plans WHERE queue IN (${want.map(() => '?').join(',')})`, args = want.slice();
  if (role === 'staff' || role === 'manager') { sql += ` OR (queue='done' AND doneDay=?)`; args.push(td); }
  if (role === 'consultant') sql += ` OR settle='pending'`;
  // surgery assistant also sees every approved plan whose surgery has not started yet, to start it directly
  if (role === 'staff' || role === 'manager') { sql += ` OR (queue IN ('surgdone','surgpart') AND json_valid(surg) AND json_extract(surg,'$.lastDay')>=? AND json_extract(surg,'$.dis') IS NULL)`; args.push('2026-10-18'); /* m45b: no 60-day limit */
    /* perf2 */ sql = `SELECT * FROM plans WHERE rowid IN (SELECT rowid FROM plans WHERE queue IN (${want.map(() => '?').join(',')})) UNION ALL SELECT * FROM plans WHERE queue='done' AND doneDay=? UNION ALL SELECT * FROM plans WHERE queue IN ('surgdone','surgpart') AND json_valid(surg) AND (json_extract(surg,'$.dis') IS NULL)=1 AND json_extract(surg,'$.lastDay')>=?`; }
  const { results } = await db.prepare(sql).bind(...args).all();
  const items = results.map(o => {
    const d = parse(o.data, {}), h = d.h || {};
    const it = { id: o.id, name: o.name, nid: o.nid, fno: h.file ? String(h.file) : '', phone: h.phone || '', age: h.age || '', date: h.date || '', asst: h.asst || '', city: h.city || '', ref: h.ref || '', pOnly: h.pOnly ? 1 : 0, iOnly: h.iOnly ? 1 : 0, oOnly: h.oOnly ? 1 : 0, note: d.note || '', med: d.med || null,
      status: o.status, queue: o.queue, queuedAt: o.queuedAt || '', doneAt: o.doneAt || '', consultAt: o.consultAt || '',
      jalali: o.jalali, emailStatus: o.emailStatus, pdfName: o.fileName, edits: Number(o.edits) || 0,
      surgAt: o.surgAt || '', surgN: Number(o.surgN) || 0, settle: o.settle || '' };
    if (role === 'surgery') it.data = d;
    if (role === 'staff' && (o.queue === 'surgdone' || o.queue === 'surgpart')) { const g = parse(o.surg, {}) || {}; it.sg = { lastDay: g.lastDay || '', dis: g.dis || null, rxAt: '' }; }
    else if (role !== 'staff' && role !== 'manager' && o.queue !== 'done') it.data = d;
    if (role === 'manager') { it.phone = ''; it.nid = ''; }
    if (it.data && (role === 'surgery' || role === 'doctor')) it.data = hideMoney(it.data, role);
    if ((role === 'surgery' && !it.wait) || o.settle === 'pending') it.surg = parse(o.surg, null);
    return it;
  });
  const extra = {};
  if (role === 'staff') { const ids = items.filter(x => x.sg).map(x => x.id); if (ids.length) { const rx = await db.prepare(`SELECT plan, MAX(at) at FROM rxlog WHERE plan IN (${ids.map(() => '?').join(',')}) GROUP BY plan`).bind(...ids).all(); const m = {}; rx.results.forEach(r => m[r.plan] = r.at); items.forEach(x => { if (x.sg) x.sg.rxAt = m[x.id] || ''; }); } }
  if (role === 'staff' || role === 'consultant') {
    const t = await db.prepare(`SELECT id, plan, name, phone, kind, due, done, doneAt, note, info FROM tasks WHERE (done=0 AND due<=?) OR doneAt>=? ORDER BY due`).bind(addDays(60), new Date(Date.now() - 864e5).toISOString()).all();
    extra.tasks = t.results.filter(x => role === 'consultant' ? CONS_KINDS[x.kind] : true);
  }
  if (role === 'staff' || role === 'surgery' || role === 'manager') {
    const a = await db.prepare(`SELECT * FROM appts WHERE day>=? AND day<=? AND st<>'cancel' ORDER BY day, time`).bind(td, addDays(1)).all();
    if (role === 'manager') a.results.forEach(x => { x.phone = ''; });
    extra.appts = role === 'surgery' ? a.results.filter(x => x.day === td && x.kind !== 'visit' && x.kind !== 'other' && isApptForSurgeryRole(x)) : a.results;
  }
  if (role === 'consultant') {
    const c = await db.prepare(`SELECT id, plan, name, kind, part, amount, due, no, bank, st FROM pays WHERE kind='chq' AND st IN ('wait','bounce') AND due<=? ORDER BY due`).bind(addDays(7)).all();
    extra.chq = c.results;
    extra.rfd = (await db.prepare(`SELECT id, plan, name, amount, note, at, by FROM refunds WHERE st='open' ORDER BY at`).all()).results;
    const u = await db.prepare(`SELECT id, name, data, lost, total FROM plans WHERE queue='undecided'`).all();
    extra.und = u.results.map(o => ({ id: o.id, name: o.name, phone: (parse(o.data, {}).h || {}).phone || '', lost: parse(o.lost, {}), total: Number(o.total) || 0 }));
  }
  if (role === 'staff' || role === 'consultant') {
    const ik = await db.prepare(`SELECT tok, name, phone, data, filledAt, created, st FROM intake WHERE st IN ('new','filled') AND exp > ? ORDER BY created DESC LIMIT 200`).bind(nowIso()).all();
    extra.intake = ik.results.map(x => ({ tok: x.tok, st: x.st, name: x.name || '', phone: x.phone || '', at: x.filledAt || x.created, p: x.st === 'filled' ? (parse(x.data, {}).p || null) : null }));
  }
  if (role === 'surgery') {
    const ln = await db.prepare(`SELECT id, name, pros FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.stage')='lab' AND COALESCE(queue,'') NOT IN ('lost')`).all();
    const ol = new Set((await db.prepare(`SELECT DISTINCT plan FROM labs WHERE st NOT IN ('done','cancel')`).all()).results.map(x => x.plan));
    extra.labNeed = ln.results.filter(o => !ol.has(o.id)).map(o => { const pr = parse(o.pros, {}) || {}; return { id: o.id, name: o.name, days: pr.at ? Math.floor((Date.now() - Date.parse(pr.at)) / 864e5) : 0, after: pr.after || '', redo: pr.after && pr.redo ? (pr.redo[pr.after] || 0) : 0, repair: pr.repair ? 1 : 0, type: getProsthesisType(pr) }; });
    extra.prosDec = await listProsthesisDecisions(db, td);
  }
  if (role === 'staff') {
    try { extra.fnext = await nextFreeFileNumber(db); } catch (e) { extra.fnext = ''; } /* fx1 */
    extra.past = (await db.prepare(`SELECT * FROM appts WHERE st='set' AND day<? AND day>=? AND time<>'' ORDER BY day, time`).bind(td, addDays(-30)).all()).results;
    extra.pidle = await listProsthesisNeedingAppt(db, td);
    extra.labLate = (await db.prepare(`SELECT l.id, l.plan, l.name, l.st, l.due FROM labs l LEFT JOIN plans p ON p.id=l.plan WHERE l.st IN ('new','recv','making','redo') AND l.due<>'' AND l.due<? AND NOT (p.pros IS NOT NULL AND json_valid(p.pros) AND COALESCE(json_extract(p.pros,'$.stage'),'') IN ('pause','fail')) ORDER BY l.due`).bind(td).all()).results;
    const sa = (extra.appts || []).filter(a => a.plan && SURG_AK.includes(a.kind) && a.st === 'set'); const sids = [...new Set(sa.map(a => a.plan))];
    if (sids.length) { const q = sids.map(() => '?').join(','); const [sg, pc] = await db.batch([db.prepare(`SELECT id, sign FROM plans WHERE id IN (${q})`).bind(...sids), db.prepare(`SELECT plan, COUNT(*) n FROM pays WHERE plan IN (${q}) AND st<>'del' GROUP BY plan`).bind(...sids)]);
      const S = {}; sg.results.forEach(x => S[x.id] = !!x.sign); const P = {}; pc.results.forEach(x => P[x.plan] = x.n); sa.forEach(a => { if (!S[a.plan]) a.nosign = 1; if (!P[a.plan]) a.nopay = 1; }); }
    const s = await db.prepare(`SELECT id, name, data, surg FROM plans WHERE settle='pending'`).all();
    extra.settle = s.results.map(o => { const sg = parse(o.surg, {}) || {}; return { id: o.id, name: o.name, phone: (parse(o.data, {}).h || {}).phone || '', diff: (Number(sg.diff) || 0) - (Number(sg.settledDiff) || 0), at: sg.finishedAt || '' }; });
  }
  const key = role === 'consultant' ? (x => x.consultAt || x.queuedAt) : role === 'surgery' ? (x => x.surgAt || x.queuedAt) : (x => x.queuedAt);
  items.sort((a, b) => key(a) < key(b) ? -1 : 1);
  const r = Object.assign({ ok: true, ver: v, sv, items }, extra);
  /* fix7b R10: automatic appointments without an hour whose day passed are listed with the unresolved past visits */
  if (role === 'staff' && r && Array.isArray(r.past)) { try { const add = (await db.prepare("SELECT * FROM appts WHERE st='set' AND day<? AND day>=? AND COALESCE(time,'')='' ORDER BY day LIMIT 300").bind(td, addDays(-30)).all()).results; const have = new Set(r.past.map(a => a.id)); r.past = r.past.concat(add.filter(a => !have.has(a.id))); } catch (e) { console.error('fix7b past', e && e.message); } }
  /* ---- pl9: reception sees who still owes the surgery part (deposit only) on the booking list and the surgery appointment ---- */
  if (role === 'staff' && r && r.ok) { try {
    const T = (Array.isArray(r.tasks) ? r.tasks : []).filter(t => t && t.kind === 'book' && !Number(t.done) && t.plan);
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && a.kind === 'surg' && a.st === 'set' && a.day >= td);
    const ids = [...new Set(T.map(t => t.plan).concat(A.map(a => a.plan)))].slice(0, 150), M = {};
    for (const id of ids) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const s = await agreedPaymentShortage(db, o, 'surg'); if (s > 0) M[id] = s; }
    T.forEach(t => { if (M[t.plan]) t.owe = M[t.plan]; }); A.forEach(a => { if (M[a.plan]) a.owe = M[a.plan]; });
  } catch (e) { console.error('pl9 owe', e && e.message); } }
  /* pl10: reception: the remaining 30 % (opt 3) shows on the impression appointment */
  if (role === 'staff' && r && r.ok) { try {
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && a.kind === 'impr' && a.st === 'set' && a.day >= td);
    const M = {}; for (const id of [...new Set(A.map(a => a.plan))].slice(0, 100)) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const d = parse(o.data, {}) || {}; if (!isThirdPaymentOption(d)) continue; const s = await paymentShortageForStep(db, o, 'deliv'); if (s > 0) M[id] = s; }
    A.forEach(a => { if (M[a.plan]) a.owe = M[a.plan]; });
  } catch (e) { console.error('pl10 owe', e && e.message); } }
  /* ---- m10 (owner, 2026-11-11): reception sees what is left of the prosthesis part on try-in / delivery appointments ---- */
  if (role === 'staff' && r && r.ok) { try {
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && ['tryin', 'rscr', 'rabt', 'deliv'].includes(a.kind) && a.st === 'set' && a.day >= td && !a.owe);
    const M = {}; for (const id of [...new Set(A.map(a => a.plan))].slice(0, 100)) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const s = await paymentShortageForStep(db, o, 'deliv'); if (s > 0) M[id] = s; }
    A.forEach(a => { if (M[a.plan]) { a.owe = M[a.plan]; a.oweP = 1; } });
  } catch (e) { console.error('m10 owe', e && e.message); } }
  /* ---- m12 (owner, 2026-11-11): cheques saved with a total different from what was left are marked «(مغایرت)»; the patient card shows it until the file is settled ---- */
  if (r && r.ok && Array.isArray(r.items) && ['staff', 'manager', 'consultant', 'accountant'].includes(role)) { try {
    const pl = []; r.items.forEach(x => pl.push(x.id)); Object.values(r).forEach(v => { if (Array.isArray(v) && v !== r.items) v.slice(0, 600).forEach(x => { if (x && typeof x === 'object' && typeof x.plan === 'string') pl.push(x.plan); }); });
    const ids = [...new Set(pl.filter(Boolean))], hit = new Set();
    for (let i = 0; i < ids.length; i += 90) { const c = ids.slice(i, i + 90); const q = await db.prepare(`SELECT DISTINCT plan FROM pays WHERE st<>'del' AND note LIKE '%(مغایرت)%' AND plan IN (${c.map(() => '?').join(',')})`).bind(...c).all(); (q.results || []).forEach(x => hit.add(x.plan)); }
    const M = {}; for (const id of [...hit].slice(0, 80)) { const o = await getRow(db, id); if (!o) continue; const b = await getPatientBalance(db, o); const rest = Math.round(Number(b.rest) || 0); if (Math.abs(rest) >= 1000) M[id] = rest; }
    r.items.forEach(x => { if (M[x.id]) x.m12 = M[x.id]; }); r.m12 = M;
  } catch (e) { console.error('m12 diff', e && e.message); } }
  /* m50a (B): a patient waiting for discharge carries «owe» = what the discharge gate still asks for */
  if (role === 'staff' && r && r.ok && Array.isArray(r.items)) { try {
    const L = r.items.filter(x => x && x.sg && x.sg.lastDay && !x.sg.dis).slice(0, 60);
    for (const it of L) { const o = await getRow(db, it.id); if (!o) continue; const s = await paymentShortageForStep(db, o, 'dis'); if (s > 0) it.owe = s; }
  } catch (e) { console.error('m50a owe', e && e.message); } }
  /* m54a: closed files leave the lists (cards of patients who are in a queue again stay) */
  try { if (r && r.ok) { const CL = await loadClosedFileList(db); if (CL.length) { const S = new Set(CL);
    for (const k of Object.keys(r)) { const L = r[k]; if (!Array.isArray(L) || !L.length || typeof L[0] !== 'object' || !L[0]) continue;
      r[k] = L.filter(x => !x || !(k === 'items' ? (S.has(x.id) && !M54_ACT.includes(x.queue || '')) : (S.has(x.plan) || (x.plan === undefined && S.has(x.id))))); } } } } catch (e) { console.error('m54a closed', e && e.message); }
  /* ---------- m54b (owner, 2026-11-18): patients whose surgery cost difference waits for settlement belong to reception's cartable, not the consultant's:
     the consultant's queue no longer carries them (unless the patient is in the consultant's own queue for a plan). Reception already has the list
     «تسویه‌ی اختلاف جراحی» and the full settlement form (m50a). ---------- */
  try { if (role === 'consultant' && r && r.ok && Array.isArray(r.items)) r.items = r.items.filter(x => !(x && x.settle === 'pending' && x.queue !== 'consult' && x.queue !== 'consulting')); } catch (e) { console.error('m54b', e && e.message); }
  return r;
}