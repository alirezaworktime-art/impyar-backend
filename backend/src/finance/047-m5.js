/* ---- M5: the doctors' discount is shared only over lines with a doctor share; the remainder goes to the last of those ---- */
{ const _ic = finInvCalc; finInvCalc = async (db, x) => {
  const c = await _ic(db, x); if (!c || c.err || !Array.isArray(c.lines)) return c;
  const L = c.lines.filter(l => (Number(l.fee) || 0) > 0), feeSum = L.reduce((s, l) => s + l.fee, 0), dd = Number(c.discD) || 0;
  c.lines.forEach(l => { l.feeNet = Number(l.fee) || 0; });
  if (dd > 0 && feeSum > 0) { let left = Math.min(dd, feeSum);
    L.forEach((l, i) => { let s = i === L.length - 1 ? left : Math.round(dd * l.fee / feeSum); s = Math.max(0, Math.min(s, l.fee, left)); l.feeNet = l.fee - s; left -= s; });
    for (const l of L.slice().reverse()) { if (left <= 0) break; const s = Math.min(l.feeNet, left); l.feeNet -= s; left -= s; } }
  c.fees = c.lines.reduce((s, l) => s + l.feeNet, 0); return c; }; }
{ const _is = finInvSave; finInvSave = async (db, req, role) => {
  await fx7Init(db); const x = req.inv || {};
  const e = fx7AmtList(x.pays, 'دریافت') || fx7AmtErr(x.discC, 'تخفیف کلینیک') || fx7AmtErr(x.discD, 'تخفیف پزشک') || fx7AmtErr(x.parts, 'فروش قطعات'); if (e) return { ok: false, error: e };
  const P = Array.isArray(x.pays) ? x.pays.filter(p => p && p.amount) : [];
  if (P.length && role !== 'accountant' && await fx7Closed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) };
  for (const p of P) if (p.kind === 'card' && !p.pos && !FIN1_ACC.includes(p.acct)) return { ok: false, error: 'کارتخوان (یا حساب کارت‌به‌کارت) را انتخاب کنید.' };
  const pays = []; for (const p of (Array.isArray(x.pays) ? x.pays : [])) pays.push(await fx7MapPay(db, p));
  const out = await _is(db, Object.assign({}, req, { inv: Object.assign({}, x, { pays }) }), role); FX7_X = null;
  if (out && out.ok && x.plan) { try { await fx7FixXfer(db, String(x.plan)); } catch (z) { } }
  return out; }; }
{ const _iv = finInvVoid; finInvVoid = async (db, req) => { const r = await _iv(db, req); FX7_X = null; return r; }; }
{ const _iv4 = fx4InvVoid; fx4InvVoid = async (db, req) => { const r = await _iv4(db, req); FX7_X = null; return r; }; }
