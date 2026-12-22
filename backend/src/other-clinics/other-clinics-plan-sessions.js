/* ---- oc3 (owner, 2026-11-05): «سایر کلینیک‌ها» per patient in three tabs — «طرح درمان» (our plan sections, no tariff, PDF with the
   clinic's own name), «انجام کار» (the clinic's services mapped to plan sections, priced by the clinic tariff, editable per session;
   one implant tariff per clinic, no brand / size) and «پروتز» (prosthesis sections + the oc2 stages). Income stays in oc_work;
   nothing here touches appointments, tasks or inventory (owner). ---- */
const OC3_SECS = ['ext', 'imp', 'gbr', 'sin', 'alv', 'pon', 'surg', 'sub', 'aox', 'vip', 'crw', 'ram', 'ovd', 'fgg', 'tmp', 'cbct', 'anes', 'cons']; /* cons: m19, «رضایت‌نامه» card */
const OC3_PROS = ['crw', 'pon', 'tmp', 'ovd', 'aox'];
const OC3_SEC = v => { v = String(v || ''); return OC3_SECS.includes(v) ? v : ''; };
let OC3_OK = false;
async function initOtherClinicPlanTable(db) {
  if (OC3_OK) return; await initOtherClinicPatientTables(db);
  for (const c of ['kind TEXT', 's TEXT']) { try { await db.prepare('ALTER TABLE oc_ses ADD COLUMN ' + c).run(); } catch (e) { } }
  await db.prepare('CREATE TABLE IF NOT EXISTS oc_plan (id TEXT PRIMARY KEY, clinic TEXT, pat TEXT, s TEXT, note TEXT, at TEXT, by TEXT, upd TEXT, st TEXT DEFAULT \'ok\')').run();
  OC3_OK = true;
}
/* the sections of a session, sanitized: only known sections, only short keys */
/* m19 (owner, 2026-11-12): what the doctor marks is no longer dropped on save — options with a long name (key cut at 12 letters, kept 40), the implant «موارد خاص» rows (sp) and the All on X long-type description (ip.ln) */
function cleanOtherClinicSections(s) {
  const out = {}; if (!s || typeof s !== 'object') return out; const K = v => String(v || '').slice(0, 40), arr = v => (Array.isArray(v) ? v : Object.keys(v || {}).filter(k => v[k])).slice(0, 64).map(K).filter(Boolean);
  for (const id of Object.keys(s).slice(0, 40)) { if (!OC3_SECS.includes(id)) continue; const v = s[id] || {}; const o = { sel: arr(v.sel), isel: arr(v.isel), icnt: {}, jc: { U: K((v.jc || {}).U).slice(0, 12), L: K((v.jc || {}).L).slice(0, 12) }, cnt: K(v.cnt).slice(0, 12), text: tcut(String(v.text || ''), 200) };
    Object.keys(v.icnt || {}).slice(0, 40).forEach(k => { const n = Math.round(Number(toEnD(String(v.icnt[k])))); if (n > 0 && n < 1000) o.icnt[K(k)] = n; });
    const sp = (Array.isArray(v.sp) ? v.sp : []).slice(0, 20).map(r => ({ k: tcut(r && r.k, 8), b: tcut(r && r.b, 40), d: tcut(r && r.d, 12), l: tcut(r && r.l, 12) })).filter(r => r.k || r.b || r.d || r.l); if (sp.length) o.sp = sp;
    const ln = tcut(String(((v.ip || {}).ln) || '').trim(), 200); if (ln) o.ip = { ln };
    if (o.sel.length || o.isel.length || Object.keys(o.icnt).length || o.jc.U || o.jc.L || o.cnt || o.text || sp.length || ln) out[id] = o; }
  return out;
}
async function saveOtherClinicSectionSession(db, req, by, now) {
  const s = req.s || {}, L = await listOtherClinics(db), c = L.find(x => x.id === String(s.clinic || '')); if (!c) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
  const kind = s.kind === 'pros' ? 'pros' : 'work';
  const day = ocDay(s.day); if (!day) return { ok: false, error: 'تاریخ درست نیست.' }; if (day > tehranDay(Date.now() + 864e5)) return { ok: false, error: 'تاریخ جلسه نمی‌تواند در آینده باشد.' };
  let p; try { p = await findOrAddOtherClinicPatient(db, c.id, s.pat, s.name, by, now); } catch (e) { return { ok: false, error: e.message }; }
  const secs = cleanOtherClinicSections(s.s), items = [];
  for (const x of (Array.isArray(s.items) ? s.items : []).slice(0, 40)) { const q = Math.round(Number(toEnD(String(x && x.q || 0)))); if (!Number.isFinite(q) || q < 0 || q > 999) return { ok: false, error: 'تعداد درست نیست.' }; if (!q) continue;
    const v = c.svc.find(z => z.k === String(x.k || '') && !/^ps_/.test(z.k)); if (!v) return { ok: false, error: 'خدمت در تعرفه‌ی این کلینیک نیست.' };
    const pr = ocAmt(x.p === '' || x.p == null ? v.p : x.p); if (!Number.isFinite(pr) || pr < 0) return { ok: false, error: `تعرفه‌ی «${v.n}» درست نیست.` };
    items.push({ k: v.k, n: v.n, q, p: pr, sec: v.sec || '' }); }
  if (!items.length && !Object.keys(secs).length) return { ok: false, error: 'دست‌کم یک کار علامت بزنید.' };
  const id = ocId(s.id, 's'), old = await db.prepare('SELECT * FROM oc_ses WHERE id=?').bind(id).first(); if (old && old.st !== 'ok') return { ok: false, error: 'این جلسه حذف شده است.' };
  if (old && old.pat !== p.id) return { ok: false, error: 'جلسه مال بیمار دیگری است.' };
  const n = old ? old.n : ((await db.prepare('SELECT COUNT(*) n FROM oc_ses WHERE pat=? AND st=\'ok\'').bind(p.id).first()).n + 1);
  const amount = items.reduce((a, it) => a + it.q * it.p, 0), last = s.last ? 1 : 0, note = tcut(String(s.note || '').trim(), 400);
  const work = await saveOtherClinicWorkRow(db, c, p, 'ses', id, day, p.name, items.map(it => ({ k: it.k, n: it.n, q: it.q, p: it.p })), amount, (kind === 'pros' ? 'پروتز — جلسه‌ی ' : 'جلسه‌ی ') + n + (note ? ' — ' + note : ''), by, now);
  if (old) await db.prepare('UPDATE oc_ses SET clinic=?, day=?, imp=?, items=?, amount=?, last=?, note=?, work=?, upd=?, kind=?, s=? WHERE id=?').bind(c.id, day, '{}', JSON.stringify(items), amount, last, note, work, now, kind, JSON.stringify(secs), id).run();
  else await db.prepare('INSERT INTO oc_ses (id,clinic,pat,n,day,imp,items,amount,last,note,work,at,by,upd,st,kind,s) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, c.id, p.id, n, day, '{}', JSON.stringify(items), amount, last, note, work, now, by, now, 'ok', kind, JSON.stringify(secs)).run();
  const zero = items.filter(it => !it.p).map(it => it.n);
  return { ok: true, id, pat: p.id, n, amount, zero: [...new Set(zero)] };
}
async function saveOtherClinicPlan(db, req, by, now) {
  const x = req.x || {}, L = await listOtherClinics(db), c = L.find(z => z.id === String(x.clinic || '')); if (!c) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
  let p; try { p = await findOrAddOtherClinicPatient(db, c.id, x.pat, x.name, by, now); } catch (e) { return { ok: false, error: e.message }; }
  const secs = cleanOtherClinicSections(x.s), note = tcut(String(x.note || '').trim(), 400), id = 'n' + p.id;
  const old = await db.prepare('SELECT id FROM oc_plan WHERE id=?').bind(id).first();
  if (old) await db.prepare('UPDATE oc_plan SET s=?, note=?, upd=?, by=?, st=\'ok\' WHERE id=?').bind(JSON.stringify(secs), note, now, by, id).run();
  else await db.prepare('INSERT INTO oc_plan (id,clinic,pat,s,note,at,by,upd,st) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, c.id, p.id, JSON.stringify(secs), note, now, by, now, 'ok').run();
  return { ok: true, id, pat: p.id, n: Object.keys(secs).length };
}
/* handleOtherClinics: the oc3 wrapper was folded into other-clinics/032-oc1.js */
/* the new table goes with the backup (data.json for the Cloudflare restore) */
/* backupAll: oc_plan folded into finance/021-pros2.js */
