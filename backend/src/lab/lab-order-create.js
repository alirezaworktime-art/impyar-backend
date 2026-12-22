function cleanOrder(x) {
  x = x || {}; const t = (v, n) => tcut(v, n);
  const TK = v => /^([UL][RL][1-8]|[1-4][1-8])$/.test(v), teeth = (Array.isArray(x.teeth) ? x.teeth : []).slice(0, 32).map(v => t(v, 4)).filter(TK);
  const d = { for: PR2_FOR.includes(x.for) ? x.for : 'tryin', meth: Object.prototype.hasOwnProperty.call(PR2_METH, x.meth) ? x.meth : '', teeth, pon: (Array.isArray(x.pon) ? x.pon : []).slice(0, 32).map(v => t(v, 4)).filter(v => TK(v) && teeth.includes(v)), type: t(x.type, 40), mat: t(x.mat, 40), abut: t(x.abut, 40), ret: t(x.ret, 20),
    shade: t(x.shade, 20), sys: t(x.sys, 120), doc: t(x.doc, 80), note: t(x.note, 1000), by: t(x.by, 60), txt: t(x.txt, 1000), file: normalizeLabQuery(x.file).slice(0, 30), tbrand: cleanToothTextMap(x.tbrand) };
  /* the work-order sheet fields («ایمپلنت», «روکش ایمپلنت» Type + material) are stored */
  const f = readLabSheetFields(x); if (f.implant.length) d.implant = f.implant[0]; if (f.ctype.length) d.ctype = f.ctype; if (f.cmat.length) d.cmat = f.cmat;
  return d;
}
/* labNew: a lab order from the clinic: checks here, the prosthesis stage rules in labNewPros, the order itself in createClinicLabOrder */
async function labNew(db, req) {
  /* m47a (owner, 2026-11-17): order.m47 (no mandatory field) is dropped from a request of the page; only an internal call (no action) keeps it */
  try { if (req && req.action && req.order && typeof req.order === 'object') delete req.order.m47; } catch (e) { }
  /* m23 (owner, 2026-11-13): a delivery date in the past: only with an explicit confirmation */
  if (req && req.action === 'labNew') { const e = checkPastDueDate(req); if (e) return e; }
  /* m22 (owner, 2026-11-13): a second open order for the same step: only with an explicit confirmation */
  try { if (req && req.action === 'labNew' && !req.dup2) { const o = await getRow(db, String(req.id || '')); if (o) { const f = cleanOrder(req.order).for, lid = tcut(req.lid, 60);
    const ex = (await listOpenLabOrders(db, o.id)).find(l => l.id !== lid && ((parse(l.data, {}) || {}).for || 'tryin') === f);
    if (ex) return { ok: false, dup2: 1, error: 'DUP2|' + (ex.no || '') + '|برای این بیمار یک سفارش بازِ همین مرحله (شماره‌ی ' + (ex.no || '') + ') در لابراتوار هست. اگر واقعاً سفارش دیگری لازم است دوباره تأیید کنید؛ وگرنه همان سفارش را ویرایش یا «اصلاح» کنید.' }; } } } catch (e) { console.error('m22 labNew', e && e.message); }
  /* lab8 (owner, 2026-11-04): the clinic side — mandatory work-order sheet fields; the registration goes to «نظارت» */
  if (req && req.order && typeof req.order === 'object') { const e = checkLabSheetFields(req.order); if (e) return { ok: false, error: e }; }
  const r = await labNewPros(db, req);
  if (r && r.ok && !r.dup) await addLabEvent(db, req, r.id, 'reg', { detail: 'ثبت سفارش از کلینیک' + (req.order && req.order.for ? ' · ' + ({ tryin: 'رزین پیچ‌شونده', rabt: 'رزین اباتمنت', deliv: 'کار نهایی', abut: 'اباتمنت' }[req.order.for] || '') : '') });
  return r;
}
/* the order must fit the prosthesis stage; a temporary leaves the stage as it was */
async function labNewPros(db, req) {
  const o = await getRow(db, req.id); if (!o) return createClinicLabOrder(db, req);
  const pr = parse(o.pros, null), d = cleanOrder(req.order);
  if (!pr || !pr.stage) { if (!canStartProsthesis(o)) return { ok: false, error: F7C_NOSURG }; if (d.for === 'tmp') return { ok: false, error: checkLabOrderPurpose({ stage: '' }, 'tmp') }; return createClinicLabOrder(db, req); }
  if (!['pause', 'fail'].includes(pr.stage)) { const e = checkLabOrderPurpose(pr, d.for); if (e) return { ok: false, error: e }; }
  if (d.for !== 'tmp' || ['pause', 'fail'].includes(pr.stage)) return createClinicLabOrder(db, req);
  const r = await createClinicLabOrder(db, req); if (!r || !r.ok || r.dup) return r;
  /* a temporary does not start the final prosthesis: the stage stays */
  const o2 = await getRow(db, o.id), p2 = parse(o2.pros, null) || {}; p2.stage = pr.stage; p2.at = pr.at; p2.tmpLab = r.id; if (pr.after) p2.after = pr.after; else delete p2.after;
  const lg = p2.log || []; if (lg.length && lg[lg.length - 1].k === 'lab') Object.assign(lg[lg.length - 1], { k: pr.stage, note: 'سفارش پروتز موقت به لابراتوار' });
  await db.batch([db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(p2), o.id), bump(db)]);
  return r;
}
/* write the order and move the prosthesis to «لابراتوار» */
async function createClinicLabOrder(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const d = cleanOrder(req.order);
  if (!(req.order && req.order.m47) && !d.teeth.length && !d.note) return { ok: false, error: 'دندان‌ها یا توضیح سفارش را مشخص کنید.' };
  const due = isDay(req.due) ? req.due : addDays(10), now = nowIso(), id = tcut(req.lid, 60) || uuid();
  { const ex = await db.prepare('SELECT plan FROM labs WHERE id=?').bind(id).first(); if (ex) return ex.plan === o.id ? { ok: true, id, dup: true } : { ok: false, error: 'شناسه‌ی سفارش تکراری است؛ دوباره ثبت کنید.' }; }
  const pr = parse(o.pros, null) || { log: [], type: detectProsthesisType(o) }; pr.log = pr.log || []; pr.type = getProsthesisType(pr);
  if (!(req.order && req.order.m47)) { const M4 = pr.map || {}, K4 = Object.keys(M4); if (!K4.some(k => M4[k] === 'a')) return { ok: false, error: 'اول «پایه و پونتیک» را روی چارت دندان تعیین کنید.' }; if (d.teeth.some(k => !K4.includes(k))) return { ok: false, error: 'دندان‌های سفارش باید از پایه‌ها و پونتیک‌های تعیین‌شده باشند.' }; }
  if (pr.stage === 'pause' || pr.stage === 'fail') return { ok: false, error: pr.stage === 'pause' ? 'درمان پروتز متوقف است؛ اول «ادامه‌ی درمان» را بزنید.' : 'شکست ایمپلنت ثبت شده؛ سفارش لابراتوار بعد از کاشت دوباره.' };
  { const im = pr.imp || {}; if (!d.meth && im.meth) d.meth = im.meth; if (!d.shade && im.shade) d.shade = im.shade; if (!d.abut && im.abut) d.abut = im.abut; if (!d.ret && im.ret) d.ret = im.ret; }
  if (pr.after && pr.redo && pr.redo[pr.after] && d.for === pr.after) { d.redo = pr.redo[pr.after]; d.redoFor = pr.after; }
  delete pr.wait;
  pr.stage = 'lab'; pr.at = now; pr.log.push({ k: 'lab', at: now, by: d.by, note: 'سفارش لابراتوار ثبت شد' });
  await db.batch([db.prepare('INSERT OR IGNORE INTO labs (id,plan,name,st,data,due,created,upd,log,no) VALUES (?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(no),1000)+1 FROM labs))')
    .bind(id, o.id, o.name || '', 'new', JSON.stringify(d), due, now, now, JSON.stringify([{ st: 'new', at: now, by: d.by, note: d.note ? 'ثبت سفارش' : '' }])),
    db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id), bump(db), lbump(db)]);
  try { await initProsthesisReferrals(db); await db.prepare('UPDATE plans SET pref=NULL WHERE id=?').bind(o.id).run(); } catch (e) { }
  return { ok: true, id };
}