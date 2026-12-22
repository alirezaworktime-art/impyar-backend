/* «مالی بیماران»: a payment dated before today is an earlier payment — not in today's cash box */
/* R12 + B3: an earlier-dated payment of a normal patient is cash/POS money of that day (not 3103); a closed day is the accountant's */
async function saveEarlierPayment(db, req, role) {
  await initPaymentFields(db);
  const e = amountError(req.pay && req.pay.amount); if (e) return { ok: false, error: e };
  const o = await getRow(db, String(req.id || '')); if (!o) return savePaperFileEarlierPayment(db, req, role);
  const d = parse(o.data, {}) || {}, paper = String(o.id).startsWith('arc-') || !!(d.h && d.h.arc), q0 = req.pay || {}, day = q0.day, td = tehranDay();
  if (isDay(day) && day < td && role !== 'accountant' && (!paper || q0.kind === 'chq') && await isCashDayClosed(db, day)) return { ok: false, error: buildCashClosedError(day) };
  if (paper) return savePaperFileEarlierPayment(db, req, role);
  if (!isDay(day) || day >= td || day < '1990-01-01') return { ok: false, error: 'تاریخ پرداخت درست نیست.' };
  const set = await loadFinanceSettings(db); if (set.lockDay && day <= set.lockDay) return { ok: false, error: 'این تاریخ در دوره‌ی بسته‌شده‌ی حسابداری است (' + set.lockDay + ').' };
  const q = await mapPaymentAccount(db, q0), p = cleanPay(q);
  if (!p.kind) return { ok: false, error: 'نوع پرداخت را انتخاب کنید.' }; if (!p.amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
  if (p.kind === 'chq' && !p.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; { const e1 = getChequeFieldsError(p); if (e1) return { ok: false, error: e1 }; }
  if (p.pos && !(await isKnownCardReader(db, p.pos))) return { ok: false, error: 'کارتخوان انتخاب‌شده پیدا نشد.' };
  const id = tcut(req.pid, 60) || ('pp-' + (tcut(req.sendId, 50) || uuid())), at = day + 'T08:30:00.000Z', now = nowIso();
  const ex = await db.prepare('SELECT plan FROM pays WHERE id=?').bind(id).first(); if (ex) return ex.plan === o.id ? { ok: true, id, dup: true } : { ok: false, error: 'شناسه‌ی پرداخت تکراری است.' };
  const meth = p.kind === 'chq' ? 'chq' : p.kind === 'cash' ? 'cash' : q._xfer ? 'xfer' : 'pos';
  await db.batch([db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth,acct,payee,ctype) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, o.id, o.name || '', p.kind, p.part || 's', p.amount, p.due, p.no, p.bank, p.kind === 'chq' ? 'wait' : 'ok', at, p.by, tcut('دریافت در ' + formatJalaliDay(day) + (p.note ? ' — ' + p.note : ''), 300), now, p.pos || '', meth,
      q._xfer || '', p.kind === 'chq' && FIN1_PAYEE.includes(q.payee) ? q.payee : '', p.kind === 'chq' && FIN1_CT[q.ctype] ? q.ctype : ''), bump(db)]);
  FIN_FP = ''; FIN_SYNC_AT = 0;
  return { ok: true, id, past: day };
}
/* an earlier-dated payment of a paper file: posted against 3103 like the other paper payments; refused when the patient is not found; called only by saveEarlierPayment */
async function savePaperFileEarlierPayment(db, req, role) {
  await initPaymentMethodColumn(db);
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const q = req.pay || {}, day = q.day, td = tehranDay();
  if (!isDay(day) || day >= td || day < '1990-01-01') return { ok: false, error: 'تاریخ پرداخت درست نیست.' };
  const set = await loadFinanceSettings(db); if (set.lockDay && day <= set.lockDay) return { ok: false, error: 'این تاریخ در دوره‌ی بسته‌شده‌ی حسابداری است (' + set.lockDay + ').' };
  const p = cleanPay(q); if (!p.kind) return { ok: false, error: 'نوع پرداخت را انتخاب کنید.' }; if (!p.amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
  if (p.kind === 'chq' && !p.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; { const e1 = getChequeFieldsError(p); if (e1) return { ok: false, error: e1 }; }
  const id = tcut(req.pid, 60) || ('pp-' + (tcut(req.sendId, 50) || uuid())), at = day + 'T08:30:00.000Z', now = nowIso();
  const ex = await db.prepare('SELECT plan FROM pays WHERE id=?').bind(id).first(); if (ex) return ex.plan === o.id ? { ok: true, id, dup: true } : { ok: false, error: 'شناسه‌ی پرداخت تکراری است.' };
  const meth = p.kind === 'chq' ? 'chq' : p.kind === 'cash' ? 'cash' : p.pos ? 'pos' : 'xfer';
  if (p.kind === 'chq') await db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, o.id, o.name || '', 'chq', p.part, p.amount, p.due, p.no, p.bank, 'wait', at, p.by, tcut('دریافت در ' + formatJalaliDay(day) + (p.note ? ' — ' + p.note : ''), 300), now, '', meth).run();
  else await db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, o.id, o.name || '', 'arc', p.part || 's', p.amount, '', '', p.bank || '', 'ok', at, p.by, buildPriorPaymentNote({ meth, bank: p.bank, note: p.note }), now, p.pos || '', meth).run();
  await bump(db).run(); FIN_FP = ''; FIN_SYNC_AT = 0;
  return { ok: true, id, past: day };
}