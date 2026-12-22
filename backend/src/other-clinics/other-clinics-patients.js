/* ---- oc2 (owner, 2026-11-05): «سایر کلینیک‌ها» — per-patient treatment like the surgery day, priced by the clinic's own tariff.
   Patient = name only (oc_pat). Session (oc_ses): tooth chart with an implant per tooth (brand group / brand / diameter / length),
   the clinic's services × qty, «last session». Prosthesis stages per patient (oc_pros): impr → lab → tryin → rabt → deliv → done,
   each stage dated and priced from the clinic tariff. No inventory, no follow-up tasks (owner). Every session / stage also writes an
   oc_work row (src='ses'|'pros') so balances, reports, payments and Excel are unchanged. Tariff per clinic grows fixed rows:
   implant per brand group (bp_ir/ko/it/sw) and one per prosthesis stage (ps_<stage>); zero → warning, never a block. ---- */
const OC2_G = ['ir', 'ko', 'it', 'sw', 'rt'], OC2_GN = { ir: 'ایرانی', ko: 'کره‌ای', it: 'ایتالیایی', sw: 'سوئیسی', rt: 'Root' };
const OC2_PS = [['impr', 'قالب‌گیری'], ['lab', 'لابراتوار'], ['tryin', 'تست رزین'], ['rabt', 'تست رزین اباتمنت'], ['deliv', 'تحویل روکش نهایی'], ['done', 'تحویل شد']];
const buildFixedClinicServices = () => OC2_G.map(g => ({ k: 'bp_' + g, n: 'ایمپلنت ' + OC2_GN[g] + ' (هر دندان)', fixed: 1 })).concat(OC2_PS.filter(p => p[0] !== 'done').map(([k, n]) => ({ k: 'ps_' + k, n: 'پروتز: ' + n, fixed: 1 })));
const isValidToothKey = k => /^[UL][RL][1-8]$/.test(String(k || ''));
let OC2_OK = false;
async function initOtherClinicPatientTables(db) {
  if (OC2_OK) return; await initOtherClinicTables(db);
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS oc_pat (id TEXT PRIMARY KEY, clinic TEXT, name TEXT, note TEXT, at TEXT, by TEXT, upd TEXT, st TEXT DEFAULT \'ok\')'),
    db.prepare('CREATE TABLE IF NOT EXISTS oc_ses (id TEXT PRIMARY KEY, clinic TEXT, pat TEXT, n INTEGER, day TEXT, imp TEXT, items TEXT, amount INTEGER, last INTEGER DEFAULT 0, note TEXT, work TEXT, at TEXT, by TEXT, upd TEXT, st TEXT DEFAULT \'ok\')'),
    db.prepare('CREATE TABLE IF NOT EXISTS oc_pros (id TEXT PRIMARY KEY, clinic TEXT, pat TEXT, stage TEXT, day TEXT, amount INTEGER, note TEXT, work TEXT, at TEXT, by TEXT, st TEXT DEFAULT \'ok\')'),
    db.prepare('CREATE INDEX IF NOT EXISTS oc_ses_pat ON oc_ses (pat)'), db.prepare('CREATE INDEX IF NOT EXISTS oc_pros_pat ON oc_pros (pat)'), db.prepare('CREATE INDEX IF NOT EXISTS oc_pat_cl ON oc_pat (clinic)')]);
  for (const c of ['src TEXT', 'ref TEXT']) { try { await db.prepare('ALTER TABLE oc_work ADD COLUMN ' + c).run(); } catch (e) { } }
  OC2_OK = true;
}
const getClinicServicePrice = (c, k) => { const s = (c.svc || []).find(v => v.k === k); return s ? (Number(s.p) || 0) : 0; };
async function findOrAddOtherClinicPatient(db, clinic, pat, name, by, now) {
  if (pat) { const p = await db.prepare('SELECT * FROM oc_pat WHERE id=? AND st=\'ok\'').bind(String(pat)).first(); if (!p) throw new Error('بیمار پیدا نشد.'); if (p.clinic !== clinic) throw new Error('این بیمار مال کلینیک دیگری است.'); return p; }
  const nm = tcut(String(name || '').trim(), 80); if (!nm) throw new Error('نام بیمار را بنویسید.');
  const ex = await db.prepare('SELECT * FROM oc_pat WHERE clinic=? AND name=? AND st=\'ok\'').bind(clinic, nm).first(); if (ex) return ex;
  const id = 'p' + uuid().slice(0, 10); await db.prepare('INSERT INTO oc_pat (id,clinic,name,note,at,by,upd,st) VALUES (?,?,?,?,?,?,?,?)').bind(id, clinic, nm, '', now, by, now, 'ok').run();
  return { id, clinic, name: nm };
}
/* the session amount, the surgery-day way: Σ implant tariff by brand group per tooth + services × qty */
function otherClinicSessionAmount(c, imp, items) {
  let a = 0; for (const k of Object.keys(imp)) a += getClinicServicePrice(c, 'bp_' + (imp[k].g || 'ir'));
  for (const it of items) a += it.q * it.p; return a;
}
async function saveOtherClinicWorkRow(db, c, pat, src, ref, day, patient, items, amount, note, by, now) {
  const id = 'w' + src + ref.slice(0, 20);
  const old = await db.prepare('SELECT id FROM oc_work WHERE id=?').bind(id).first();
  if (old) await db.prepare('UPDATE oc_work SET clinic=?, day=?, patient=?, items=?, amount=?, note=?, upd=?, st=\'ok\' WHERE id=?').bind(c.id, day, patient, JSON.stringify(items), amount, note, now, id).run();
  else await db.prepare('INSERT INTO oc_work (id,clinic,day,patient,items,amount,note,at,by,upd,st,src,ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, c.id, day, patient, JSON.stringify(items), amount, note, now, by, now, 'ok', src, ref).run();
  return id;
}
async function saveOtherClinicSession(db, req, by, now) {
  const s = req.s || {}, L = await listOtherClinics(db), c = L.find(x => x.id === String(s.clinic || '')); if (!c) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
  const day = getValidDayOrEmpty(s.day); if (!day) return { ok: false, error: 'تاریخ درست نیست.' }; if (day > tehranDay(Date.now() + 864e5)) return { ok: false, error: 'تاریخ جلسه نمی‌تواند در آینده باشد.' };
  let p; try { p = await findOrAddOtherClinicPatient(db, c.id, s.pat, s.name, by, now); } catch (e) { return { ok: false, error: e.message }; }
  const imp = {}; for (const k of Object.keys(s.imp && typeof s.imp === 'object' ? s.imp : {}).slice(0, 32)) { if (!isValidToothKey(k)) continue; const m = s.imp[k] || {}; const g = OC2_G.includes(m.g) ? m.g : ''; if (!g) return { ok: false, error: 'گروه برند ایمپلنت دندان ' + k + ' را انتخاب کنید.' }; imp[k] = { g, b: tcut(String(m.b || ''), 40), d: tcut(String(m.d || ''), 10), l: tcut(String(m.l || ''), 10) }; }
  const items = []; for (const x of (Array.isArray(s.items) ? s.items : []).slice(0, 40)) { const q = Math.round(Number(toEnD(String(x && x.q || 0)))); if (!Number.isFinite(q) || q < 0 || q > 999) return { ok: false, error: 'تعداد درست نیست.' }; if (!q) continue; const v = c.svc.find(z => z.k === x.k && !z.fixed); if (!v) return { ok: false, error: 'خدمت در تعرفه‌ی این کلینیک نیست.' }; items.push({ k: v.k, n: v.n, q, p: Number(v.p) || 0 }); }
  if (!Object.keys(imp).length && !items.length) return { ok: false, error: 'دست‌کم یک دندان ایمپلنت یا یک خدمت ثبت کنید.' };
  const id = getValidIdOrNew(s.id, 's'), old = await db.prepare('SELECT * FROM oc_ses WHERE id=?').bind(id).first(); if (old && old.st !== 'ok') return { ok: false, error: 'این جلسه حذف شده است.' };
  if (old && old.pat !== p.id) return { ok: false, error: 'جلسه مال بیمار دیگری است.' };
  const n = old ? old.n : ((await db.prepare('SELECT COUNT(*) n FROM oc_ses WHERE pat=? AND st=\'ok\'').bind(p.id).first()).n + 1);
  const amount = otherClinicSessionAmount(c, imp, items), last = s.last ? 1 : 0, note = tcut(String(s.note || '').trim(), 400);
  const wItems = Object.keys(imp).map(k => ({ k: 'bp_' + imp[k].g, n: 'ایمپلنت ' + OC2_GN[imp[k].g] + ' ' + k, q: 1, p: getClinicServicePrice(c, 'bp_' + imp[k].g) })).concat(items);
  const work = await saveOtherClinicWorkRow(db, c, p, 'ses', id, day, p.name, wItems, amount, 'جلسه‌ی ' + n + (note ? ' — ' + note : ''), by, now);
  if (old) await db.prepare('UPDATE oc_ses SET clinic=?, day=?, imp=?, items=?, amount=?, last=?, note=?, work=?, upd=? WHERE id=?').bind(c.id, day, JSON.stringify(imp), JSON.stringify(items), amount, last, note, work, now, id).run();
  else await db.prepare('INSERT INTO oc_ses (id,clinic,pat,n,day,imp,items,amount,last,note,work,at,by,upd,st) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, c.id, p.id, n, day, JSON.stringify(imp), JSON.stringify(items), amount, last, note, work, now, by, now, 'ok').run();
  const zero = Object.keys(imp).filter(k => !getClinicServicePrice(c, 'bp_' + imp[k].g)).map(k => OC2_GN[imp[k].g]);
  return { ok: true, id, pat: p.id, n, amount, zero: [...new Set(zero)] };
}
async function saveOtherClinicProsthesisStage(db, req, by, now) {
  const x = req.x || {}, L = await listOtherClinics(db), p = await db.prepare('SELECT * FROM oc_pat WHERE id=? AND st=\'ok\'').bind(String(x.pat || '')).first(); if (!p) return { ok: false, error: 'بیمار پیدا نشد.' };
  const c = L.find(z => z.id === p.clinic); if (!c) return { ok: false, error: 'کلینیک بیمار پیدا نشد.' };
  const stage = String(x.stage || ''), idx = OC2_PS.findIndex(s => s[0] === stage); if (idx < 0) return { ok: false, error: 'مرحله‌ی پروتز را انتخاب کنید.' };
  const day = getValidDayOrEmpty(x.day) || tehranDay(); if (day > tehranDay(Date.now() + 864e5)) return { ok: false, error: 'تاریخ نمی‌تواند در آینده باشد.' };
  const done = (await db.prepare('SELECT stage FROM oc_pros WHERE pat=? AND st=\'ok\' ORDER BY at').bind(p.id).all()).results.map(r => r.stage);
  const cur = done.length ? OC2_PS.findIndex(s => s[0] === done[done.length - 1]) : -1;
  if (idx !== cur + 1 && !x.force) return { ok: false, error: 'مرحله‌ی بعدی «' + OC2_PS[Math.min(cur + 1, OC2_PS.length - 1)][1] + '» است؛ مرحله‌ها به ترتیب ثبت می‌شوند.', next: OC2_PS[Math.min(cur + 1, OC2_PS.length - 1)][0] };
  const amount = stage === 'done' ? 0 : getClinicServicePrice(c, 'ps_' + stage), note = tcut(String(x.note || '').trim(), 300), id = 'r' + uuid().slice(0, 10);
  const work = stage === 'done' ? '' : await saveOtherClinicWorkRow(db, c, p, 'pros', id, day, p.name, [{ k: 'ps_' + stage, n: 'پروتز: ' + OC2_PS[idx][1], q: 1, p: amount }], amount, 'پروتز — ' + OC2_PS[idx][1] + (note ? ' — ' + note : ''), by, now);
  await db.prepare('INSERT INTO oc_pros (id,clinic,pat,stage,day,amount,note,work,at,by,st) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id, c.id, p.id, stage, day, amount, note, work, now, by, 'ok').run();
  return { ok: true, id, stage, amount, zero: stage !== 'done' && !amount };
}
async function loadOtherClinicPatient(db, id) {
  const p = await db.prepare('SELECT * FROM oc_pat WHERE id=? AND st=\'ok\'').bind(String(id || '')).first(); if (!p) return { ok: false, error: 'بیمار پیدا نشد.' };
  const ses = (await db.prepare('SELECT * FROM oc_ses WHERE pat=? AND st=\'ok\' ORDER BY n').bind(p.id).all()).results.map(s => Object.assign(s, { imp: parse(s.imp, {}) || {}, items: parse(s.items, []) || [] }));
  const pros = (await db.prepare('SELECT * FROM oc_pros WHERE pat=? AND st=\'ok\' ORDER BY at').bind(p.id).all()).results;
  const cur = pros.length ? pros[pros.length - 1].stage : '', ci = OC2_PS.findIndex(s => s[0] === cur), next = cur === 'done' ? '' : (OC2_PS[ci + 1] || [''])[0];
  const teeth = {}; ses.forEach(s => Object.keys(s.imp).forEach(k => { teeth[k] = Object.assign({ ses: s.n }, s.imp[k]); }));
  const r = { ok: true, pat: p, ses, pros, teeth, stage: cur, next, last: ses.some(s => s.last), total: ses.reduce((a, s) => a + s.amount, 0) + pros.reduce((a, r) => a + r.amount, 0) };
  /* oc3: each session carries its kind and sections; the patient view carries the oc3 plan */
  r.ses.forEach(s => { s.kind = s.kind === 'pros' ? 'pros' : 'work'; s.s = parse(s.s, {}) || {}; });
  const pl = await db.prepare('SELECT * FROM oc_plan WHERE pat=? AND st=\'ok\'').bind(r.pat.id).first(); r.plan = pl ? Object.assign(pl, { s: parse(pl.s, {}) || {} }) : null;
  return r;
}
