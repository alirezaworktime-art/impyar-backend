/* ---- treatment and quality ---- */
MR.imp = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f), rows = [];
  P.forEach(p => p.ses.forEach(s => { const d = mrDay(s.at); if (mrIn(d, q)) rows.push({ day: d, pid: p.i, doc: s.by || p.doc || '', imp: s.imp.map(m => [m.b, m.sys, m.d, m.l]) }); }));
  return { rows };
};
MR.fail = async (db, q) => {
  const r = await invReport(db, { kind: 'fail', from: q.from, to: q.to, f: q.f && q.f.doc ? { doc: q.f.doc } : {}, p: {} }, 'manager'); if (!r || r.ok === false) return r;
  return { rows: (r.rows || []).map(x => ({ day: x.day, b: x.b, sys: x.sys, d: x.d, l: x.l, doc: x.doc, supName: x.supName || '', failed: x.failed ? 1 : 0, ttf: x.ttf == null ? null : x.ttf })), placed: r.placed, failed: r.failed, rate: r.rate };
};
MR.prost = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f).filter(p => p.pr && Array.isArray(p.pr.log)), S = {}, T = {}, R = {};
  P.forEach(p => { const L = p.pr.log.filter(x => x && x.k && x.at), ty = PR2_TYPES.includes(p.pr.type) ? p.pr.type : 'fix', runs = [];
    L.forEach(x => { if (!runs.length || runs[runs.length - 1].k !== x.k) runs.push({ k: x.k, at: x.at }); });
    let act = false; runs.forEach((r, i) => { if (!mrIn(mrDay(r.at), q)) return; act = true; const nx = runs[i + 1]; if (!nx || ['done', 'fail', 'pause'].includes(r.k)) return; const d = mrDays(r.at, nx.at); if (d !== null) (S[r.k] || (S[r.k] = [])).push(d); });
    if (act) Object.entries(p.pr.redo || {}).forEach(([k, n]) => mrAdd(R, k, { n: Number(n) || 0, pl: 1 }));
    if (p.pdone && mrIn(mrDay(p.pdone), q)) (T[ty] || (T[ty] = [])).push(runs[0] ? mrDays(runs[0].at, p.pdone) : null); });
  return { stages: Object.entries(S).map(([k, a]) => Object.assign({ k, l: EV_PR[k] || k }, mrStat(a))), types: Object.entries(T).map(([k, a]) => Object.assign({ k, l: PR2_TL[k] || k }, mrStat(a))), redo: Object.values(R).map(x => Object.assign(x, { l: EV_PR[x.k] || x.k })) };
};
MR.prosnow = async (db, q) => {
  const ALL = filterReportPlans(await loadReportPlans(db), q.f), P = ALL.filter(p => p.pr && p.pr.stage && p.pr.stage !== 'done'), A = {}, now = new Date().toISOString();
  P.forEach(p => { const d = mrDays(p.pr.at || '', now), ty = PR2_TYPES.includes(p.pr.type) ? p.pr.type : 'fix'; mrAdd(A, p.pr.stage, { n: 1, days: d || 0, d30: d > 30 ? 1 : 0, d60: d > 60 ? 1 : 0, d90: d > 90 ? 1 : 0, ['t_' + ty]: 1 }); });
  const open = ALL.filter(p => p.pr && p.pr.stage === 'done' && p.pr.repair).length;
  return { rows: Object.values(A).map(x => Object.assign(x, { l: EV_PR[x.k] || x.k, avg: x.n ? Math.round(x.days / x.n * 10) / 10 : null })), types: PR2_TL, repairOpen: open };
};
MR.lab = async (db, q) => {
  const L = (await db.prepare(`SELECT plan, st, data, due, created, upd, log FROM labs WHERE created>=? AND created<?`).bind(tehStart(q.from), tehStart(addDays(1, q.to))).all()).results, td = tehranDay(), A = {}, ta = [], K = {};
  L.forEach(l => { const lg = parse(l.log, []) || [], d = parse(l.data, {}) || {}, rd = (lg.find(x => x && (x.st === 'ready' || x.k === 'ready')) || {}).at || (l.st === 'done' ? l.upd : ''), redo = lg.filter(x => x && (x.st === 'redo' || x.k === 'redo')).length || (Number(d.redo) || 0);
    const t = rd ? mrDays(l.created, rd) : null; if (t !== null) ta.push(t); const ontime = rd && l.due ? (mrDay(rd) <= l.due ? 1 : 0) : 0, late = !['ready', 'done', 'cancel'].includes(l.st) && l.due && l.due < td ? 1 : 0;
    mrAdd(A, mrDay(l.created), { n: 1, done: l.st === 'done' ? 1 : 0, cancel: l.st === 'cancel' ? 1 : 0, open: ['done', 'cancel'].includes(l.st) ? 0 : 1, ready: rd ? 1 : 0, ontime, redo: redo ? 1 : 0, redon: redo, late, tsum: t || 0, tn: t !== null ? 1 : 0 });
    mrAdd(K, d.type || d.kind || d.mat || 'نامشخص', { n: 1, redo: redo ? 1 : 0, tsum: t || 0, tn: t !== null ? 1 : 0 }); });
  return { rows: Object.values(A).map(x => Object.assign(x, { day: x.k })), turn: mrStat(ta), kinds: Object.values(K) };
};
MR.rpr = async (db, q) => {
  const P = filterReportPlans(await loadReportPlans(db), q.f).filter(p => p.pr), A = {}, now = new Date().toISOString();
  P.forEach(p => { const L = [].concat(p.pr.repairs || [], p.pr.repair ? [p.pr.repair] : []); L.forEach(r => { if (!mrIn(mrDay(r.at), q)) return; const k = PR2_REP[r.kind] || r.kind || 'نامشخص', fixed = r.res === 'fixed', lab = !!r.lab, open = !r.end;
    mrAdd(A, k, { n: 1, fixed: fixed ? 1 : 0, lab: lab ? 1 : 0, open: open ? 1 : 0, rd: r.end ? (mrDays(r.at, r.end) || 0) : 0, rn: r.end ? 1 : 0, sd: p.pdone ? (mrDays(p.pdone, r.at) || 0) : 0, sn: p.pdone ? 1 : 0 }); void now; }); });
  const del = P.filter(p => p.pdone && mrIn(mrDay(p.pdone), q)).length;
  return { rows: Object.values(A), delivered: del };
};