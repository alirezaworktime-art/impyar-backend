/* ---- oc1 (owner, 2026-11-04): «سایر کلینیک‌ها» — the surgeon's own work at other clinics (works per patient, received money, balance per clinic).
   Own books in rial; nothing here touches the clinic's accounting. Login: shared role password «oclin» (set by the manager); the accountant sees the same view. ---- */
const OC_ACTIONS = { ping: 1, oc: 1 };
const OC_SVC0 = [['imp', 'IMP'], ['gbr', 'GBR'], ['hard', 'نسج سخت'], ['ext', 'ext عقل'], ['ridge', 'ریج اسپلیت'], ['open', 'OPEN'], ['close', 'CLOSE']];
const OC_SEED = []; /* dm1: no other-clinics seed */
const OC_KIND = { tr: 'انتقال به حساب', pour: 'واریز به پور', chq: 'چک', cash: 'نقد' };
let OC_READY = false;
async function initOtherClinicTables(db) {
  if (OC_READY) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS oc_clinic (id TEXT PRIMARY KEY, name TEXT, ord INTEGER, active INTEGER DEFAULT 1, svc TEXT, ob INTEGER DEFAULT 0, obDay TEXT, upd TEXT, by TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS oc_work (id TEXT PRIMARY KEY, clinic TEXT, day TEXT, patient TEXT, items TEXT, amount INTEGER, note TEXT, at TEXT, by TEXT, upd TEXT, st TEXT DEFAULT 'ok')`),
    db.prepare(`CREATE TABLE IF NOT EXISTS oc_pay (id TEXT PRIMARY KEY, clinic TEXT, day TEXT, kind TEXT, amount INTEGER, due TEXT, no TEXT, bank TEXT, cst TEXT, note TEXT, at TEXT, by TEXT, upd TEXT, st TEXT DEFAULT 'ok')`),
    db.prepare(`CREATE INDEX IF NOT EXISTS oc_work_day ON oc_work(day)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS oc_pay_day ON oc_pay(day)`)]);
  if (!(await kvGet(db, 'oc:seed1'))) {
    const n = await db.prepare('SELECT COUNT(*) n FROM oc_clinic').first('n');
    if (!n) {
      const day = tehranDay(), now = nowIso();
      await db.batch(OC_SEED.map(([id, name, pr, extra, ob], i) => db.prepare('INSERT OR IGNORE INTO oc_clinic (id,name,ord,active,svc,ob,obDay,upd,by) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(id, name, i + 1, 1, JSON.stringify(OC_SVC0.map(([k, l], j) => ({ k, n: l, p: pr ? pr[j] : 0 })).concat(extra.map(([k, l, p]) => ({ k, n: l, p })))), ob, ob ? day : '', now, 'از اکسل «کارکرد کل سایر»')));
    }
    await kvSet(db, 'oc:seed1', nowIso()).run();
  }
  OC_READY = true;
}
const parseOtherClinicAmount = v => { const n = Math.round(Number(toEnD(String(v ?? '')).replace(/[,\s٬،]/g, ''))); return Number.isFinite(n) && n >= 0 && n <= 1e13 ? n : NaN; };
const getValidIdOrNew = (v, p) => /^[A-Za-z0-9_-]{6,48}$/.test(String(v || '')) ? String(v) : p + '-' + uuid();
const getValidDayOrEmpty = v => isDay(String(v || '')) ? String(v) : '';
async function listOtherClinics(db) {
  const L = (await db.prepare('SELECT * FROM oc_clinic ORDER BY ord, name').all()).results.map(c => Object.assign(c, { svc: parse(c.svc, []) || [] }));
  /* oc2: the fixed tariff rows are always present on every clinic (merged in, never removed by a clinic save) */
  for (const c of L) { const svc = Array.isArray(c.svc) ? c.svc : []; for (const f of buildFixedClinicServices()) if (!svc.some(s => s.k === f.k)) svc.push({ k: f.k, n: f.n, p: 0, fixed: 1 }); svc.forEach(s => { if (/^(bp_|ps_)/.test(s.k)) s.fixed = 1; }); c.svc = svc; }
  /* oc3: fixed rows: one implant tariff per clinic (section imp) + the prosthesis stages; the old per-group rows (bp_*) are no longer offered */
  for (const c of L) { const svc = (c.svc || []).filter(s => !/^bp_/.test(s.k)); if (!svc.some(s => s.k === 'imp')) svc.unshift({ k: 'imp', n: 'ایمپلنت (هر دندان)', p: 0, fixed: 1, sec: 'imp' }); svc.forEach(s => { if (s.k === 'imp') { s.fixed = 1; s.sec = 'imp'; } else if (/^ps_/.test(s.k)) s.sec = ''; else s.sec = getValidSessionSection(s.sec); }); c.svc = svc; }
  return L;
}
async function handleOtherClinics(db, req) {
  /* id1 (owner, 2026-11-05): other clinics — optional phone, a same-name patient asks «same patient / new patient» */
  { await initOtherClinicPhoneColumn(db); const op = String(req.op || ''), role = req._role || '', by = req._user ? req._user.name : (role === 'accountant' ? 'حسابدار' : 'دکتر آرش نیک‌منش'), now = nowIso();
  if (op === 'patNew') {
    const L = await listOtherClinics(db), c = L.find(x => x.id === String(req.clinic || '')); if (!c) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
    const nm = tcut(String(req.name || '').trim(), 80), ph = tcut(toEnD(String(req.phone || '')).replace(/\D/g, ''), 20); if (!nm) return { ok: false, error: 'نام بیمار را بنویسید.' };
    const same = (await db.prepare('SELECT id, name, phone FROM oc_pat WHERE clinic=? AND name=? AND st=\'ok\' ORDER BY upd DESC').bind(c.id, nm).all()).results;
    const pick = String(req.pick || '');
    if (same.length && pick === 'same') { const p = same.find(x => x.id === String(req.same || '')) || same[0]; if (ph && !p.phone) await db.prepare('UPDATE oc_pat SET phone=?, upd=? WHERE id=?').bind(ph, now, p.id).run(); return { ok: true, id: p.id, name: p.name }; }
    if (same.length && pick !== 'new') return { ok: true, dup: same.map(x => ({ id: x.id, name: x.name, phone: x.phone || '' })) };
    const id = 'p' + uuid().slice(0, 10); await db.prepare('INSERT INTO oc_pat (id,clinic,name,note,at,by,upd,st,phone) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, c.id, nm, '', now, by, now, 'ok', ph).run();
    return { ok: true, id, name: nm };
  }
  }
  /* oc3 (owner, 2026-11-05): three tabs per patient (ses3 / plan3 / patNew, load extras) */
  await initOtherClinicPlanTable(db); const op = String(req.op || ''), role = req._role || '', by = req._user ? req._user.name : (role === 'accountant' ? 'حسابدار' : 'دکتر آرش نیک‌منش'), now = nowIso();
  if (op === 'ses3') return saveOtherClinicSectionSession(db, req, by, now);
  if (op === 'plan3') return saveOtherClinicPlan(db, req, by, now);
  if (op === 'patNew') { const L = await listOtherClinics(db), c = L.find(x => x.id === String(req.clinic || '')); if (!c) return { ok: false, error: 'کلینیک را انتخاب کنید.' }; try { const p = await findOrAddOtherClinicPatient(db, c.id, '', req.name, by, now); return { ok: true, id: p.id, name: p.name }; } catch (e) { return { ok: false, error: e.message }; } }
  const r = await handleOtherClinicPatients.apply(this, arguments);
  if (r && r.ok && op === 'load') { r.secs = OC3_SECS; r.pros = OC3_PROS; }
  return r; }
/* oc2 (owner, 2026-11-05): per-patient treatment of the other clinics (pats / pat / session / pros / sesDel / prosDel, guarded del / undel, load extras); called only by handleOtherClinics */
async function handleOtherClinicPatients(db, req) { /* the route already gates oclin / accountant; the role is on req._role */
  await initOtherClinicPatientTables(db); const op = String(req.op || ''), role = req._role || '', by = req._user ? req._user.name : (role === 'accountant' ? 'حسابدار' : 'دکتر آرش نیک‌منش'), now = nowIso();
  if (op === 'pats') { const cl = String(req.clinic || ''), q = tcut(String(req.q || '').trim(), 40); const R = (await db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM oc_ses s WHERE s.pat=p.id AND s.st='ok') ns, (SELECT stage FROM oc_pros r WHERE r.pat=p.id AND r.st='ok' ORDER BY r.at DESC LIMIT 1) stage FROM oc_pat p WHERE p.st='ok'${cl ? ' AND p.clinic=?' : ''}${q ? ' AND p.name LIKE ?' : ''} ORDER BY p.upd DESC LIMIT 300`).bind(...[cl, q ? '%' + q + '%' : ''].filter(Boolean)).all()).results; return { ok: true, pats: R, ps: OC2_PS, g: OC2_G.map(g => [g, OC2_GN[g]]) }; }
  if (op === 'pat') return loadOtherClinicPatient(db, req.id);
  if (op === 'session') return saveOtherClinicSession(db, req, by, now);
  if (op === 'pros') return saveOtherClinicProsthesisStage(db, req, by, now);
  if (op === 'sesDel') { const s = await db.prepare('SELECT * FROM oc_ses WHERE id=? AND st=\'ok\'').bind(String(req.id || '')).first(); if (!s) return { ok: false, error: 'جلسه پیدا نشد.' }; await db.batch([db.prepare('UPDATE oc_ses SET st=\'del\', upd=? WHERE id=?').bind(now, s.id), db.prepare('UPDATE oc_work SET st=\'del\', upd=? WHERE id=?').bind(now, s.work || '')]); return { ok: true }; }
  if (op === 'prosDel') { const r = await db.prepare('SELECT * FROM oc_pros WHERE id=? AND st=\'ok\'').bind(String(req.id || '')).first(); if (!r) return { ok: false, error: 'مرحله پیدا نشد.' }; const lastR = await db.prepare('SELECT id FROM oc_pros WHERE pat=? AND st=\'ok\' ORDER BY at DESC LIMIT 1').bind(r.pat).first(); if (!lastR || lastR.id !== r.id) return { ok: false, error: 'فقط آخرین مرحله را می‌توان برداشت.' }; await db.batch([db.prepare('UPDATE oc_pros SET st=\'del\' WHERE id=?').bind(r.id), db.prepare('UPDATE oc_work SET st=\'del\', upd=? WHERE id=?').bind(now, r.work || '')]); return { ok: true }; }
  /* a plain «کار» delete must not reach a session/stage row by its work id */
  if (op === 'del' || op === 'undel') { const w = await db.prepare('SELECT src FROM oc_work WHERE id=?').bind(String(req.id || '')).first(); if (w && w.src) return { ok: false, error: 'این ردیف از جلسه/مرحله‌ی پروتز بیمار آمده؛ از پرونده‌ی بیمار حذف کنید.' }; }
  const r = await handleOtherClinicBooks(db, req);
  if (r && r.ok && op === 'load') { r.ps = OC2_PS; r.g = OC2_G.map(g => [g, OC2_GN[g]]); r.catalog = ((await settings(db)) || {}).catalog || []; }
  return r; }
/* oc1: works, received money, cheques and tariffs of the other clinics; called only by handleOtherClinicPatients */
async function handleOtherClinicBooks(db, req) {
  if (String(req.op || '') === 'chq' && !['wait', 'ok', 'back'].includes(req.cst)) return { ok: false, error: 'وضعیت چک نامعتبر است.' }; /* M7 B4: «سایر کلینیک‌ها» cheque status must be one of the three */
  await initOtherClinicTables(db);
  const op = String(req.op || 'load'), now = nowIso(), by = req._user ? req._user.name : (req._role === 'accountant' ? 'حسابدار' : 'دکتر آرش نیک‌منش');
  if (op === 'load') {
    const from = getValidDayOrEmpty(req.from) || tehranDay(Date.now() - 31 * 864e5), to = getValidDayOrEmpty(req.to) || tehranDay();
    if (from > to || Date.parse(to) - Date.parse(from) > 800 * 864e5) return { ok: false, error: 'بازه‌ی تاریخ درست نیست (حداکثر دو سال).' };
    const clinics = await listOtherClinics(db);
    const works = (await db.prepare(`SELECT * FROM oc_work WHERE st='ok' AND day>=? AND day<=? ORDER BY day DESC, at DESC LIMIT 5000`).bind(from, to).all()).results.map(w => Object.assign(w, { items: parse(w.items, []) || [] }));
    const pays = (await db.prepare(`SELECT * FROM oc_pay WHERE st='ok' AND day>=? AND day<=? ORDER BY day DESC, at DESC LIMIT 5000`).bind(from, to).all()).results;
    const W = (await db.prepare(`SELECT clinic, SUM(amount) s, COUNT(*) n FROM oc_work WHERE st='ok' GROUP BY clinic`).all()).results;
    const P = (await db.prepare(`SELECT clinic, SUM(CASE WHEN kind='chq' AND cst='back' THEN 0 ELSE amount END) s, SUM(CASE WHEN kind='chq' AND COALESCE(cst,'wait')='wait' THEN amount ELSE 0 END) w FROM oc_pay WHERE st='ok' GROUP BY clinic`).all()).results;
    const chq = (await db.prepare(`SELECT * FROM oc_pay WHERE st='ok' AND kind='chq' AND COALESCE(cst,'wait')='wait' ORDER BY due LIMIT 500`).all()).results;
    const bal = clinics.map(c => { const w = W.find(x => x.clinic === c.id) || {}, p = P.find(x => x.clinic === c.id) || {}; return { id: c.id, ob: Number(c.ob) || 0, work: Number(w.s) || 0, paid: Number(p.s) || 0, wait: Number(p.w) || 0, bal: (Number(c.ob) || 0) + (Number(w.s) || 0) - (Number(p.s) || 0) }; });
    return { ok: true, from, to, today: tehranDay(), clinics, sel: parse(await kvGet(db, 'oc:sel'), null), works, pays, bal, chq, kinds: OC_KIND };
  }
  if (op === 'sel') {
    const ids = new Set((await listOtherClinics(db)).map(c => c.id));
    const sel = (Array.isArray(req.ids) ? req.ids : []).map(String).filter(x => ids.has(x)).slice(0, 30);
    if (!sel.length) return { ok: false, error: 'دست‌کم یک کلینیک را انتخاب کنید.' };
    await kvSet(db, 'oc:sel', JSON.stringify(sel)).run(); return { ok: true, sel };
  }
  if (op === 'clinic') {
    const c = req.c || {}, name = tcut(String(c.name || '').trim(), 60);
    if (!name) return { ok: false, error: 'نام کلینیک را بنویسید.' };
    const L = await listOtherClinics(db), old = c.id ? L.find(x => x.id === String(c.id)) : null;
    if (L.some(x => x.name === name && (!old || x.id !== old.id))) return { ok: false, error: 'کلینیکی با همین نام هست.' };
    const seen = new Set(), svc = [];
    for (const s of (Array.isArray(c.svc) ? c.svc : []).slice(0, 40)) {
      const n = tcut(String(s && s.n || '').trim(), 40); if (!n) continue;
      const p = parseOtherClinicAmount(s.p === '' || s.p == null ? 0 : s.p); if (!Number.isFinite(p)) return { ok: false, error: `تعرفه‌ی «${n}» درست نیست.` };
      let k = /^[a-z0-9_]{1,16}$/.test(String(s.k || '')) ? String(s.k) : 's' + Math.random().toString(36).slice(2, 8); while (seen.has(k)) k += '1'; seen.add(k);
      svc.push({ k, n, p, sec: getValidSessionSection(s.sec) });
    }
    const ob = c.ob === undefined ? (old ? Number(old.ob) || 0 : 0) : Math.round(Number(toEnD(String(c.ob)).replace(/[,\s٬،]/g, '')));
    if (!Number.isFinite(ob) || Math.abs(ob) > 1e13) return { ok: false, error: 'مانده‌ی اول دوره درست نیست.' };
    const active = c.active === 0 || c.active === false ? 0 : 1;
    if (old) await db.prepare('UPDATE oc_clinic SET name=?, svc=?, ob=?, obDay=?, active=?, upd=?, by=? WHERE id=?').bind(name, JSON.stringify(svc), ob, getValidDayOrEmpty(c.obDay) || old.obDay || '', active, now, by, old.id).run();
    else { const id = 'c' + uuid().slice(0, 8); await db.prepare('INSERT INTO oc_clinic (id,name,ord,active,svc,ob,obDay,upd,by) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, name, L.length + 1, active, JSON.stringify(svc), ob, getValidDayOrEmpty(c.obDay) || (ob ? tehranDay() : ''), now, by).run(); return { ok: true, id }; }
    return { ok: true, id: old.id };
  }
  if (op === 'work') {
    const w = req.w || {}, L = await listOtherClinics(db), c = L.find(x => x.id === String(w.clinic || ''));
    if (!c) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
    const day = getValidDayOrEmpty(w.day); if (!day) return { ok: false, error: 'تاریخ درست نیست.' };
    if (day > tehranDay(Date.now() + 864e5)) return { ok: false, error: 'تاریخ کار نمی‌تواند در آینده باشد.' };
    const id = getValidIdOrNew(w.id, 'w'), old = await db.prepare('SELECT * FROM oc_work WHERE id=?').bind(id).first();
    if (old && old.st !== 'ok') return { ok: false, error: 'این ردیف حذف شده است.' };
    const oldItems = old ? parse(old.items, []) || [] : [], items = [];
    for (const x of (Array.isArray(w.items) ? w.items : []).slice(0, 40)) {
      const q = Math.round(Number(toEnD(String(x && x.q || 0)))); if (!Number.isFinite(q) || q < 0 || q > 999) return { ok: false, error: 'تعداد درست نیست.' }; if (!q) continue;
      if (x.k === 'x') { const n = tcut(String(x.n || '').trim(), 60), p = parseOtherClinicAmount(x.p); if (!n) return { ok: false, error: 'نام «کار دیگر» را بنویسید.' }; if (!Number.isFinite(p) || p <= 0) return { ok: false, error: `مبلغ «${n}» را بنویسید.` }; items.push({ k: 'x', n, q, p }); continue; }
      const s = c.svc.find(v => v.k === x.k); if (!s) return { ok: false, error: 'خدمت در تعرفه‌ی این کلینیک نیست.' };
      const prev = old && old.clinic === c.id ? oldItems.find(v => v.k === s.k) : null;
      items.push({ k: s.k, n: s.n, q, p: prev ? prev.p : (Number(s.p) || 0) });
    }
    if (!items.length) return { ok: false, error: 'دست‌کم یک کار با تعداد بیشتر از صفر وارد کنید.' };
    const amount = items.reduce((a, x) => a + x.q * x.p, 0), patient = tcut(String(w.patient || '').trim(), 80), note = tcut(String(w.note || '').trim(), 400);
    if (old) await db.prepare('UPDATE oc_work SET clinic=?, day=?, patient=?, items=?, amount=?, note=?, upd=? WHERE id=?').bind(c.id, day, patient, JSON.stringify(items), amount, note, now, id).run();
    else await db.prepare('INSERT OR IGNORE INTO oc_work (id,clinic,day,patient,items,amount,note,at,by,upd,st) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id, c.id, day, patient, JSON.stringify(items), amount, note, now, by, now, 'ok').run();
    return { ok: true, id, amount, zero: items.some(x => !x.p) };
  }
  if (op === 'pay') {
    const p = req.p || {}, L = await listOtherClinics(db);
    if (!L.some(x => x.id === String(p.clinic || ''))) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
    const day = getValidDayOrEmpty(p.day); if (!day) return { ok: false, error: 'تاریخ درست نیست.' };
    const kind = OC_KIND[p.kind] ? String(p.kind) : ''; if (!kind) return { ok: false, error: 'نوع دریافت را انتخاب کنید.' };
    const amount = parseOtherClinicAmount(p.amount); if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'مبلغ را درست بنویسید.' };
    const due = kind === 'chq' ? getValidDayOrEmpty(p.due) : ''; if (kind === 'chq' && !due) return { ok: false, error: 'تاریخ سررسید چک را بنویسید.' };
    const id = getValidIdOrNew(p.id, 'p'), old = await db.prepare('SELECT * FROM oc_pay WHERE id=?').bind(id).first();
    if (old && old.st !== 'ok') return { ok: false, error: 'این ردیف حذف شده است.' };
    const no = kind === 'chq' ? tcut(String(p.no || '').trim(), 40) : '', bank = kind === 'chq' ? tcut(String(p.bank || '').trim(), 40) : '', note = tcut(String(p.note || '').trim(), 400);
    const cst = kind === 'chq' ? (old && old.kind === 'chq' ? old.cst || 'wait' : 'wait') : '';
    if (old) await db.prepare('UPDATE oc_pay SET clinic=?, day=?, kind=?, amount=?, due=?, no=?, bank=?, cst=?, note=?, upd=? WHERE id=?').bind(String(p.clinic), day, kind, amount, due, no, bank, cst, note, now, id).run();
    else await db.prepare('INSERT OR IGNORE INTO oc_pay (id,clinic,day,kind,amount,due,no,bank,cst,note,at,by,upd,st) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, String(p.clinic), day, kind, amount, due, no, bank, cst, note, now, by, now, 'ok').run();
    return { ok: true, id };
  }
  if (op === 'chq') {
    const st = ['wait', 'ok', 'back'].includes(req.cst) ? req.cst : '';
    const r = await db.prepare(`UPDATE oc_pay SET cst=?, upd=? WHERE id=? AND kind='chq' AND st='ok'`).bind(st, now, String(req.id || '')).run();
    return r.meta && r.meta.changes ? { ok: true } : { ok: false, error: 'چک پیدا نشد.' };
  }
  if (op === 'del') {
    const t = req.t === 'pay' ? 'oc_pay' : 'oc_work';
    const r = await db.prepare(`UPDATE ${t} SET st='del', upd=? WHERE id=? AND st='ok'`).bind(now, String(req.id || '')).run();
    return r.meta && r.meta.changes ? { ok: true } : { ok: false, error: 'ردیف پیدا نشد.' };
  }
  if (op === 'undel') {
    const t = req.t === 'pay' ? 'oc_pay' : 'oc_work';
    const r = await db.prepare(`UPDATE ${t} SET st='ok', upd=? WHERE id=? AND st='del'`).bind(now, String(req.id || '')).run();
    return r.meta && r.meta.changes ? { ok: true } : { ok: false, error: 'ردیف پیدا نشد.' };
  }
  return { ok: false, error: 'درخواست نامعتبر' };
}
