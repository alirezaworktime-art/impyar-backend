/* ---- m11 (owner, 2026-11-11): pontics on the surgery day are the surgeon's (never split to assistants) and get a «پوینتیک» line on the visit bill ---- */
try { if (!P5_SOLO.includes('pon')) P5_SOLO.push('pon'); } catch (e) { }
finSuggest0 = (orig => async function (db, req) {
  const r = await orig.apply(this, arguments); if (!r || r.ok === false || !Array.isArray(r.lines)) return r;
  try {
    const o = await getRow(db, req.id); if (!o) return r; const day = isDay(req.day) ? req.day : tehranDay(), sg = parse(o.surg, {}) || {}, d = parse(o.data, {}) || {}, h = d.h || {}, s = await settings(db);
    let n = 0, by = '';
    for (const ses of (sg.sessions || [])) { if (tehranDay(ses.at) !== day) continue; const x = (ses.s || {}).pon; if (!x) continue; const k = Array.isArray(x.sel) ? x.sel.length : Object.values(x.sel || {}).filter(Boolean).length; if (k) { n += k; by = by || ses.by || ''; } }
    if (!n) return r;
    const [sv, pe] = await db.batch([db.prepare("SELECT * FROM fin_svc WHERE active=1"), db.prepare('SELECT * FROM fin_payee WHERE active=1')]);
    const svc = sv.results.find(x => normN(x.name) === normN('پوینتیک')); if (!svc || r.lines.some(l => l.svc === svc.id)) return r;
    const payee = nm => { const k = normN(nm); return k ? pe.results.find(p => normN(p.name) === k || (k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name))))) : null; };
    const w = payee(by) || payee(s.surgeon) || payee(h.doc);
    r.lines.push({ svc: svc.id, name: svc.name, qty: n, payee: w ? w.id : '', why: 'پوینتیک (جراح)' });
  } catch (e) { }
  return r;
})(finSuggest0);
