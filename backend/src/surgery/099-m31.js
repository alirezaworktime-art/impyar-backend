/* ---- m31 (owner, 2026-11-16, before the surgery part goes live): «سایر درمان‌ها» of a surgery session — session.oth = [{ t: name, amt: toman }] (max 20 rows); the page adds the
   amounts to the «actual» cost of the surgery. («فیل اولیه» needs no server change: it is the existing implant reason rs:'fail'.) ---- */
{ const _s = surgSave; surgSave = async function (db, req) {
  try { const ses = req && req.session; if (ses && typeof ses === 'object' && ses.oth !== undefined) {
    const L = (Array.isArray(ses.oth) ? ses.oth : []).slice(0, 200).map(o => { const t = tcut(String((o && o.t) || '').trim(), 80), raw = toEnD(String(o && o.amt != null ? o.amt : '')).trim(), n = /^-/.test(raw) ? 0 : Math.round(Number(raw.replace(/[^\d.]/g, ''))); return t ? { t, amt: Number.isFinite(n) && n > 0 && n <= 1e10 ? n : 0 } : null; }).filter(Boolean).slice(0, 20);
    if (L.length) ses.oth = L; else delete ses.oth; } } catch (e) { console.error('m31 surgSave', e && e.message); if (req && req.session) delete req.session.oth; }
  return _s.apply(this, arguments);
}; }
