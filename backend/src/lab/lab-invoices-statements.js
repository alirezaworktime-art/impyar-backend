/* moein / invoices */
const getLabAccountBalance = async (db, acct) => { const a = await db.prepare(`SELECT COALESCE(SUM(total),0) s FROM lab_inv WHERE acct=? AND st<>'void'`).bind(acct).first(), p = await db.prepare('SELECT COALESCE(SUM(amount),0) s FROM lab_pay WHERE acct=? AND del=0').bind(acct).first(); return { deb: a.s, cred: p.s, bal: a.s - p.s }; };
/* M6: invoice discount is taken before VAT */
async function recalcLabGroupInvoice(db, fid) {
  const f = await db.prepare('SELECT * FROM lab_fac WHERE id=?').bind(fid).first(); if (!f) return;
  const r = await db.prepare(`SELECT COALESCE(SUM(total),0) s FROM lab_inv WHERE fac=? AND st<>'void' AND COALESCE(kind,'')<>'fdisc'`).bind(fid).first(), S = await loadLabSettings(db);
  const disc = Math.min(Number(f.disc) || 0, r.s), dv = Math.round(disc * (Number(S.vat) || 0) / 100), cut = Math.min(r.s, disc + dv);
  await db.batch([db.prepare('UPDATE lab_fac SET sum=?, disc=?, total=? WHERE id=?').bind(r.s, disc, r.s - cut, fid), db.prepare(`UPDATE lab_inv SET sum=?, vat=?, total=?, upd=? WHERE fac=? AND kind='fdisc'`).bind(-disc, -(cut - disc), -cut, nowIso(), fid)]);
}
const L6_MROW = `SELECT i.*, l.no AS lno, l.name AS lname, l.data AS ldata, l.created AS lcreated, l.due AS ldue, l.st AS lst, (SELECT MAX(done_at) FROM lab_step s WHERE s.lab=i.lab) AS last_at FROM lab_inv i LEFT JOIN labs l ON l.id=i.lab`;
const buildLabStatementRow = r => { const d = parse(r.ldata, {}) || {}, ln = parse(r.lines, []) || [], pt = (d.parts || []).find(p => p.p === r.part);
  return { id: r.id, no: r.no, day: r.day, lab: r.lab, lno: r.lno, lname: r.lname || '', doc: d.doc || '', file: d.file || '', box: d.box || '', shade: d.shade || '', wt: pt ? pt.wt + ' — ' + pt.label : (d.wt || ''), teeth: pt ? pt.teeth : (d.teeth || []), pon: d.pon || [], part: r.part || '', kind: r.kind || '',
    q: ln[0] ? ln[0].q : 0, p: ln[0] ? ln[0].p : 0, t: ln[0] ? ln[0].t : '', lines: ln, mat: r.mat || 0, matinfo: r.matinfo || '', sum: r.sum || 0, dpct: r.dpct || 0, disc: r.disc || 0, vat: r.vat || 0, total: r.total || 0, note: r.note || '', fac: r.fac || null, st: r.st,
    done: d.readyAt || r.last_at || '', created: r.lcreated || '', due: r.ldue || '' }; };
async function getLabStatement(db, req) {
  const acct = String(req.acct || ''), a = await db.prepare('SELECT * FROM lab_acct WHERE id=?').bind(acct).first(); if (!a) return { ok: false, error: 'طرف حساب را انتخاب کنید.' };
  const W = ["i.acct=?", "i.st<>'void'", "i.fac IS NULL", "COALESCE(i.kind,'')<>'fdisc'"], B = [acct];
  if (isDay(req.from)) { W.push('i.day>=?'); B.push(req.from); } if (isDay(req.to)) { W.push('i.day<=?'); B.push(req.to); }
  const rows = (await db.prepare(`${L6_MROW} WHERE ${W.join(' AND ')} ORDER BY i.day, i.no`).bind(...B).all()).results.map(buildLabStatementRow);
  return { ok: true, acct: a, rows, b: await getLabAccountBalance(db, acct) };
}
async function listLabGroupInvoices(db, acct) {
  const a = await db.prepare('SELECT * FROM lab_acct WHERE id=?').bind(acct).first(); if (!a) return { ok: false, error: 'طرف حساب پیدا نشد.' };
  const facs = (await db.prepare(`SELECT f.*, (SELECT COUNT(*) FROM lab_inv i WHERE i.fac=f.id AND COALESCE(i.kind,'')<>'fdisc') AS n FROM lab_fac f WHERE f.acct=? AND f.del=0 ORDER BY f.no DESC`).bind(acct).all()).results;
  const pays = (await db.prepare('SELECT * FROM lab_pay WHERE acct=? AND del=0 ORDER BY day DESC, created DESC').bind(acct).all()).results;
  const chq = pays.filter(p => p.type === 'cheque' || p.method === 'چک').reduce((s, p) => s + p.amount, 0), cash = pays.reduce((s, p) => s + p.amount, 0) - chq;
  const un = await db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM lab_inv WHERE acct=? AND st<>'void' AND fac IS NULL AND COALESCE(kind,'')<>'fdisc'`).bind(acct).first();
  const issued = facs.reduce((s, f) => s + (f.total || 0), 0);
  return { ok: true, acct: a, facs, pays, chq, cash, issued, rem: issued - chq - cash, un: un.n, unSum: un.s, b: await getLabAccountBalance(db, acct) };
}
async function getLabGroupInvoice(db, id) {
  const f = await db.prepare('SELECT * FROM lab_fac WHERE id=?').bind(String(id || '')).first(); if (!f) return { ok: false, error: 'فاکتور پیدا نشد.' };
  const a = await db.prepare('SELECT * FROM lab_acct WHERE id=?').bind(f.acct).first();
  const rows = (await db.prepare(`${L6_MROW} WHERE i.fac=? AND i.st<>'void' AND COALESCE(i.kind,'')<>'fdisc' ORDER BY i.day, i.no`).bind(f.id).all()).results.map(buildLabStatementRow);
  const upto = await db.prepare('SELECT COALESCE(SUM(total),0) s FROM lab_fac WHERE acct=? AND del=0 AND no<=?').bind(f.acct, f.no).first(), pay = await db.prepare('SELECT COALESCE(SUM(amount),0) s FROM lab_pay WHERE acct=? AND del=0').bind(f.acct).first();
  return { ok: true, fac: f, acct: a, rows, set: await loadLabSettings(db), rem: upto.s - pay.s };
}
async function listLabAccountTotals(db, req) {
  const q = tcut(req.q, 60), W = ['1=1'], B = [];
  if (q) { W.push('(a.name LIKE ? OR a.clinic LIKE ? OR a.phone LIKE ?)'); B.push('%' + q + '%', '%' + q + '%', '%' + normalizeLabQuery(q) + '%'); }
  if (normalizeLabQuery(req.facNo)) { W.push('EXISTS (SELECT 1 FROM lab_fac f WHERE f.acct=a.id AND f.del=0 AND f.no=?)'); B.push(Number(normalizeLabQuery(req.facNo)) || -1); }
  const r = (await db.prepare(`SELECT a.id, a.name, a.clinic, a.phone, a.kind, a.code, a.active,
    (SELECT COUNT(*) FROM lab_fac f WHERE f.acct=a.id AND f.del=0) AS nf, (SELECT COUNT(*) FROM lab_inv i WHERE i.acct=a.id AND i.st<>'void' AND i.fac IS NULL AND COALESCE(i.kind,'')<>'fdisc') AS un,
    (SELECT COUNT(*) FROM lab_inv i WHERE i.acct=a.id AND i.st<>'void' AND COALESCE(i.kind,'')<>'fdisc') AS n, (SELECT COALESCE(SUM(total),0) FROM lab_inv i WHERE i.acct=a.id AND i.st<>'void') AS deb,
    (SELECT COALESCE(SUM(amount),0) FROM lab_pay p WHERE p.acct=a.id AND p.del=0) AS cred FROM lab_acct a WHERE ${W.join(' AND ')} ORDER BY (n>0) DESC, a.name`).bind(...B).all()).results;
  return { ok: true, items: (req.has ? r.filter(x => x.n || x.nf) : r).map(x => Object.assign(x, { bal: x.deb - x.cred })) };
}
async function sumLabRowsByGroup(db, req) {
  const acct = String(req.acct || ''), rows = (await db.prepare(`${L6_MROW} WHERE i.acct=? AND i.st<>'void' AND COALESCE(i.kind,'')<>'fdisc' ORDER BY i.day`).bind(acct).all()).results.map(buildLabStatementRow), M = {};
  for (const r of rows) { const k = req.by === 'month' ? String(r.day || '').slice(0, 7) : (r.doc || '—'); M[k] = M[k] || { k, n: 0, teeth: 0, sum: 0 }; M[k].n++; M[k].teeth += (r.teeth || []).length; M[k].sum += r.total; }
  return { ok: true, items: Object.values(M).sort((a, b) => req.by === 'month' ? (a.k < b.k ? 1 : -1) : b.n - a.n) };
}