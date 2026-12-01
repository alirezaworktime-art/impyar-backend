/* ---- R12 + B3: an earlier-dated payment of a normal patient is cash/POS money of that day (not 3103); a closed day is the accountant's ---- */
{ const _pp = arc6PastPay; arc6PastPay = async (db, req, role) => {
  await fx7Init(db);
  const e = fx7AmtErr(req.pay && req.pay.amount); if (e) return { ok: false, error: e };
  const o = await getRow(db, String(req.id || '')); if (!o) return _pp(db, req, role);
  const d = parse(o.data, {}) || {}, paper = String(o.id).startsWith('arc-') || !!(d.h && d.h.arc), q0 = req.pay || {}, day = q0.day, td = tehranDay();
  if (isDay(day) && day < td && role !== 'accountant' && (!paper || q0.kind === 'chq') && await fx7Closed(db, day)) return { ok: false, error: FX7_CLOSED(day) };
  if (paper) return _pp(db, req, role);
  if (!isDay(day) || day >= td || day < '1990-01-01') return { ok: false, error: 'تاریخ پرداخت درست نیست.' };
  const set = await finSet(db); if (set.lockDay && day <= set.lockDay) return { ok: false, error: 'این تاریخ در دوره‌ی بسته‌شده‌ی حسابداری است (' + set.lockDay + ').' };
  const q = await fx7MapPay(db, q0), p = cleanPay(q);
  if (!p.kind) return { ok: false, error: 'نوع پرداخت را انتخاب کنید.' }; if (!p.amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
  if (p.kind === 'chq' && !p.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; { const e1 = id1Chq(p); if (e1) return { ok: false, error: e1 }; }
  if (p.pos && !(await fx7PosOk(db, p.pos))) return { ok: false, error: 'کارتخوان انتخاب‌شده پیدا نشد.' };
  const id = tcut(req.pid, 60) || ('pp-' + (tcut(req.sendId, 50) || uuid())), at = day + 'T08:30:00.000Z', now = nowIso();
  const ex = await db.prepare('SELECT plan FROM pays WHERE id=?').bind(id).first(); if (ex) return ex.plan === o.id ? { ok: true, id, dup: true } : { ok: false, error: 'شناسه‌ی پرداخت تکراری است.' };
  const meth = p.kind === 'chq' ? 'chq' : p.kind === 'cash' ? 'cash' : q._xfer ? 'xfer' : 'pos';
  await db.batch([db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth,acct,payee,ctype) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, o.id, o.name || '', p.kind, p.part || 's', p.amount, p.due, p.no, p.bank, p.kind === 'chq' ? 'wait' : 'ok', at, p.by, tcut('دریافت در ' + pr2J(day) + (p.note ? ' — ' + p.note : ''), 300), now, p.pos || '', meth,
      q._xfer || '', p.kind === 'chq' && FIN1_PAYEE.includes(q.payee) ? q.payee : '', p.kind === 'chq' && FIN1_CT[q.ctype] ? q.ctype : ''), bump(db)]);
  FIN_FP = ''; FIN_SYNC_AT = 0;
  return { ok: true, id, past: day };
}; }