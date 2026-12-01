/* ---- pf1 (owner, 2026-11-06): speed for 10,000 files without changing results —
   (1) the file-number check uses its index (SQLite does not pick the partial JSON index by itself: 220 ms → 0 ms);
   (2) the manager dashboard gets compact data: payments summed per day, only waiting cheques that are late (plus one total),
   only open lab orders, plan rows as arrays with a string table; appointments / tasks (unused by the dashboard) are dropped.
   The client rebuilds the old shape, so the dashboard code and its numbers stay exactly the same. ---- */
stats = async function (db) {
  const td = tehranDay();
  const [pl, ok, cq, lb] = await db.batch([
    db.prepare('SELECT id, status, createdAt, doneAt, total, queue, surgN, settle, data, surg, pros, lost FROM plans'),
    db.prepare("SELECT (kind='chq') c, CASE WHEN kind='chq' THEN due ELSE substr(at,1,10) END d, SUM(amount) s FROM pays WHERE st='ok' GROUP BY 1, 2"),
    db.prepare("SELECT due, amount, plan FROM pays WHERE kind='chq' AND st='wait' ORDER BY rowid"),
    db.prepare("SELECT st, due, name, plan FROM labs WHERE st IS NULL OR st NOT IN ('done','cancel') ORDER BY rowid")]);
  const S = [], SI = new Map(), si = v => { if (v === undefined) return -1; const k = v === null ? '\u0000null' : String(v); let i = SI.get(k); if (i === undefined) { i = S.length; S.push(v); SI.set(k, i); } return i; };
  const plans = pl.results.map(o => {
    const d = parse(o.data, {}), h = d.h || {}, sg = parse(o.surg, null) || {}, pr = parse(o.pros, null) || {}, lost = parse(o.lost, null);
    const imp = (sg.sessions || []).reduce((a, s) => a + Object.keys(s.imp || {}).length, 0);
    return [si(o.status), si(o.createdAt || ''), si(o.doneAt || ''), Number(o.total) || 0, si(d.brand || ''), si(h.doc || ''), si(h.ref || ''), si(h.city || ''), Number(o.surgN) || 0, si(pr.stage || ''), si(((sg.sessions || [])[0] || {}).savedAt || ''), imp, Number(sg.diff) || 0, si(lost ? (lost.cr || lost.r || '') : ''), si(lost ? lost.at : '')];
  });
  let wait = 0; const late = []; for (const p of cq.results) { if (p.due < td) late.push([p.due, p.amount, p.plan]); else wait += Number(p.amount) || 0; }
  return { ok: true, v: 2, at: nowIso(), today: td, S, plans, okd: ok.results.map(r => [r.c ? 1 : 0, r.d, r.s]), late, wait, labs: lb.results.map(l => [l.st, l.due, l.name, l.plan]) };
};
