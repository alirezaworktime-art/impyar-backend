/* ---- fix7d: money across the patient journey (rv4 M1–M7, B1–B5; rv2 A2 = owner R2; rv5 W2; owner R11, R12) ----
   wrapped (binding reassigned below): cleanPay0 (no), payAdd, arc6PastPay, arc6Save, arc6Sync, settleDone, refundPay, fx4Refund, fx4PaySet,
   finInvCalc, finInvSave, finInvVoid, fx4InvVoid, fx4BalCalc, fx4Bal, fx4Lists, fx4Short, finSync, surgSave, surgStop, cashClose, expAdd, oc.
   edited by anchor: finSync (pays SELECT gets payee; cheque collect voucher goes to the payee's bank account). */
const FX7_AMT_MSG = 'فقط رقم بنویسید — بدون اعشار، منفی یا حرف (جداکننده‌ی هزارگان مجاز است).';
/* fix7d M7: an amount is digits only (Persian/Arabic digits and thousand separators accepted); '' / missing is left to the caller */
function fx7AmtErr(v, label) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 1e13 ? '' : 'مبلغ ' + (label || '') + ' درست نیست؛ ' + FX7_AMT_MSG;
  const s = toEnD(String(v)).replace(/[\s,٬،'’‌٬]/g, '');
  if (s === '' || /^\d+$/.test(s)) return '';
  return 'مبلغ «' + tcut(String(v), 30) + '»' + (label ? ' (' + label + ')' : '') + ' درست نیست؛ ' + FX7_AMT_MSG;
}
const fx7AmtList = (L, label) => { for (const x of (Array.isArray(L) ? L : [])) { const e = x && typeof x === 'object' ? fx7AmtErr(x.amount, label) : ''; if (e) return e; } return ''; };
const FX7_CLOSED = d => 'صندوق ' + (d && d !== tehranDay() ? 'روز ' + ux2J(d) : 'امروز') + ' بسته شده است؛ ثبت دریافت یا استرداد برای این روز فقط با حسابدار ممکن است (حسابدار بعد از ثبت، صندوق را دوباره می‌بندد).';
async function fx7Closed(db, day) { try { return !!(await db.prepare('SELECT day FROM cash WHERE day=?').bind(day).first()); } catch (e) { return false; } }
const fx7Ev = (db, plan, kind, title, detail, by, role) => db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), plan, nowIso(), tcut(by, 60), role || '', kind, 'fin', title, tcut(detail, 500));

/* one-time columns + migrations (kv flags) */
let FX7_INIT = null;
function fx7Init(db) { if (!FX7_INIT) FX7_INIT = fx7Init0(db).catch(e => { FX7_INIT = null; console.error('fix7d init', e && e.message); }); return FX7_INIT; }
async function fx7Init0(db) {
  for (const c of ['meth', 'acct', 'payee', 'ctype']) { try { await db.prepare(`ALTER TABLE pays ADD COLUMN ${c} TEXT`).run(); } catch (e) { } }
  A6_READY = true;
  await posInit(db); await fin1Seed(db);
  const set = await finSet(db), lock = set.lockDay || '';
  if (!(await kvGet(db, 'fix7dBanks'))) { /* M3: a bank account for each cheque payee (the cheque is cashed into that account) */
    for (const n of FIN1_PAYEE) { const ex = await db.prepare(`SELECT id FROM fin_bank WHERE kind='bank' AND name=?`).bind(n).first(); if (!ex) await finCatSave(db, { t: 'bank', x: { name: n, kind: 'bank' } }); }
    await kvSet(db, 'fix7dBanks', nowIso()).run(); }
  if (!(await kvGet(db, 'fix7dXfer'))) { /* M3: earlier card-to-card rows (destination only in pays.bank) → that account's sub-account; closed periods untouched */
    const P = {}; (await db.prepare(`SELECT id, name FROM fin_bank WHERE kind='pos'`).all()).results.forEach(b => { if (!P[b.name]) P[b.name] = b.id; });
    const rows = (await db.prepare(`SELECT id, bank, at FROM pays WHERE kind='card' AND COALESCE(pos,'')='' AND COALESCE(bank,'')<>'' AND st<>'del'`).all()).results, now = nowIso(), ops = [];
    for (const r of rows) { if (!FIN1_ACC.includes(r.bank) || !P[r.bank] || (lock && tehranDay(r.at) <= lock)) continue; ops.push(db.prepare(`UPDATE pays SET pos=?, acct=?, meth='xfer', upd=? WHERE id=?`).bind(P[r.bank], r.bank, now, r.id)); }
    for (let i = 0; i < ops.length; i += 100) await db.batch(ops.slice(i, i + 100));
    await kvSet(db, 'fix7dXfer', nowIso()).run(); FIN_FP = ''; FIN_SYNC_AT = 0; }
  if (!(await kvGet(db, 'fix7dPayee'))) { /* M3: cheque kind and payee from the note into their own fields (upd kept: the collect voucher day stays) */
    const rows = (await db.prepare(`SELECT id, note FROM pays WHERE kind='chq' AND COALESCE(payee,'')='' AND COALESCE(note,'') LIKE '%در وجه%'`).all()).results, ops = [];
    for (const r of rows) { const pe = FIN1_PAYEE.find(n => String(r.note).includes('در وجه ' + n)) || '', ct = /چک صیادی/.test(r.note) ? 'sayad' : /چک دیجیتال/.test(r.note) ? 'digi' : ''; if (pe || ct) ops.push(db.prepare('UPDATE pays SET payee=?, ctype=? WHERE id=?').bind(pe, ct, r.id)); }
    for (let i = 0; i < ops.length; i += 100) await db.batch(ops.slice(i, i + 100));
    await kvSet(db, 'fix7dPayee', nowIso()).run(); FIN_FP = ''; FIN_SYNC_AT = 0; }
  if (!(await kvGet(db, 'fix7dArc'))) { /* M1: paper files whose implied earlier payment ate later payments: recompute from the earlier payments only */
    const ids = (await db.prepare(`SELECT DISTINCT plan FROM pays WHERE plan LIKE 'arc-%' AND kind<>'arc' AND st<>'del'`).all()).results.map(r => r.plan);
    for (const id of ids) { try { await arc6Sync(db, id); } catch (e) { } }
    await kvSet(db, 'fix7dArc', nowIso()).run(); }
}
/* M3: card-to-card destination → the account's own row (FIN1_ACC are seeded as rows of 1104); cheque kind/payee → fields */
async function fx7MapPay(db, p) {
  if (!p || typeof p !== 'object') return p;
  const q = Object.assign({}, p);
  if (q.kind === 'card' && !q.pos && FIN1_ACC.includes(q.acct)) { const b = await db.prepare(`SELECT id FROM fin_bank WHERE kind='pos' AND name=? ORDER BY active DESC, rowid LIMIT 1`).bind(q.acct).first();
    if (b) { q.pos = b.id; q._xfer = q.acct; q.note = tcut('کارت‌به‌کارت به حساب ' + q.acct + (q.note ? ' · ' + q.note : ''), 300); } }
  return q;
}
const fx7PayCols = (db, id, q) => db.prepare(`UPDATE pays SET meth=CASE WHEN ?<>'' THEN ? ELSE meth END, acct=CASE WHEN ?<>'' THEN ? ELSE acct END, payee=CASE WHEN ?<>'' THEN ? ELSE payee END, ctype=CASE WHEN ?<>'' THEN ? ELSE ctype END WHERE id=?`)
  .bind(...[q._xfer ? 'xfer' : '', q._xfer || '', q.kind === 'chq' && FIN1_PAYEE.includes(q.payee) ? q.payee : '', q.kind === 'chq' && FIN1_CT[q.ctype] ? q.ctype : ''].flatMap(v => [v, v]), id);
/* card-to-card rows written by settleDone / invoices (ids not returned): fields from the note */
async function fx7FixXfer(db, plan) {
  const rows = (await db.prepare(`SELECT id, note FROM pays WHERE plan=? AND kind='card' AND COALESCE(meth,'')='' AND COALESCE(note,'') LIKE 'کارت‌به‌کارت به حساب %'`).bind(plan).all()).results;
  for (const r of rows) { const a = FIN1_ACC.find(n => String(r.note).startsWith('کارت‌به‌کارت به حساب ' + n)); if (a) await db.prepare(`UPDATE pays SET meth='xfer', acct=? WHERE id=?`).bind(a, r.id).run(); }
}
async function fx7PosOk(db, pos) { return !!(await db.prepare(`SELECT id FROM fin_bank WHERE id=? AND kind='pos'`).bind(String(pos)).first()); }

/* ---- payAdd: amount check (M7), closed cash day (M2), card-to-card / cheque fields (M3) ---- */
{ const _payAdd = payAdd; payAdd = async (db, req) => {
  await fx7Init(db);
  const e = fx7AmtErr(req.pay && req.pay.amount); if (e) return { ok: false, error: e };
  const role = req._r5 || req._role || '';
  const ex = req.pid ? await db.prepare('SELECT st FROM pays WHERE id=?').bind(tcut(req.pid, 60)).first() : null;
  if (role !== 'accountant' && !(ex && ex.st !== 'del') && await fx7Closed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) };
  const q = await fx7MapPay(db, req.pay);
  const out = await _payAdd(db, Object.assign({}, req, { pay: q }));
  if (out && out.ok && !out.dup && out.id) { try { await fx7PayCols(db, out.id, q).run(); } catch (x) { } }
  return out;
}; }