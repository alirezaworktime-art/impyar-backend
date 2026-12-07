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
/* prosSess: a prosthesis session. Layers folded in run order, outer first: lb1 and m53a (post-steps), m47a, m23 (3)+(4), m22 (2) deliv2, pk4;
   then prosSessLab = lab8 + fix7c, and prosSessCore = the lab3 base. */
async function prosSess(db, req) {
  /* m47a, owner 2026-11-17: an order sent from a prosthesis session (order.m47) — no mandatory field; a missing «ساخت برای» becomes the first step
     that fits the route (f7cForErr), missing teeth come from the teeth of the session or the base-pontic map */
  try { const ord = req && req.order && typeof req.order === 'object' && req.order.m47 ? req.order : null;
    if (ord) { ord.m47 = 1; if (!isDay(req.due)) delete req.due;
      const o = await getRow(db, String(req.id || '')), pr = o ? parse(o.pros, null) : null;
      if (pr && pr.stage && !['pause', 'fail'].includes(pr.stage)) {
        const asImpr = req.work === 'impr' || req.work === 'crimpr', t = pr2Type(pr);
        const P = f => asImpr && ['heal', 'tmpd'].includes(pr.stage) && f !== 'tmp' ? Object.assign({}, pr, { stage: 'impr' }) : pr;
        const cur = String(ord.for || '');
        if (!cur || f7cForErr(P(cur), cur)) { const c = ['tmp'].concat(F7C_FOR[t] || F7C_FOR.fix).find(f => !f7cForErr(P(f), f)); if (c) ord.for = c; }
        const TK = v => /^([UL][RL][1-8]|[1-4][1-8])$/.test(String(v));
        if (!(Array.isArray(ord.teeth) ? ord.teeth : []).some(TK)) { const pt = pk4Pt(req.pt), K = Object.keys(pt); if (K.length) { ord.teeth = K; ord.pon = K.filter(k => pt[k] === 'p'); } else if (pr.map && typeof pr.map === 'object') { const M = pk4Pt(pr.map); ord.teeth = Object.keys(M); ord.pon = Object.keys(M).filter(k => M[k] === 'p'); } }
      }
    }
  } catch (e) { console.error('m47a prosSess', e && e.message); }
  /* m23, owner 2026-11-13: (3) + (4) on a prosthesis session */
  try { if (req && req.work === 'impr' && !req.sameDay) { const o = await getRow(db, String(req.id || '')); if (o) { const pr = parse(o.pros, null) || {}, sg = parse(o.surg, null) || {}, td = tehranDay();
      const days = (Array.isArray(sg.sessions) ? sg.sessions : []).map(s => s && s.at ? tehranDay(s.at) : '').concat([sg.finishedAt ? tehranDay(sg.finishedAt) : '', sg.lastDay || '']);
      if (days.includes(td) && !['aox', 'tmp1'].includes(pr2Type(pr))) return { ok: false, sameDay: 1, error: 'SAMEDAY||جراحی این بیمار همین امروز ثبت شده است. قالب‌گیری در روز جراحی فقط برای بارگذاری فوری معمول است. اگر واقعاً امروز قالب گرفته شده تأیید کنید.' }; } }
    if (req && req.order && typeof req.order === 'object') { const e = m23DuePast(req);
      if (e) { const joins = req.work !== 'impr' && req.result === 'redo' && await db.prepare("SELECT id FROM labs WHERE plan=? AND st='redo' LIMIT 1").bind(String(req.id || '')).first(); if (!joins) return e; } }
  } catch (e) { console.error('m23 prosSess', e && e.message); }
  let r;
  if (req && req.work === 'deliv2') {
    /* m22, owner 2026-11-13: (2) second delivery of the final crown: a prosthesis session of its own kind; the stage does not move, nothing is asked from the payment gate */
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
    r = { ok: true, msg: '', stage: pr.stage, re2: n };
  } else {
    /* pk4, owner 2026-11-09: prosthesis session = the 12 step types of the paper file; teeth (abutment / pontic), «مجدد» free, cement brand, amount for accounting */
    const ty = PK4_TY[req && req.work] ? req.work : '';
    if (!ty) r = await prosSessLab(db, req);
    else {
      const x = { ty, pt: PK4_TEETH[ty] ? pk4Pt(req.pt) : {}, redo: !!PK4_TEETH[ty] && !!req.redo, cem: ty === 'cem' ? (PK4_CEM[req.cem] ? req.cem : '') : '', amt: pk4Num(req.amt) };
      if (PK4_TEETH[ty] && !Object.keys(x.pt).length) { try { const o0 = await getRow(db, req.id); const pr0 = parse(o0 && o0.pros, null); if (pr0 && pr0.map) x.pt = pk4Pt(pr0.map); } catch (e) { } if (!Object.keys(x.pt).length) return { ok: false, error: 'دندان‌های پایه / پونتیک این جلسه را بزنید.' }; }
      if (ty === 'cem' && !x.cem) return { ok: false, error: 'نوع چسب را انتخاب کنید (Kerr / GC / PC).' };
      if (x.redo) x.amt = 0;
      if (Object.keys(x.pt).length) { try { const o0 = await getRow(db, req.id); const pr0 = parse(o0 && o0.pros, null); if (pr0 && pr0.stage && !(pr0.map && Object.keys(pr0.map).length)) await prosMap(db, { id: o0.id, map: Object.assign({}, x.pt), by: tcut(req.by, 60) || 'پزشک' }); } catch (e) { console.error('pk4 map', e && e.message); } }
      r = await prosSessLab(db, Object.assign({}, req, { work: ty === 'crimpr' ? 'impr' : ty }));
      if (r && r.ok) {
        try { const o = await getRow(db, req.id); const pr = parse(o && o.pros, null); if (pr && Array.isArray(pr.sess) && pr.sess.length) {
          const last = pr.sess[pr.sess.length - 1]; Object.assign(last, { work: ty, ty, pt: x.pt, redo: x.redo ? 1 : 0, cem: x.cem, amt: x.amt }); pr.lastSess = last;
          if (Object.keys(x.pt).length && !(pr.map && Object.keys(pr.map).length)) pr.map = Object.assign({}, x.pt);
          const ex = [Object.keys(x.pt).length ? pk4Roles(x.pt) : '', x.redo ? 'مجدد (رایگان)' : '', x.cem ? 'چسب ' + PK4_CEM[x.cem] : '', x.amt ? 'مبلغ ' + x.amt : ''].filter(Boolean).join(' · ');
          const lg = pr.log && pr.log[pr.log.length - 1]; if (lg && /^جلسه‌ی پروتز: /.test(String(lg.note || ''))) lg.note = 'جلسه‌ی پروتز: ' + PK4_TY[ty] + String(lg.note).slice(('جلسه‌ی پروتز: ' + L5_W[ty === 'crimpr' ? 'impr' : ty]).length) + (ex ? ' · ' + ex : '');
          await db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id).run();
        } } catch (e) { console.error('pk4 prosSess', e && e.message); }
      }
    }
  }
  /* m53a: (4) + (5) after a prosthesis session */
  try { if (r && r.ok !== false && req && req.id) await m53Pros(db, String(req.id)); } catch (e) { console.error('m53a pros', e && e.message); }
  /* lb1, owner 2026-11-23: the step put the case at the lab and nothing is open there → an automatic lab item */
  try { if (r && r.ok && req && req.id) { const lid = await lbEnsure(db, req.id, tcut(req.by, 60) || 'پزشک', req.result === 'redo'); if (lid) r.lb = lid; } } catch (e) { }
  return r;
}
/* lab8 + fix7c around prosSessCore (used only by prosSess; pk4 may pass a copy of the request with work impr for crimpr) */
async function prosSessLab(db, req) {
  /* lab8, owner 2026-11-04: the clinic side, a session with an order: mandatory work-order sheet fields, then the sheet fields are stored on the order */
  if (req && req.order && typeof req.order === 'object') { const e = l8OrdErr(req.order); if (e) return { ok: false, error: e }; }
  /* fix7c: B4 order checked first; impression on heal / tmpd moves to «قالب‌گیری» before the order; temporary delivery → heal */
  let r; const o = await getRow(db, req.id), pr = o ? parse(o.pros, null) : null;
  if (!o || !pr || !pr.stage || ['pause', 'fail'].includes(pr.stage)) r = await prosSessCore(db, req);
  else {
    const work = String(req.work || ''), ord = req.order && typeof req.order === 'object' ? req.order : null, by = tcut(req.by, 60) || 'پزشک';
    if (ord) {
      const joins = work !== 'impr' && req.result === 'redo' && await db.prepare(`SELECT id FROM labs WHERE plan=? AND st NOT IN ('done','cancel') LIMIT 1`).bind(o.id).first();
      if (!joins) { const e = f7cOrderErr(pr, ord, work === 'impr'); if (e) return { ok: false, error: e }; }
    }
    if (work === 'impr' && ['heal', 'tmpd'].includes(pr.stage) && !(ord && ord.for === 'tmp')) await prosSet(db, { id: o.id, stage: 'impr', by, note: 'قالب‌گیری در جلسه‌ی پروتز', _auto: 1 });
    r = await prosSessCore(db, req);
    if (r && r.ok && work === 'deliv' && F7C_EARLY.includes(pr.stage)) {
      if (pr.stage === 'tmpd') { await prosSet(db, { id: o.id, stage: 'heal', by, note: 'پروتز موقت تحویل شد؛ دوره‌ی جوش خوردن ایمپلنت', _auto: 1 }); r.stage = 'heal'; }
      await f7cTmpClose(db, o.id, by);
    }
  }
  if (r && r.ok && r.lid && req.order && typeof req.order === 'object') { try { await l8PutFields(db, r.lid, req.order); } catch (e) { } }
  return r;
}
/* the lab3 base prosthesis session (used only by prosSess) */
async function prosSessCore(db, req) {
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
