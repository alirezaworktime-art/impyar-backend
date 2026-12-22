/* ---- fix6b: business-logic fixes (review-logic2 A1–A9, B1, B6) ---- */
const FX6_STALE = 'این پرونده در این فاصله تغییر کرده است؛ دوباره باز کنید.';
/* A1: the surgery login gets cs / cp = 100 when a cash-amount plan was paid in full (the discounted total), so its cost is on the same basis */
function setSurgeryPaidShare(d, p) {
  const c = String(d && d.pay && d.pay.cash != null ? d.pay.cash : '').trim(); if (!c) return;
  const C = Number(toEnD(c).replace(/[^\d]/g, '')) || 0, T = Number(d.ctot) || 0;
  if (T > 0 && C >= T) { p.cs = '100'; p.cp = '100'; } else { p.cs = '0'; p.cp = '0'; }
}
/* A4: version the form was opened with (data.updatedAt) */
async function checkPlanVersion(db, rec) {
  if (!rec || !rec.data || typeof rec.data !== 'object') return {};
  const v = rec.data._v, sgd = rec.data.sgDiff; delete rec.data._v; delete rec.data.sgDiff;
  const row = rec.id ? await getRow(db, String(rec.id)) : null, od = row ? (parse(row.data, {}) || {}) : {};
  if (row && typeof v === 'string' && String(od.updatedAt || '') !== v) return { err: { ok: false, stale: 1, error: FX6_STALE } };
  if (od.fx6b && rec.data.fx6b === undefined) rec.data.fx6b = od.fx6b;
  return { row, sgd: sgd === 'zero' ? 'zero' : '' };
}
/* save, confirm: the A4 / A2 / A3 wrapper layers were folded into finance/021-pros2.js (step2 batch 13) */
/* A3: the consultant said the new plan already contains the earlier surgery difference */
async function clearSurgeryDifference(db, id, req) {
  const o = await getRow(db, String(id || '')); if (!o) return; const sg = parse(o.surg, null); if (!sg || !Number(sg.diff)) return;
  const now = nowIso(), from = Number(sg.diff) || 0;
  sg.fx6z = { at: now, from, settled: Number(sg.settledDiff) || 0, planned: Number(sg.planned) || 0, by: tcut((req._user && req._user.name) || req.by, 60) };
  sg.diff = 0; sg.settledDiff = 0; sg.planned = Number(o.total) || 0;
  await db.batch([db.prepare("UPDATE plans SET surg=?, settle=CASE WHEN settle='pending' THEN '' ELSE settle END WHERE id=?").bind(JSON.stringify(sg), o.id),
    db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, now, tcut((req._user && req._user.name) || req.by, 60), req._role || 'consultant', 'fx6z', 'fin', 'اختلاف هزینه‌ی جراحی قبلی صفر شد (در طرح تازه آمده)', 'اختلاف قبلی ' + from + ' تومان'), bump(db)]);
}
/* A4: every plan the client opens carries its version (queue also reaches the client through ping) */
const fx6bTag = d => { if (d && typeof d === 'object') d._v = String(d.updatedAt || ''); };