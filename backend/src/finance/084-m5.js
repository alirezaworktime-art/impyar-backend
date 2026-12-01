/* ---- m5 (owner 2026-11-10): «مالی» — implants used in the period: date, patient, file number, tooth, brand, system, diameter, length (fixtures that went back to the store are taken off) */
async function m1Rep(db,req,role) {
  const r = await m1Rep0(db, req, role); if (!r || !r.ok) return r;
  try {
    const q = await db.prepare(`SELECT m.id, m.day, m.at, m.type, m.delta, m.note, m.ref, m.refName, m.item, i.b, i.sys, i.d, i.l, CASE WHEN json_valid(p.data) THEN COALESCE(json_extract(p.data,'$.h.file'), json_extract(p.data,'$.h.pfile')) END fno, p.name pname FROM inv_moves m JOIN inv_items i ON i.id=m.item LEFT JOIN plans p ON p.id=m.ref WHERE i.kind='fix' AND m.type IN ('use','ret') AND COALESCE(m.ref,'')<>'' AND m.day>=? AND m.day<=? ORDER BY m.day, m.at`).bind(r.from, r.to).all();
    const use = [], back = {};
    for (const x of q.results) { if (x.type === 'ret') { const k = x.ref + '|' + x.item; back[k] = (back[k] || 0) + Math.max(1, Number(x.delta) || 1); continue; } const n = -(Number(x.delta) || 0); if (n <= 0) continue; use.push(Object.assign(x, { n })); }
    for (let i = use.length - 1; i >= 0; i--) { const x = use[i], k = x.ref + '|' + x.item; if (back[k] > 0) { back[k] -= x.n; use.splice(i, 1); } }
    r.imp = { n: use.reduce((a, x) => a + x.n, 0), rows: use.slice(0, 5000).map(x => { const t = /دندان\s*([A-Z]{2}\d+b*)/.exec(x.note || ''); return { id: x.ref || '', second: /فیکسچر دوم/.test(x.note || '') ? 1 : 0, day: x.day, pat: x.pname || x.refName || '', file: x.fno || '', tooth: t ? t[1].replace(/b+$/, '') : '', b: x.b || '', sys: x.sys || '', d: x.d || '', l: x.l || '', n: x.n, paper: /پرونده‌ی کاغذی/.test(x.note || '') ? 1 : 0, fail: /فیل/.test(x.note || '') ? 1 : 0 }; }) };
  } catch (e) { console.error('m5 imp', e && e.message); r.imp = { n: 0, rows: [], err: 1 }; }
  return r;
}

/* m6: client only */

/* m7: client only */

/* m8: client only */

/* m9: client only */
