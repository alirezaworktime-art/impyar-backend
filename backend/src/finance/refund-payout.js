async function refundList(db) {
  const r = await db.prepare(`SELECT * FROM refunds WHERE st='open' OR paidAt>=? ORDER BY st DESC, at`).bind(new Date(Date.now() - 60 * 864e5).toISOString()).all();
  return { ok: true, items: r.results };
}
async function refundPay(db, req) { /* folded (step2 batch 13): base → W2 */
  { /* W2: a refund is paid only from money the patient still has with the clinic; closed day (M2) — an open refund only; the base reads the row again below */
    const x = await db.prepare('SELECT * FROM refunds WHERE id=?').bind(String(req.rid || '')).first();
    if (x && x.st === 'open') {
      const role = req._r5 || req._role || '';
      if (role !== 'accountant' && await isCashDayClosed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) };
      const o = await getRow(db, x.plan);
      if (o) { const a = Number(x.amount) || 0, ok = Number((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM pays WHERE plan=? AND st='ok'`).bind(o.id).first()).s) || 0,
          oth = Number((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st IN ('open','paid') AND id<>?`).bind(o.id, x.id).first()).s) || 0, b = await getPatientBalance(db, o);
        const real = ok - oth, cred = b.hold ? real : b.paid - b.total - (b.rfOpen - a), can = Math.max(0, Math.min(real, cred));
        if (a > can) return { ok: false, error: 'بستانکاری فعلی بیمار ' + can + ' تومان است (پرداخت‌ها یا هزینه بعد از ثبت این استرداد تغییر کرده)؛ استرداد ' + a + ' تومانی را لغو کنید و در صورت نیاز با مبلغ درست دوباره ثبت کنید.' }; }
    } }
  const x = await db.prepare('SELECT * FROM refunds WHERE id=?').bind(String(req.rid || '')).first();
  if (!x) return { ok: false, error: 'مورد استرداد پیدا نشد.' };
  if (x.st !== 'open') return { ok: true };
  const m = ['cash', 'card', 'bank'].includes(req.method) ? req.method : 'cash', now = nowIso();
  await db.batch([db.prepare(`UPDATE refunds SET st='paid', paidAt=?, paidBy=?, method=?, upd=? WHERE id=? AND st='open'`).bind(now, tcut(req.by, 60), m, now, x.id), bump(db)]);
  return { ok: true };
}