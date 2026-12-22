/* ---------- xl: the clinic's Excel (sabt) reports inside accounting ---------- */
// the 9 services of the Excel that the default catalogue did not have (ids follow the 50 defaults)
const XL_SVC = [['آلوئولوپلاستی2', 's', 0], ['فيل اوليه', 's', 0], ['خدمات 3', 'o', 0], ['خدمات 4', 'o', 0], ['خدمات 5', 'o', 0], ['خدمات 6', 'o', 0], ['خدمات 7', 'o', 0], ['خدمات 8', 'o', 0], ['خدمات 9', 'o', 0]];
let XL_SEEDED = false;
async function seedExcelServices(db) {
  if (XL_SEEDED) return; XL_SEEDED = true;
  const ops = XL_SVC.map(([n, c, p], i) => db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,1)').bind('sv' + (50 + i), n, c, p, 'doctor', 50 + i));
  ops.push(db.prepare(`INSERT OR IGNORE INTO fin_fee (svc,payee,amount) SELECT 'sv50', id, 0 FROM fin_payee WHERE kind='doctor' AND 1=0`));
  await db.batch(ops);
}
const XL_RS = { new: 'جديد', redo: 'کاشت مجدد', fail: 'فيل اوليه' };
const formatImplantSize = m => m ? [m.d ? String(m.d) : '', m.l ? String(m.l) : ''].filter(Boolean).join('×') : '';
async function buildDoctorServiceExcelReport(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), s = await settings(db);
  const [iv, pl] = await db.batch([db.prepare(`SELECT id, no, day, party, pname, lines FROM fin_inv WHERE st='ok' AND day>=? AND day<=? ORDER BY day`).bind(from, to),
    db.prepare(`SELECT id, name, nid, data, surg FROM plans WHERE surg IS NOT NULL AND surg<>'' AND surg<>'null'`)]);
  /* 1 + 3: «گزارش پزشکان و خدمات» (sum of مبلغ کل = qty × doctor tariff, service × doctor) and «دستمزد پزشکان تخصصی» */
  const M = {}, D = {}, SV = {}, docs = new Set();
  iv.results.forEach(v => parse(v.lines, []).forEach(l => { const dn = l.pname || 'کلینیک', fee = Number(l.xfee !== undefined ? l.xfee : l.fee) || 0; docs.add(dn); SV[l.name] = 1;
    const m = M[l.name] = M[l.name] || { svc: l.name, c: {}, tot: 0, n: 0 }; m.c[dn] = (m.c[dn] || 0) + fee; m.tot += fee; m.n += Number(l.qty) || 0;
    const d = D[dn] = D[dn] || { doc: dn, rows: 0, n: 0, fee: 0, amt: 0, pats: new Set() }; d.rows++; d.n += Number(l.qty) || 0; d.fee += (l.xfee === undefined && l.feeNet !== undefined && l.feeNet !== null ? Number(l.feeNet) || 0 : fee); /* sec8 X3 */ d.amt += Number(l.amt) || 0; d.pats.add(v.party); }));
  const docList = [...docs].sort((a, b) => a.localeCompare(b, 'fa'));
  const matrix = Object.values(M).sort((a, b) => a.svc.localeCompare(b.svc, 'fa'));
  const perDoc = Object.values(D).map(d => ({ doc: d.doc, rows: d.rows, n: d.n, fee: d.fee, amt: d.amt, pats: d.pats.size })).sort((a, b) => b.fee - a.fee);
  /* 2 + 4: «گزارش تعداد فیکسچر» and «آرشيو ايمپلنت» from the surgery sessions (one row per fixture) */
  const arch = [], FX = {};
  pl.results.forEach(o => { const sg = parse(o.surg, {}) || {}, d = parse(o.data, {}) || {}, h = d.h || {};
    (sg.sessions || []).forEach(ses => { const day = tehranDay(ses.at || ses.savedAt); if (!day || day < from || day > to) return;
      const S = ses.s || {}, aox = S.aox && S.aox.sel ? S.aox.sel : {};
      Object.entries(ses.imp || {}).forEach(([k, m]) => { if (!m) return; const size = formatImplantSize(m), brand = [m.b, m.sys].filter(Boolean).join(' ');
        arch.push({ day, plan: o.id, name: o.name || h.name || '', nid: o.nid || h.nid || '', phone: h.phone || '', doc: s.surgeon || h.doc || '', kind: aox[k] ? 'All on X' : 'ایمپلنت', tooth: k, rs: XL_RS[m.rs] || XL_RS.new, brand, size, note: m.ht ? (m.ht === 'heal' ? 'هیلینگ اباتمنت' : 'کاور اسکرو') + (m.hs ? ' ' + m.hs : '') : '', n: ses.n || 0 });
        const key = brand + '|' + size, f = FX[key] = FX[key] || { brand, size, n: 0, new: 0, redo: 0, fail: 0 }; f.n++; f[m.rs === 'redo' || m.rs === 'fail' ? m.rs : 'new']++; if (m.rs === 'fail' && Number(m.rep)) { const s2 = readReplacementFixture(m) || m, b2 = [s2.b, s2.sys].filter(Boolean).join(' '), z2 = formatImplantSize(s2), k2 = b2 + '|' + z2, g2 = FX[k2] = FX[k2] || { brand: b2, size: z2, n: 0, new: 0, redo: 0, fail: 0 }; g2.n++; g2.new++; } /* m44a: the fixture placed after the failed one */ }); }); });
  arch.sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0);
  const fixtures = Object.values(FX).sort((a, b) => a.brand.localeCompare(b.brand, 'fa') || a.size.localeCompare(b.size, 'en', { numeric: true }));
  const sizes = {}; fixtures.forEach(f => sizes[f.size] = (sizes[f.size] || 0) + f.n);
  return { ok: true, from, to, docs: docList, matrix, perDoc, fixtures, sizes: Object.entries(sizes).map(([size, n]) => ({ size, n })).sort((a, b) => a.size.localeCompare(b.size, 'en', { numeric: true })), arch };
}