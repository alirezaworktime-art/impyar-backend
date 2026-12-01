/* ---- M1 + B1: the implied earlier payment of a paper file is fixed from the payments made before the file was entered;
   payments made later lower the debt (a settled file then shows a credit) ---- */
arc6Sync = async function (db, id) {
  const o = await getRow(db, String(id || '')); if (!o) return; const d = parse(o.data, {}) || {}, a = d.arc; if (!a || !a.v6) return;
  const entry = tehranDay(a.at || o.createdAt) || tehranDay();
  const p = await db.prepare(`SELECT kind, amount, st, at FROM pays WHERE plan=? AND st<>'del'`).bind(o.id).all();
  let paid = 0; for (const x of p.results) { if (!(x.kind === 'arc' || tehranDay(x.at) < entry)) continue; const v = Number(x.amount) || 0; if (x.st === 'ok') paid += v; else if (x.st === 'wait' && x.kind === 'chq') paid += v; }
  const net = Number(a.net) || 0, rem = a.rem == null || a.rem === '' ? null : Number(a.rem) || 0;
  const imp = a.settled ? Math.max(0, net - paid) : rem != null ? Math.max(0, net - paid - rem) : 0, m22want = paid + (!a.settled && rem != null ? rem : 0), vt = Math.max(net - imp, m22want > net ? m22want : 0), m22over = vt - (net - imp);
  if (a.imp === imp && a.vt === vt && (Number(a.over) || 0) === m22over && (d.fx4c || Number(o.total) === vt)) return;
  a.imp = imp; a.vt = vt; a.over = m22over;
  const ops = [db.prepare('UPDATE plans SET data=?, updatedAt=? WHERE id=?').bind(JSON.stringify(d), nowIso(), o.id), bump(db)];
  if (!d.fx4c) ops.push(db.prepare('UPDATE plans SET total=? WHERE id=?').bind(vt, o.id));
  await db.batch(ops); FIN_FP = ''; FIN_SYNC_AT = 0;
};
{ const _as = arc6Save; arc6Save = async (db, req, role) => { const a = (req && req.arc) || {};
  const e = fx7AmtList(a.pays, 'پرداخت') || fx7AmtErr(a.rem, 'مانده‌ی بدهی') || (Array.isArray(a.lines) ? a.lines.map(l => l && fx7AmtErr(l.price, 'تعرفه')).find(Boolean) : '') || '';
  if (e) return { ok: false, error: e }; return _as(db, req, role); }; }
