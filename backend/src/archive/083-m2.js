/* ---- m2 (owner 2026-11-10): paper files — All on X / overdenture lines keep their bases (teeth + brand/size per base) and the overdenture counts jaws; the file kind «کامل / فقط ایمپلنت / فقط پروتز» (data.arc.only, data.h.iOnly / pOnly) with the rules of the main form. */
const M2_AX = { aox: 1, ovd: 1 };
const M2_NO_I = { pros: 1, crw: 1, tmp: 1 };
const M2_NO_P = { ext: 1, ext2: 1, ext3: 1, imp: 1, gbr1: 1, gbr2: 1, gbr3: 1, gbr4: 1, sino1: 1, sino2: 1, sinc1: 1, sinc2: 1, alv1: 1, alv2: 1, alv3: 1, hard1: 1, hard2: 1, hard3: 1, tn1: 1, tn2: 1, tn3: 1, sgd: 1, sub: 1, vip: 1, ram: 1, unc: 1, fgg: 1, reimp: 1 };
function a6Lines(L,td) {
  const r = a6Lines0(L, td); if (!r || r.err || !Array.isArray(L)) return r;
  r.lines.forEach((o, i) => { const x = L[i]; if (!x) return;
    /* «فیل اولیه»: the flag per tooth; the failed implants of a session can carry their own tariff (fp) */
    if ((o.k === 'imp' || o.k === 'sub' || o.k === 'reimp') && x.imp && typeof x.imp === 'object') { let nf = 0; o.teeth.forEach(t => { const m = x.imp[t]; if (m && m.f && o.imp[t]) { o.imp[t].f = 1; nf++; } });
      if (nf && x.fp !== undefined && x.fp !== null && x.fp !== '') { o.fp = a6Amt(x.fp); o.amt = (o.n - nf) * o.price + nf * o.fp; } }
    if (!M2_AX[o.k]) return;
    if (x.imp && typeof x.imp === 'object') o.imp = Object.fromEntries(o.teeth.map(t => { const m = x.imp[t]; return m && typeof m === 'object' ? [t, Object.assign({ b: tcut(m.b, 60), d: tcut(fxNum(m.d), 8), l: tcut(fxNum(m.l), 8) }, m.f ? { f: 1 } : {})] : null; }).filter(Boolean));
    if (o.k === 'ovd' && o.teeth.length) { const j = new Set(o.teeth.map(t => t.slice(0, 1))).size || 1; o.n = j; o.amt = o.n * o.price; } });
  return r;
}
async function arc6Save(db, req, role) {
  const a = req && req.arc && typeof req.arc === 'object' ? req.arc : null, only = a && ['i', 'p'].includes(a.only) ? a.only : '';
  if (a && only && Array.isArray(a.lines)) { const N = only === 'i' ? M2_NO_I : M2_NO_P; const bad = a.lines.find(l => l && N[l.k]); /* «فقط پروتز»: the page sends no implant line for All on X / overdenture */
    if (bad) return { ok: false, error: (only === 'i' ? 'فقط ایمپلنت' : 'فقط پروتز') + ': درمان «' + bad.k + '» در این نوع درمان نیست.' }; }
  const r = await arc6Save1(db, req, role);
  if (r && r.ok && r.id && a) { try { const o = await getRow(db, r.id); if (o) { const d = parse(o.data, {}) || {}; d.arc = d.arc || {}; d.h = d.h || {};
    const was = d.arc.only || ''; d.arc.only = only; if (only === 'i') { d.h.iOnly = 1; delete d.h.pOnly; } else if (only === 'p') { d.h.pOnly = 1; delete d.h.iOnly; } else { delete d.h.iOnly; delete d.h.pOnly; }
    if (was !== only || only) await db.batch([db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(d), o.id), bump(db)]); } } catch (e) { console.error('m2 only', e && e.message); } }
  return r;
}

/* «فیل اولیه» in the implant sessions of a paper file (rs = fail, counted by the failure reports; the fixture still leaves the store) */
function a6Sessions(lines,now,hdoc) {
  const S = a6Sessions0(lines, now, hdoc);
  try { S.forEach(ses => { const day = String(ses.at || '').slice(0, 10), used = {};
    lines.filter(l => l.day === day && (l.k === 'imp' || l.k === 'sub' || l.k === 'reimp')).forEach(l => (l.teeth || []).forEach(t => { if (!((l.imp || {})[t] || {}).f) return;
      const k = Object.keys(ses.imp || {}).find(x => !used[x] && x.replace(/b+$/, '') === t); if (!k) return; used[k] = 1; ses.imp[k].rs = 'fail'; ses.imp[k].note = 'پرونده‌ی کاغذی — فیل اولیه'; })); }); } catch (e) { console.error('m2 fail', e && e.message); }
  return S;
}

/* m4: client only */
