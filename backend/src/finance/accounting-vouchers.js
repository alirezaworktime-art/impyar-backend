async function loadFinanceSettings(db) { return Object.assign({}, FIN_SET0, parse(await kvGet(db, 'finSet'), {}) || {}); }
async function loadFinanceAccountMap(db) { const { results } = await db.prepare('SELECT * FROM fin_acc').all(); const m = {}; results.forEach(a => m[a.code] = a); return m; }
/* a voucher: returns statements (to batch) and the id; refuses unbalanced/empty or locked-period vouchers */
function buildVoucherOps(db, d, set, accs) {
  const lines = (d.lines || []).map(l => ({ acc: String(l.acc || ''), party: tcut(l.party, 80), pname: tcut(l.pname, 120), dr: pAmt(l.dr), cr: pAmt(l.cr), note: tcut(l.note, 200) })).filter(l => l.dr || l.cr);
  const dr = lines.reduce((s, l) => s + l.dr, 0), cr = lines.reduce((s, l) => s + l.cr, 0);
  if (!lines.length || dr !== cr) return { error: 'سند تراز نیست (جمع بدهکار و بستانکار برابر نیست).' };
  if (!isDay(d.day)) return { error: 'تاریخ سند نامعتبر است.' };
  if (!d.sync && set.lockDay && d.day <= set.lockDay) return { error: 'این دوره بسته شده است؛ تاریخ سند باید بعد از ' + set.lockDay + ' باشد.' };
  if (accs) { const bad = lines.find(l => !accs[l.acc] || accs[l.acc].code.length < 4 || !accs[l.acc].active); if (bad) return { error: 'حساب «' + bad.acc + '» معین یا فعال نیست.' }; }
  const id = d.id || uuid(), now = nowIso();
  const ops = [db.prepare(`INSERT INTO fin_doc (id,no,day,desc,src,ref,sig,by,at,st) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM fin_doc),?,?,?,?,?,?,?,'ok')`).bind(id, d.day, tcut(d.desc, 300), d.src || 'man', tcut(d.ref, 80), tcut(d.sig, 200), tcut(d.by, 60), now)];
  lines.forEach(l => ops.push(db.prepare('INSERT INTO fin_line (id,doc,day,acc,party,pname,dr,cr,note,live,rec) VALUES (?,?,?,?,?,?,?,?,?,1,0)').bind(uuid(), id, d.day, l.acc, l.party, l.pname, l.dr, l.cr, l.note)));
  return { id, ops, sum: dr };
}
const finVoidOps = (db, id, by, note) => [db.prepare(`UPDATE fin_doc SET st='void', vby=?, vat=?, vnote=? WHERE id=? AND st='ok'`).bind(tcut(by, 60), nowIso(), tcut(note, 200), id), db.prepare('UPDATE fin_line SET live=0 WHERE doc=?').bind(id)];
const partyOfPlan = plan => String(plan || '').startsWith('x:') ? String(plan) : 'p:' + plan;
/* operational records → vouchers (payments, cheques received, expenses, cash close), idempotent by signature */
let FIN_SYNC_AT = 0, FIN_FP = '';
async function syncFinanceVouchers(db, force) {
  /* M3: the collected cheque goes into the bank account of its payee (payee → bank account map and the lock day are read first) */
  if (!force && Date.now() - FIN_SYNC_AT < 5000) return;
  await initPaymentFields(db);
  try { const m = {}; (await db.prepare(`SELECT name, acc FROM fin_bank WHERE kind='bank' AND active=1`).all()).results.forEach(b => { if (!m[b.name]) m[b.name] = b.acc; }); FX7_PACC = m; FX7_LOCK = (await loadFinanceSettings(db)).lockDay || ''; } catch (e) { }
  if (!force && Date.now() - FIN_SYNC_AT < 5000) return; FIN_SYNC_AT = Date.now();
  const [f1, f2, f3, f4] = await db.batch([db.prepare(`SELECT COUNT(*) n, MAX(upd) u, SUM(amount) s, SUM(CASE st WHEN 'ok' THEN 1 WHEN 'bounce' THEN 2 ELSE 0 END) k FROM pays`), db.prepare('SELECT COUNT(*) n, MAX(at) u, SUM(del) d, SUM(amount) s FROM exp'), db.prepare('SELECT COUNT(*) n, MAX(at) u, SUM(diff) d FROM cash'), db.prepare(`SELECT COUNT(*) n, MAX(upd) u, SUM(amount) s FROM refunds WHERE st='paid'`)]);
  const f5 = await db.prepare(`SELECT COUNT(*) n, MAX(updatedAt) u, SUM(total) t FROM plans WHERE id >= 'arc-' AND id < 'arc.'`).first(); /* perf2: paper files */
  const fp = JSON.stringify([f1.results[0], f2.results[0], f3.results[0], f4.results[0], f5, await pettyCashFingerprint(db)]); /* dm6 */
  if (!force && fp === FIN_FP) return;
  const set = await loadFinanceSettings(db), cashA = set.cashAcc || '1101', posA = set.posAcc || '1104', bankA = set.bankAcc || (await db.prepare(`SELECT acc FROM fin_bank WHERE kind='bank' AND active=1 ORDER BY rowid LIMIT 1`).first() || {}).acc || '1103';
  const [py, ex, cs, dc] = await db.batch([db.prepare('SELECT id, plan, name, kind, amount, st, due, at, no, bank, pos, upd, payee FROM pays'), db.prepare('SELECT * FROM exp'), db.prepare('SELECT * FROM cash'),
    db.prepare(`SELECT id, src, ref, sig FROM fin_doc WHERE st='ok' AND src IN ('pay','exp','cash','rfd','arcc','pchq','dm6p') AND by='خودکار'`)]);
  const rfd = await db.prepare(`SELECT * FROM refunds WHERE st='paid'`).all();
  const posM = {}; (await db.prepare(`SELECT id, acc FROM fin_bank WHERE kind='pos'`).all()).results.forEach(b => posM[b.id] = b.acc);
  const have = {}; dc.results.forEach(d => { (have[d.src + '|' + d.ref] = have[d.src + '|' + d.ref] || []).push(d); });
  const want = []; // [src, ref, sig, voucher|null]
  for (const p of py.results) {
    const a = Number(p.amount) || 0, party = partyOfPlan(p.plan), day = tehranDay(p.at) || tehranDay(), sig = [p.kind, a, p.st, p.due].join('|') + (p.kind === 'card' && p.pos ? '|' + p.pos : '') + (p.kind === 'arc' ? '|' + day : '') /* arc6 */;
    let v = null;
    if (a > 0 && p.st !== 'del') {
      if (p.kind === 'chq') v = { day, desc: 'دریافت چک ' + (p.no || '') + ' ' + (p.bank || '') + ' سررسید ' + formatJalaliDayOrText(p.due) + ' — ' + (p.name || ''), lines: [{ acc: '1105', dr: a, party, pname: p.name }, { acc: '1106', cr: a, party, pname: p.name }] };
      else if (p.kind === 'chq' && p.st === 'ok') v = { day: isDay(p.due) ? p.due : day, desc: 'وصول چک ' + (p.no || '') + ' — ' + (p.name || ''), lines: [{ acc: bankA, dr: a }, { acc: '1106', cr: a, party, pname: p.name }] };
      else if (p.kind === 'arc' && p.st === 'ok') v = { day, desc: 'پرداخت قبلی (پرونده‌ی کاغذی) — ' + (p.name || ''), lines: [{ acc: '3103', dr: a }, { acc: '1106', cr: a, party, pname: p.name }] }; /* fx2 */
      else if (p.kind !== 'chq' && p.st === 'ok') v = { day, desc: (p.kind === 'card' ? 'دریافت کارتخوان' : 'دریافت نقدی') + ' — ' + (p.name || ''), lines: [{ acc: p.kind === 'card' ? (posM[p.pos] || posA) : cashA, dr: a }, { acc: '1106', cr: a, party, pname: p.name }] };
    }
    if (p.kind === 'chq' && a > 0 && p.st !== 'del') { const sd = tehranDay(p.upd) || day, pty = partyOfPlan(p.plan); want.push(['pchq', p.id, p.st + '|' + sd + (p.st === 'ok' ? getPayeeChequeSignature(p, sd) : '') /* fix7d M3 */, p.st === 'ok' ? { day: sd, desc: 'وصول چک ' + (p.no || '') + ' — ' + (p.name || ''), lines: [{ acc: getPayeeChequeAccount(p, sd) || bankA, dr: a }, { acc: '1105', cr: a }] } : p.st === 'bounce' ? { day: sd, desc: 'برگشت چک ' + (p.no || '') + ' — ' + (p.name || ''), lines: [{ acc: '1106', dr: a, party: pty, pname: p.name }, { acc: '1105', cr: a }] } : null]); } /* fx4: cashing or bouncing a cheque is a new voucher; the receipt stays */
    want.push(['pay', p.id, p.kind === 'chq' ? ['chq', a, p.due, p.no || '', p.bank || ''].join('|') + (p.st === 'del' ? '|del' : '') : sig, v]); /* fix6b: a deleted cheque takes its receipt voucher with it */
  }
  { const ap = await db.prepare("SELECT id, name, total, data FROM plans WHERE id LIKE 'arc-%'").all(); /* fx2: earlier debt of a forgotten (paper) file */
    for (const o of ap.results) { const d = parse(o.data, {}) || {}, a2 = d.arc || {}, t = a2.vt != null ? (Number(a2.vt) || 0) : (Number(o.total) || 0), day = a2.day || ((a2.visits || [])[0] || {}).day || tehranDay(); if (a2.v6) { addPaperFileVouchers(want, o, d); continue; } /* arc6 */
      want.push(['arcc', o.id, t + '|' + day, t > 0 ? { day, desc: 'بدهی قبلی بیمار (پرونده‌ی کاغذی) — ' + (o.name || ''), lines: [{ acc: '1106', dr: t, party: partyOfPlan(o.id), pname: o.name }, { acc: '3103', cr: t }] } : null]); } }
  for (const e of ex.results) { const sig = [e.amount, e.cat, e.pay, e.day, e.del, e.acc || ''].join('|');
    const v = e.del ? null : { day: e.day, desc: 'هزینه: ' + (e.note || e.cat), lines: [{ acc: e.acc || EXP2ACC[e.cat] || '6109', dr: e.amount, note: e.note }, { acc: e.pay === 'petty' ? '1102' /* dm6 */ : e.pay === 'cash' ? cashA : e.pay === 'card' ? posA : bankA, cr: e.amount }] }; want.push(['exp', e.id, sig, v]); }
  for (const x of rfd.results) { const a = Number(x.amount) || 0, party = partyOfPlan(x.plan), day = tehranDay(x.paidAt) || tehranDay(), sig = [a, x.method, day].join('|');
    want.push(['rfd', x.id, sig, a > 0 ? { day, desc: 'استرداد به بیمار — ' + (x.name || '') + (x.note ? ' (' + x.note + ')' : ''), lines: [{ acc: '1106', dr: a, party, pname: x.name }, { acc: x.method === 'card' ? posA : x.method === 'bank' ? bankA : cashA, cr: a }] } : null]); }
  for (const c of cs.results) { const d = Number(c.diff) || 0, sig = String(d);
    const v = !d ? null : { day: c.day, desc: 'بستن صندوق — ' + (d < 0 ? 'کسری' : 'اضافه'), lines: d < 0 ? [{ acc: '6110', dr: -d }, { acc: cashA, cr: -d }] : [{ acc: cashA, dr: d }, { acc: '4104', cr: d }] }; want.push(['cash', c.day, sig, v]); }
  { await initPaymentRequestTables(db); for (const x of (await db.prepare('SELECT * FROM dm6_petty').all()).results) { const a = Number(x.amount) || 0, o = x.src === 'bank' ? bankA : cashA; /* dm6: the petty float */
      want.push(['dm6p', x.id, [x.kind, a, x.src, x.day, x.del].join('|'), x.del || !a ? null : { day: x.day, desc: (x.kind === 'give' ? 'شارژ تنخواه' : 'برگشت تنخواه') + (x.holder ? ' — ' + x.holder : ''), lines: x.kind === 'give' ? [{ acc: '1102', dr: a }, { acc: o, cr: a }] : [{ acc: o, dr: a }, { acc: '1102', cr: a }] }]); } }
  const ops = [];
  for (const [src, ref, sig, v] of want) {
    const h = have[src + '|' + ref] || []; delete have[src + '|' + ref];
    if (h.length === 1 && h[0].sig === sig) continue;
    if (!h.length && !v) continue;
    h.forEach(d => ops.push(...finVoidOps(db, d.id, 'سیستم', 'تغییر در پرونده')));
    if (v) { const r = buildVoucherOps(db, Object.assign(v, { src, ref, sig, by: 'خودکار', sync: 1 }), set); if (r.ops) ops.push(...r.ops); }
  }
  Object.values(have).flat().forEach(d => ops.push(...finVoidOps(db, d.id, 'سیستم', 'رکورد اصلی حذف شد')));
  for (let i = 0; i < ops.length; i += 200) await db.batch(ops.slice(i, i + 200));
  FIN_FP = fp;
}