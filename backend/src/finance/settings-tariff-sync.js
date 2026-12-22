/* ---- m14 (owner, 2026-11-11): manager settings ↔ accounting — names in the settings lists become finance payees; patient tariffs of the settings are the accounting tariffs (fin_svc); the manager edits doctor shares (fin_fee), payees and services from the settings ---- */
const M14_SVC = { ext: 'EXT IMPLANT', gbr: 'GBR 1', sin_o: 'سینوس باز 1', sin_c: 'سینوس بسته', alv: 'آلوئولوپلاستی', hard: 'نسج سخت 1', pon: 'پوینتیک', fgg: 'FGG', arc_unc: 'آنکاوری', crw: 'هزینه روکش', ram: 'پیوند استخوان بلاک راموس', cbct: 'CT scan', tmp: 'روکش موقت', arc_sgd: 'سرجیکال گاید', tmp_es: 'روکش موقت Essix', tmp_dn: 'روکش موقت دنچر' /* m43d */ };
const M14_BR = { ko: 'هزینه جراحی کره ای', it: 'هزینه جراحی ایتالیایی', sw: 'هزینه جراحی سویسی', rt: 'هزینه جراحی رووت' /* m22 */, ir: 'هزینه جراحی ایرانی' /* m43c */ };
const m14N = v => Number(String(v == null ? '' : v).replace(/[^\d]/g, '')) || 0;
async function syncSettingsToFinance(db) {
  await finInit(db); const s = await settings(db);
  const [sv, pe] = await db.batch([db.prepare('SELECT * FROM fin_svc'), db.prepare('SELECT * FROM fin_payee')]);
  const ops = [], add = [], L = a => Array.isArray(a) ? a : String(a || '').split(/\n+/);
  const has = n => { const k = normN(n); return !k || pe.results.some(p => normN(p.name) === k) || add.some(x => normN(x[0]) === k); };
  [[L(s.docs), 'doctor'], [L(s.assts), 'doctor'], [[s.surgeon], 'doctor'], [[s.prosDoc], 'doctor'], [L(s.recep), 'staff']].forEach(([arr, kind]) => arr.forEach(n => { n = tcut(String(n || '').trim(), 80); if (n && !has(n)) add.push([n, kind]); }));
  add.slice(0, 40).forEach(([n, k], i) => ops.push(db.prepare('INSERT INTO fin_payee (id,name,kind,ord,active) VALUES (?,?,?,?,1)').bind('py' + hex(5), n, k, 200 + i)));
  const P = s.prices || {}, want = {};
  Object.entries(M14_SVC).forEach(([k, n]) => { const v = m14N((P[k] || {}).price); if (v) want[normN(n)] = v; });
  Object.entries(M14_BR).forEach(([b, n]) => { const v = m14N(((P.imp || {}).bp || {})[b]); if (v) want[normN(n)] = v; });
  let np = 0; sv.results.forEach(x => { const v = want[normN(x.name)]; if (v && Number(x.price) !== v) { ops.push(db.prepare('UPDATE fin_svc SET price=? WHERE id=?').bind(v, x.id)); np++; } });
  for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
  const r = { payees: add.length, prices: np };
  /* m43c: a changed patient tariff moves the percent shares with it */
  try { await applyDoctorShareRules(db); } catch (e) { console.error('m43 sync', e && e.message); } return r;
}
/* setSettings: syncSettingsToFinance after a saved settings change folded into core/001-core2.js */
async function getManagerFinanceCatalog(db, req, role) {
  if (role !== 'manager') return { ok: false, error: 'این بخش با ورود مدیر است.' };
  await finInit(db); const [sv, pe, fe] = await db.batch([db.prepare('SELECT * FROM fin_svc ORDER BY ord, name'), db.prepare('SELECT * FROM fin_payee ORDER BY ord, name'), db.prepare('SELECT * FROM fin_fee')]);
  return { ok: true, svc: sv.results, payees: pe.results, fees: fe.results };
}
async function saveManagerFinanceItem(db, req, role) {
  if (role !== 'manager') return { ok: false, error: 'این بخش با ورود مدیر است.' };
  if (!['payee', 'fees', 'svc'].includes(String(req.t || ''))) return { ok: false, error: 'نوع ناشناخته' };
  await finInit(db);
  if (req.t === 'payee') { const n = tcut(String((req.x || {}).name || '').trim(), 80); if (!n) return { ok: false, error: 'نام را بنویسید.' }; const e = (await db.prepare('SELECT id, name FROM fin_payee').all()).results.find(p => normN(p.name) === normN(n)); if (e) return { ok: true, id: e.id, dup: 1 }; }
  return saveFinanceCatalogItem(db, { t: req.t, x: req.x || {} });
}



