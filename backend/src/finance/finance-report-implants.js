/* ---- m5 (owner 2026-11-10): «مالی» — implants used in the period: date, patient, file number, tooth, brand, system, diameter, length (fixtures that went back to the store are taken off) */
async function getFinanceReport(db, req, role) {
  const r = await getFinanceReportCore(db, req, role);
  /* m49a: each implant row carries the kind of the fixture (rs: new / redo / fail), read from the surgery session of that tooth */
  try { if (r && r.ok && r.imp && Array.isArray(r.imp.rows) && r.imp.rows.length) {
    const ids = [...new Set(r.imp.rows.map(x => x.id).filter(Boolean))], M = {};
    for (let i = 0; i < ids.length; i += 80) { const part = ids.slice(i, i + 80);
      const q = await db.prepare('SELECT id, surg FROM plans WHERE id IN (' + part.map(() => '?').join(',') + ')').bind(...part).all();
      for (const p of (q.results || [])) { const sg = parse(p.surg, null), T = M[p.id] = {};
        ((sg && sg.sessions) || []).forEach(ss => { const d = String((ss && ss.at) || '').slice(0, 10); Object.keys((ss && ss.imp) || {}).forEach(k => { const m = ss.imp[k] || {}, kk = String(k).replace(/b+$/, ''); (T[kk] = T[kk] || []).push({ d, rs: m.rs === 'fail' ? 'fail' : (m.rs === 'redo' || Number(m.ri) > 0) ? 'redo' : 'new' }); }); }); } }
    r.imp.rows.forEach(x => { let rs = x.fail && !x.second ? 'fail' : 'new'; const L = (M[x.id] || {})[x.tooth];
      if (L && L.length) { let best = L[0], bd = Infinity; const t0 = Date.parse(x.day); L.forEach(c => { const dd = Math.abs(Date.parse(c.d) - t0); if (dd < bd) { bd = dd; best = c; } }); rs = best.rs; }
      if (x.second) rs = 'new'; x.rs = rs; });
  } } catch (e) { console.error('m49a imp', e && e.message); }
  return r;
}
/* the ops of getFinanceReport (m35, m33) and the original getFinanceReport body (only called by getFinanceReport above) */
async function getFinanceReportCore(db,req,role) {
  /* m35: doctor-share report */ if (req && req.op === 'drRxc') return setPrescriptionTrackingCode(db, req, role); if (req && /^dr(Rep|Map|MapSave)$/.test(String(req.op || ''))) return runDoctorServiceReportOp(db, req, role);
  /* m33: patient info / delete / trash / restore */ if (req && /^pt(Info|Del|Trash|Rest)$/.test(String(req.op || ''))) return handleDeletedPatients(db, req, role);
  const r = await getFinanceReportBase(db, req, role); if (!r || !r.ok) return r;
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
