/* ---- m19 (owner, 2026-11-12) «سایر کلینیک‌ها» plan: what the doctor marks is no longer dropped on save — the «رضایت‌نامه» card, options with a long name (key cut at 12 letters), the implant «موارد خاص» rows and the All on X long-type description ---- */
if (!OC3_SECS.includes('cons')) OC3_SECS.push('cons');
oc3Secs = function (s) {
  const out = {}; if (!s || typeof s !== 'object') return out; const K = v => String(v || '').slice(0, 40), arr = v => (Array.isArray(v) ? v : Object.keys(v || {}).filter(k => v[k])).slice(0, 64).map(K).filter(Boolean);
  for (const id of Object.keys(s).slice(0, 40)) { if (!OC3_SECS.includes(id)) continue; const v = s[id] || {}; const o = { sel: arr(v.sel), isel: arr(v.isel), icnt: {}, jc: { U: K((v.jc || {}).U).slice(0, 12), L: K((v.jc || {}).L).slice(0, 12) }, cnt: K(v.cnt).slice(0, 12), text: tcut(String(v.text || ''), 200) };
    Object.keys(v.icnt || {}).slice(0, 40).forEach(k => { const n = Math.round(Number(toEnD(String(v.icnt[k])))); if (n > 0 && n < 1000) o.icnt[K(k)] = n; });
    const sp = (Array.isArray(v.sp) ? v.sp : []).slice(0, 20).map(r => ({ k: tcut(r && r.k, 8), b: tcut(r && r.b, 40), d: tcut(r && r.d, 12), l: tcut(r && r.l, 12) })).filter(r => r.k || r.b || r.d || r.l); if (sp.length) o.sp = sp;
    const ln = tcut(String(((v.ip || {}).ln) || '').trim(), 200); if (ln) o.ip = { ln };
    if (o.sel.length || o.isel.length || Object.keys(o.icnt).length || o.jc.U || o.jc.L || o.cnt || o.text || sp.length || ln) out[id] = o; }
  return out;
};
