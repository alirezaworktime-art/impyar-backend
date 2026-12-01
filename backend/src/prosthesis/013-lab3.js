/* ---------- lab3: departments without active staff are open to every lab login; clinic scan step closes itself ---------- */
async function l3Free(db) { const D = await l2Defs(db), cov = new Set(); D.staff.filter(s => s.active).forEach(s => (s.depts || []).forEach(x => cov.add(Number(x)))); return D.depts.filter(d => !cov.has(d.id)).map(d => d.id); }
const L3_SCAN = /اسکن\s*(کلینیک|کیلینیک|دهانی)/;
async function l2AutoScan(db, lid) {
  try {
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(lid || '')).first(); if (!l || l.st !== 'making') return;
    const steps = await l2Steps(db, l.id), d = parse(l.data, {}) || {};
    const S = steps.filter(s => s.st === 'pend' && L3_SCAN.test(String(s.dname || '')) && l2Avail(steps, s, 'making')); if (!S.length) return;
    const f = await db.prepare(`SELECT by FROM lab_file WHERE lab=? AND del=0 AND done=1 AND role<>'lab' ORDER BY at LIMIT 1`).bind(l.id).first();
    if (d.meth !== 'scan' && !f) return;
    const now = nowIso(), who = tcut(d.doc || (f && f.by) || 'کلینیک', 60), ops = S.map(s => db.prepare(`UPDATE lab_step SET st='done', done_by='clinic', done_name=?, done_at=?, acc_by='clinic', acc_name=?, acc_at=?, note=? WHERE id=? AND st='pend'`).bind(who, now, who, now, f ? 'فایل اسکن از کلینیک رسید' : 'قالب‌گیری با اسکن دیجیتال در کلینیک', s.id));
    await db.batch(ops); const o2 = []; await l2SaveCur(db, l, d, o2, { st: '', at: now, by: who, note: 'مرحله‌ی «' + S.map(s => s.dname).join('، ') + '» خودکار انجام شد (اسکن کلینیک)', lab: 0 }); o2.push(bump(db)); await db.batch(o2);
  } catch (e) { console.error('l2AutoScan', e && e.message); }
}
const l3Since = (steps, s, l) => steps.filter(x => x.idx < s.idx && (x.part || '') === (s.part || '') && x.done_at && !(x.grp && x.grp === s.grp)).map(x => x.done_at).sort().pop() || l.created;

/* ---------- psess: prosthesis session by the prosthesis doctor (read-only file + work of this session + lab order) ---------- */
const L5_W = { impr: 'قالب‌گیری', rscr: 'امتحان رزین پیچ‌شونده', rabt: 'امتحان رزین اباتمنت', deliv: 'تحویل روکش', other: 'سایر' };
async function prosSess(db, req) {
  let o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  let pr = parse(o.pros, null); if (!pr || !pr.stage) return { ok: false, error: 'مرحله‌ی پروتز این بیمار هنوز شروع نشده است.' };
  const work = Object.prototype.hasOwnProperty.call(L5_W, req.work) ? req.work : ''; if (!work) return { ok: false, error: 'کار این جلسه را انتخاب کنید.' };
  const note = tcut(req.note, 1000), by = tcut(req.by, 60) || 'پزشک', res = req.result === 'redo' ? 'redo' : req.result === 'ok' ? 'ok' : '', td = tehranDay();
  if ((work === 'rscr' || work === 'rabt') && !res) return { ok: false, error: 'نتیجه‌ی امتحان را بزنید: تأیید یا اصلاح.' };
  if ((work === 'other' || res === 'redo') && !note) return { ok: false, error: work === 'other' ? 'بنویسید در این جلسه چه کاری انجام شد.' : 'بنویسید چه اصلاحی لازم است.' };
  if (['pause', 'fail'].includes(pr.stage)) return { ok: false, error: pr.stage === 'pause' ? 'درمان پروتز متوقف است؛ اول «ادامه‌ی درمان» را بزنید.' : 'شکست ایمپلنت ثبت شده است.' };
  let a = null;
  if (req.aid) { a = await db.prepare(`SELECT id, task, kind FROM appts WHERE id=? AND plan=? AND day=? AND st='set' AND kind IN ('impr','tryin','rabt','deliv','rscr','rpr','pother','chkp','check')`).bind(String(req.aid), o.id, td).first(); } /* sec8 P3 */
  if (!a) a = await db.prepare(`SELECT id, task, kind FROM appts WHERE plan=? AND day=? AND st='set' AND kind IN ('impr','tryin','rabt','deliv','rscr','rpr','pother','chkp','check') ORDER BY time LIMIT 1`).bind(o.id, td).first();
  let lid = '', msg = '';
  if (work === 'impr') {
    const im = req.imp || {};
    if (im.meth || im.shade || im.abut || im.ret) { const r = await prosAct0(db, { id: o.id, op: 'impr', meth: im.meth, shade: im.shade, abut: im.abut, ret: im.ret, by }); if (r && r.ok === false && !/مشخص کنید/.test(r.error || '')) return r; }
    if (req.order && typeof req.order === 'object') { const r = await labNew(db, { id: o.id, lid: tcut(req.lid, 60) || uuid(), order: Object.assign({}, req.order, { by }), due: req.due }); if (!r.ok) return r; lid = r.id; }
    else { o = await getRow(db, o.id); pr = parse(o.pros, {}) || {}; if (['heal', 'tmpd', 'impr'].includes(pr.stage)) { const n = pr2Next(pr2Type(pr), 'impr'); if (n && n.st) await prosSet(db, { id: o.id, stage: n.st, by, note: 'قالب گرفته شد؛ سفارش لابراتوار هنوز ثبت نشده' + (note ? ' — ' + note : ''), _auto: 1 }); } }
  } else if (work === 'rscr' || work === 'rabt') {
    if (PR2_TEST.includes(pr.stage)) { const r = await prosAct0(db, { id: o.id, op: res, note, by }); if (r && r.ok === false) return r; }
    else msg = 'مرحله‌ی فعلی پروتز «تست» نیست؛ جلسه فقط در پرونده ثبت شد.';
  } else if (work === 'deliv') {
    if (pr.stage === 'tmpx') await prosSet(db, { id: o.id, stage: 'heal', by, note: 'موقت فوری تحویل شد؛ دوره‌ی جوش خوردن ایمپلنت' + (note ? ' — ' + note : '') }); /* sec8 P1 */
    else if (!['done', 'tmpd', 'heal'].includes(pr.stage)) await prosSet(db, { id: o.id, stage: 'done', by, note: 'تحویل روکش' + (note ? ' — ' + note : '') });
  }
  /* h9b: a lab order (the work-order sheet) can go with every work of the session; with «اصلاح» it joins the reopened order */
  if (work !== 'impr' && req.order && typeof req.order === 'object') {
    const ro = res === 'redo' ? await db.prepare(`SELECT id, data FROM labs WHERE plan=? AND st='redo' ORDER BY created DESC LIMIT 1`).bind(o.id).first() : null;
    if (ro) { const d0 = parse(ro.data, {}) || {}, d1 = cleanOrder(req.order); d0.redoSheet = d1.note; ['shade', 'mat', 'ret', 'type', 'sys'].forEach(k => { if (d1[k]) d0[k] = d1[k]; });
      await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d0), ro.id).run(); lid = ro.id; }
    else { const r = await labNew(db, { id: o.id, lid: tcut(req.lid, 60) || uuid(), order: Object.assign({}, req.order, { by }), due: req.due }); if (!r.ok) return r; lid = r.id; }
  }
  const now = nowIso(), ops = [];
  if (a) { ops.push(db.prepare(`UPDATE appts SET st='done', doc=? WHERE id=? AND st='set'`).bind(by, a.id)); if (a.task) ops.push(db.prepare('UPDATE tasks SET done=1, doneAt=? WHERE id=?').bind(now, a.task)); }
  o = await getRow(db, o.id); pr = parse(o.pros, {}) || {};
  const ses = { at: now, day: td, by, work, res, note, lid, aid: a ? a.id : '' };
  pr.sess = (Array.isArray(pr.sess) ? pr.sess : []).concat([ses]).slice(-60); pr.lastSess = ses;
  pr.log = (pr.log || []).concat([{ k: pr.stage, at: now, by, note: 'جلسه‌ی پروتز: ' + L5_W[work] + (res ? (res === 'ok' ? ' — تأیید' : ' — اصلاح') : '') + (note ? ' — ' + note : '') + (lid ? ' · سفارش لابراتوار ثبت شد' : '') }]).slice(-80);
  ops.push(db.prepare('UPDATE plans SET pros=?, pref=NULL WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db));
  await db.batch(ops);
  return { ok: true, lid, msg, stage: pr.stage };
}
async function l5Today(db, td) {
  const { results } = await db.prepare(`SELECT id, name, pros FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.lastSess.day')=?`).bind(td).all();
  if (!results.length) return [];
  const ids = results.map(r => r.id), q = ids.map(() => '?').join(',');
  const [ap, lb] = await db.batch([db.prepare(`SELECT DISTINCT plan FROM appts WHERE st='set' AND day>? AND plan IN (${q})`).bind(td, ...ids), db.prepare(`SELECT id, plan, no, st FROM labs WHERE plan IN (${q}) AND st NOT IN ('done','cancel')`).bind(...ids)]);
  const NX = new Set(ap.results.map(x => x.plan)), LB = {}; lb.results.forEach(l => { LB[l.plan] = l; });
  return results.map(r => { const pr = parse(r.pros, {}) || {}, s = pr.lastSess || {}, l = LB[r.id]; return { id: r.id, name: r.name || '', work: s.work, res: s.res || '', note: s.note || '', by: s.by || '', at: s.at || '', lid: s.lid || '', lno: l ? l.no : null, lst: l ? l.st : '', stage: pr.stage || '', next: NX.has(r.id) ? 1 : 0 }; }).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
