/* -- simple accounting -- */
const EXP_CAT = ['salary', 'rent', 'supply', 'lab', 'implant', 'ads', 'bills', 'equip', 'other'];
async function addExpense(db, req, role) {
  { const e = amountError(req.e && req.e.amount, 'هزینه'); if (e) return { ok: false, error: e }; } /* M7: the amount is digits only */
  const e = req.e || {}, amount = Math.max(0, Math.min(1e13, parseInt(toEnD(e.amount).replace(/[^\d]/g, ''), 10) || 0));
  if (!isDay(e.day)) return { ok: false, error: 'تاریخ را درست وارد کنید.' }; if (!amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
  { const set = await loadFinanceSettings(db); if (set.lockDay && e.day <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' }; }
  if (role !== 'accountant' && await db.prepare('SELECT day FROM cash WHERE day=?').bind(e.day).first()) return { ok: false, error: 'صندوق آن روز بسته شده است؛ ثبت یا حذف هزینه‌ی آن روز فقط با حسابدار ممکن است.' };
  await db.prepare('INSERT INTO exp (id,day,cat,amount,pay,note,by,at,del) VALUES (?,?,?,?,?,?,?,?,0)').bind(uuid(), e.day, EXP_CAT.includes(e.cat) ? e.cat : 'other', amount, ['cash', 'card', 'bank'].includes(e.pay) ? e.pay : 'cash', tcut(e.note, 300), tcut(req.by, 60), nowIso()).run();
  return { ok: true };
}
async function deleteExpense(db, req, role) { { const row = await db.prepare('SELECT day FROM exp WHERE id=?').bind(String(req.eid || '')).first(); const set = await loadFinanceSettings(db); if (row && set.lockDay && row.day <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' };
  if (row && role !== 'accountant' && await db.prepare('SELECT day FROM cash WHERE day=?').bind(row.day).first()) return { ok: false, error: 'صندوق آن روز بسته شده است؛ ثبت یا حذف هزینه‌ی آن روز فقط با حسابدار ممکن است.' }; } const r = await db.prepare('UPDATE exp SET del=1 WHERE id=? AND del=0').bind(String(req.eid || '')).run(); return r.meta.changes ? { ok: true } : { ok: false, error: 'پیدا نشد.' }; }
async function getCashDay(db, req) {
  const day = isDay(req.day) ? req.day : tehranDay(), a = tehStart(day), b = tehStart(addDays(1, day));
  const [py, ex, cl] = await db.batch([db.prepare(`SELECT kind, amount, st, name, at, by, pos FROM pays WHERE at>=? AND at<? ORDER BY at`).bind(a, b),
    db.prepare(`SELECT * FROM exp WHERE day=? AND del=0 ORDER BY at`).bind(day), db.prepare(`SELECT * FROM cash WHERE day=?`).bind(day)]);
  const rfc = (await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE st='paid' AND method='cash' AND paidAt>=? AND paidAt<?`).bind(a, b).first() || {}).s || 0;
  const sum = f => py.results.filter(p => p.st !== 'del').filter(f).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const cashIn = sum(p => p.kind === 'cash'), cardIn = sum(p => p.kind === 'card'), chq = py.results.filter(p => p.kind === 'chq' && p.st !== 'del'), cashOut = ex.results.filter(e => e.pay === 'cash').reduce((s, e) => s + e.amount, 0) + Number(rfc);
  const r = { ok: true, day, cashIn, cardIn, chqN: chq.length, chqSum: chq.reduce((s, p) => s + (Number(p.amount) || 0), 0), cashOut, expected: cashIn - cashOut, pays: py.results, exps: ex.results, closed: cl.results[0] || null };
  /* dm6: the cash drawer of a day: a float given from the drawer leaves it, a float returned comes back (received money and expenses are not changed) */
  try { if (r && r.ok) { await initPaymentRequestTables(db);
      const p = (await db.prepare("SELECT kind, COALESCE(SUM(amount),0) s FROM dm6_petty WHERE day=? AND del=0 AND src='cash' GROUP BY kind").bind(r.day).all()).results, g = Number((p.find(x => x.kind === 'give') || {}).s) || 0, b = Number((p.find(x => x.kind === 'back') || {}).s) || 0;
      r.pettyOut = g; r.pettyIn = b; r.cashOut += g; r.expected = r.expected - g + b; } } catch (e) { console.error('dm6 cashDay', e && e.message); } return r;
}
async function closeCashDay(db, req, role) {
  { const e = amountError(req.counted, 'شمارش صندوق'); if (e) return { ok: false, error: e }; } /* M7: the counted amount is digits only */
  { const day0 = isDay(req.day) ? req.day : tehranDay(), set = await loadFinanceSettings(db); if (set.lockDay && day0 <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' };
    if (role !== 'accountant' && await db.prepare('SELECT day FROM cash WHERE day=?').bind(day0).first()) return { ok: false, error: 'صندوق این روز قبلاً بسته شده است؛ بستن دوباره فقط با حسابدار ممکن است.' }; }
  const c = await getCashDay(db, req), counted = Math.max(0, parseInt(toEnD(req.counted).replace(/[^\d]/g, ''), 10) || 0);
  await db.prepare('INSERT INTO cash (day,cashIn,cardIn,chqN,chqSum,cashOut,counted,diff,note,by,at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET cashIn=excluded.cashIn, cardIn=excluded.cardIn, chqN=excluded.chqN, chqSum=excluded.chqSum, cashOut=excluded.cashOut, counted=excluded.counted, diff=excluded.diff, note=excluded.note, by=excluded.by, at=excluded.at')
    .bind(c.day, c.cashIn, c.cardIn, c.chqN, c.chqSum, c.cashOut, counted, counted - c.expected, tcut(req.note, 300), tcut(req.by, 60), nowIso()).run();
  return { ok: true, diff: counted - c.expected };
}
async function getSimpleAccountingReport(db, req, role) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), a = tehStart(from), b = tehStart(addDays(1, to));
  const [py, ex, pl, pa] = await db.batch([
    db.prepare(`SELECT kind, amount, st, due, at FROM pays WHERE (kind<>'chq' AND at>=? AND at<?) OR (kind='chq' AND due>=? AND due<=?)`).bind(a, b, from, to),
    db.prepare(`SELECT cat, amount FROM exp WHERE del=0 AND day>=? AND day<=?`).bind(from, to),
    db.prepare('SELECT 1 WHERE 0'), db.prepare('SELECT 1 WHERE 0')]); /* perf2: empty on purpose; nothing is read from the last two results */
  const inc = { cash: 0, card: 0, chq: 0, chqWait: 0, chqBounce: 0 };
  for (const p of py.results) { const v = Number(p.amount) || 0; if (p.st === 'del') continue; if (p.kind === 'arc') { inc.arc = (inc.arc || 0) + (p.st === 'ok' ? v : 0); continue; } /* fix6b A6 */ if (p.kind === 'chq') { if (p.st === 'ok') inc.chq += v; else if (p.st === 'bounce') inc.chqBounce += v; else inc.chqWait += v; } else if (p.st === 'ok') inc[p.kind === 'card' ? 'card' : 'cash'] += v; }
  const exp = {}; for (const e of ex.results) exp[e.cat] = (exp[e.cat] || 0) + e.amount;
  { const rf = await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE st='paid' AND paidAt>=? AND paidAt<?`).bind(a, b).first(); if (rf && Number(rf.s)) exp.refund = Number(rf.s); }
  const paid = {}, wait = {}; for (const p of pa.results) { if (p.st === 'ok') paid[p.plan] = (paid[p.plan] || 0) + (Number(p.amount) || 0); else if (p.kind === 'chq' && p.st === 'wait') wait[p.plan] = (wait[p.plan] || 0) + (Number(p.amount) || 0); }
  const { debt, cred } = await listDebtorsAndCreditors(db, role); /* fx4 */
  debt.sort((x, y) => y.rest - x.rest);
  const byPos = (await db.prepare(`SELECT COALESCE(pos,'') id, SUM(amount) s, COUNT(*) n FROM pays WHERE kind='card' AND st='ok' AND at>=? AND at<? GROUP BY COALESCE(pos,'') ORDER BY s DESC`).bind(a, b).all()).results;
  return { ok: true, byPos, from, to, inc, exp, debt: debt.slice(0, 300), debtSum: debt.reduce((s, d) => s + d.rest, 0), cred: cred.slice(0, 300), credSum: cred.reduce((s, d) => s + d.credit, 0) };
}
