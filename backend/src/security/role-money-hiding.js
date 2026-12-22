/* ---- patch-walk: hide money fields from roles that must not see them ----
   doctor: no payment terms (pay). surgery: no payment schedule (only the discount keys the surgery sheet needs to net the actual cost).
   full (PDF for surgery/doctor): also blank every tariff (price / brand prices) — the finance-free PDF does not use them. */
function stripSectionPrices(S) {
  if (!S || typeof S !== 'object') return S;
  const o = {};
  for (const k in S) { const v = S[k]; if (v && typeof v === 'object' && !Array.isArray(v) && ('price' in v || 'bp' in v)) { const c = Object.assign({}, v); if ('price' in c) c.price = ''; if (c.bp && typeof c.bp === 'object') { const b = {}; for (const z in c.bp) b[z] = ''; c.bp = b; } o[k] = c; } else o[k] = v; }
  return o;
}
function hideMoney(d, role, full) {
  if (!d || typeof d !== 'object') return d;
  const o = Object.assign({}, d);
  if (role === 'surgery' && !full && o.pay && typeof o.pay === 'object') { const p = {}; for (const k of ['disc', 'cs', 'cp']) if (o.pay[k] !== undefined && String(o.pay[k]).trim() !== '') p[k] = o.pay[k]; setSurgeryPaidShare(o, p); /* fix6b A1 */ if (Object.keys(p).length) o.pay = p; else delete o.pay; }
  else delete o.pay;
  if (full) { o.s = stripSectionPrices(o.s); if (o.s2) o.s2 = stripSectionPrices(o.s2); if (Array.isArray(o.sx)) o.sx = o.sx.map(stripSectionPrices); }
  return o;
}