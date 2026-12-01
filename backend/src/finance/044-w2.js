/* ---- W2: a refund is paid only from money the patient still has with the clinic; closed day (M2) ---- */
{ const _rp = refundPay; refundPay = async (db, req) => {
  const x = await db.prepare('SELECT * FROM refunds WHERE id=?').bind(String(req.rid || '')).first();
  if (!x || x.st !== 'open') return _rp(db, req);
  const role = req._r5 || req._role || '';
  if (role !== 'accountant' && await fx7Closed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) };
  const o = await getRow(db, x.plan);
  if (o) { const a = Number(x.amount) || 0, ok = Number((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM pays WHERE plan=? AND st='ok'`).bind(o.id).first()).s) || 0,
      oth = Number((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st IN ('open','paid') AND id<>?`).bind(o.id, x.id).first()).s) || 0, b = await fx4Bal(db, o);
    const real = ok - oth, cred = b.hold ? real : b.paid - b.total - (b.rfOpen - a), can = Math.max(0, Math.min(real, cred));
    if (a > can) return { ok: false, error: 'بستانکاری فعلی بیمار ' + can + ' تومان است (پرداخت‌ها یا هزینه بعد از ثبت این استرداد تغییر کرده)؛ استرداد ' + a + ' تومانی را لغو کنید و در صورت نیاز با مبلغ درست دوباره ثبت کنید.' }; }
  return _rp(db, req);
}; }
{ const _fr = fx4Refund; fx4Refund = async (db, req, role) => { const e = fx7AmtErr(req.amount, 'استرداد'); if (e) return { ok: false, error: e }; return _fr(db, req, role); }; }