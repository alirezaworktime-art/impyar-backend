async function settings(db) {
  const s = parse(await kvGet(db, 'settings'), {});
  const out = Object.assign({}, DEFAULT_SETTINGS, s);
  out.prices = Object.assign({}, DEFAULT_PRICES, s.prices || {});
  out.catalog = s.catalog || [];
  out.surgPwSet = !!(await kvGet(db, 'pw:surgery'));
  out.invPwSet = !!(await kvGet(db, 'pw:inventory'));
  out.labPwSet = !!(await kvGet(db, 'pw:lab'));
  out.mgrPwSet = !!(await kvGet(db, 'pw:manager'));
  out.staffPwSet = !!(await kvGet(db, 'pw:staff'));
  out.docPwSet = !!(await kvGet(db, 'pw:doctor'));
  out.consPwSet = !!(await kvGet(db, 'pw:consultant'));
  return out;
}
function cleanPrices(p) {
  const out = {}, n = v => String(v == null ? '' : v).replace(/[^\d]/g, '').slice(0, 15);
  Object.keys(p || {}).slice(0, 200).forEach(k => { if (!/^[a-z_]{2,10}$/.test(k)) return; const v = p[k] || {}, bp = v.bp || {};
    out[k] = { price: n(v.price), bp: { ir: n(bp.ir), ko: n(bp.ko), it: n(bp.it), sw: n(bp.sw), rt: n(bp.rt) } }; });
  return out;
}
async function setSettings(db, s, role) {
  if (s && s.mgrPw && role !== 'manager' && (role !== 'consultant' || await kvGet(db, 'pw:manager') || await db.prepare(`SELECT 1 FROM users WHERE role='manager' AND active=1`).first())) return { ok: false, error: 'رمز مدیر را فقط خود مدیر می‌تواند عوض کند (از ورود مدیر، بخش «کاربران»).' };
  if (s && (s.staffPw || s.docPw || s.consPw) && role !== 'manager') return { ok: false, error: 'رمزهای مشترک منشی، پزشک و مشاور را فقط مدیر از بخش «کاربران» عوض می‌کند.' };
  /* sec8 AR5 */ if (s && (s.surgPw || s.invPw || s.labPw || s.ocPw) && role !== 'manager') return { ok: false, error: 'رمزهای مشترک دستیار جراحی، انباردار و لابراتوار را فقط مدیر از بخش «کاربران» عوض می‌کند.' };
  s = s || {}; PW_CACHE.clear();
  if (s.recipient && (String(s.recipient).length > 254 || !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(String(s.recipient)))) return { ok: false, error: 'ایمیل گیرنده درست نیست.' };
  const cur = Object.assign({}, DEFAULT_SETTINGS, parse(await kvGet(db, 'settings'), {}));
  const clean = { recipient: s.recipient !== undefined ? String(s.recipient || '').trim() : (cur.recipient || ''), clinic: s.clinic !== undefined ? String(s.clinic || '').slice(0, 200) : (cur.clinic || ''), doctor: s.doctor !== undefined ? String(s.doctor || '').slice(0, 200) : (cur.doctor || ''),
    phone: s.phone !== undefined ? String(s.phone || '').slice(0, 100) : (cur.phone || ''), surgeon: s.surgeon !== undefined ? tcut(s.surgeon, 80) : (cur.surgeon || ''), prosDoc: s.prosDoc !== undefined ? tcut(s.prosDoc, 80) : (cur.prosDoc || ''), assts: Array.isArray(s.assts) ? s.assts.map(x => tcut(x, 80)).filter(Boolean).slice(0, 20) : (cur.assts || []), prices: s.prices ? Object.assign({}, cur.prices || {}, cleanPrices(s.prices)) : (cur.prices || {}),
    catalog: s.catalog !== undefined ? cleanCatalog(s.catalog) : (cur.catalog || []),
    recep: Array.isArray(s.recep) ? s.recep.map(x => tcut(x, 60)).filter(Boolean).slice(0, 30) : (cur.recep || []),
    holidays: Array.isArray(s.holidays) ? s.holidays.map(x => String(x || '').trim()).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).slice(0, 60) : (cur.holidays || []), /* ex1 */
    docs: Array.isArray(s.docs) ? s.docs.map(x => tcut(x, 80)).filter(Boolean).slice(0, 30) : (cur.docs || []),
    consent: s.consent !== undefined ? tcut(s.consent, 6000) : (cur.consent || ''),
    cons2: s.cons2 && typeof s.cons2 === 'object' ? Object.fromEntries(['ext', 'nerve', 'sed', 'minor'].map(k => [k, tcut(s.cons2[k], 2000)])) : (cur.cons2 || null), /* cons2 */
    cap: s.cap !== undefined ? Math.max(0, Math.min(50, parseInt(toEnD(s.cap), 10) || 0)) : (cur.cap || 0) };
  // every password must differ from all the others (old and new); salted hashes are compared by verifying the plaintext
  const NEWPW = [];
  for (const [f, r, lbl] of P7_FIELDS) {
    if (!s[f]) continue;
    if (String(s[f]).trim() === '-') { if (P7_SHARED[r]) return { ok: false, error: `رمز مشترک ${lbl} را نمی‌توان برداشت؛ فقط می‌توان آن را عوض کرد.` }; await db.prepare('DELETE FROM kv WHERE k=?').bind('pw:' + r).run(); s[f] = ''; continue; }
    if (String(s[f]).length < 8) return { ok: false, error: `رمز ${lbl} حداقل ۸ حرف باشد.` };
    NEWPW.push([r, String(s[f]), lbl]);
  }
  for (const [r, pw, lbl] of NEWPW) {
    const c = NEWPW.some(([r2, pw2]) => r2 !== r && pw2 === pw) ? 'role' : await findPasswordClash(db, pw, r, '', true);
    if (c === 'role') return { ok: false, error: `رمز ${lbl} نباید با رمز بخش‌های دیگر یکی باشد.` };
    if (c === 'user') return { ok: false, error: `رمز ${lbl} با رمز یکی از حساب‌های شخصی یکی است؛ رمز دیگری انتخاب کنید.` };
  }
  await kvSet(db, 'settings', JSON.stringify(clean)).run();
  await kvSet(db, 'sver', String(Date.now())).run();
  for (const [r, pw] of NEWPW) await kvSet(db, 'pw:' + r, await hashPassword(pw)).run();
  PW_CACHE.clear(); /* sec8 AR3 */
  const r14 = { ok: true, settings: await settings(db) };
  /* m14: names in the settings lists become finance payees; settings tariffs → fin_svc */
  try { r14.m14 = await syncSettingsToFinance(db); } catch (e) { console.error('m14 sync', e && e.message); }
  return r14;
}
function cleanCatalog(c) {
  const t = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  return (Array.isArray(c) ? c : []).slice(0, 80).map(x => ({ g: ['ir', 'ko', 'it', 'sw', 'rt'].includes(x && x.g) ? x.g : '', b: t(x && x.b, 60), sys: t(x && x.sys, 60),
    d: (Array.isArray(x && x.d) ? x.d : []).slice(0, 20).map(v => t(v, 8)).filter(Boolean), l: (Array.isArray(x && x.l) ? x.l : []).slice(0, 20).map(v => t(v, 8)).filter(Boolean),
    h: (Array.isArray(x && x.h) ? x.h : []).slice(0, 30).map(v => t(v, 20)).filter(Boolean) })).filter(x => x.b);
}