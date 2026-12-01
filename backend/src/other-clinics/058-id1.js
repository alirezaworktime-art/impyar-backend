/* ---- id1 (owner, 2026-11-05): patient identity — mobile required at reception («موبایل ندارد» tick allowed), same-name prompt;
   other clinics: optional phone, same-name asks «same patient / new patient»; cheques: number and bank required everywhere. ---- */
const ID1_PH = /^09\d{9}$/;
const id1Chq = p => p && p.kind === 'chq' && (!String(p.no || '').trim() || !String(p.bank || '').trim()) ? 'شماره‌ی چک و بانک را بنویسید.' : '';
let ID1_OK = false;
async function id1Init(db) { if (ID1_OK) return; await oc3Init(db); try { await db.prepare('ALTER TABLE oc_pat ADD COLUMN phone TEXT').run(); } catch (e) { } ID1_OK = true; }
{ const _oc = oc; oc = async function (db, req) {
  await id1Init(db); const op = String(req.op || ''), role = req._role || '', by = req._user ? req._user.name : (role === 'accountant' ? 'حسابدار' : 'دکتر آرش نیک‌منش'), now = nowIso();
  if (op === 'patNew') {
    const L = await ocClinics(db), c = L.find(x => x.id === String(req.clinic || '')); if (!c) return { ok: false, error: 'کلینیک را انتخاب کنید.' };
    const nm = tcut(String(req.name || '').trim(), 80), ph = tcut(toEnD(String(req.phone || '')).replace(/\D/g, ''), 20); if (!nm) return { ok: false, error: 'نام بیمار را بنویسید.' };
    const same = (await db.prepare('SELECT id, name, phone FROM oc_pat WHERE clinic=? AND name=? AND st=\'ok\' ORDER BY upd DESC').bind(c.id, nm).all()).results;
    const pick = String(req.pick || '');
    if (same.length && pick === 'same') { const p = same.find(x => x.id === String(req.same || '')) || same[0]; if (ph && !p.phone) await db.prepare('UPDATE oc_pat SET phone=?, upd=? WHERE id=?').bind(ph, now, p.id).run(); return { ok: true, id: p.id, name: p.name }; }
    if (same.length && pick !== 'new') return { ok: true, dup: same.map(x => ({ id: x.id, name: x.name, phone: x.phone || '' })) };
    const id = 'p' + uuid().slice(0, 10); await db.prepare('INSERT INTO oc_pat (id,clinic,name,note,at,by,upd,st,phone) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, c.id, nm, '', now, by, now, 'ok', ph).run();
    return { ok: true, id, name: nm };
  }
  return _oc.apply(this, arguments); }; }
