/* ---- W2: deleting / bouncing a payment that a refund relies on: warn, then cancel the open refund by the same amount ---- */
{ const _ps = fx4PaySet; fx4PaySet = async (db, req, role) => {
  await fx7Init(db);
  const st = ['wait', 'ok', 'bounce', 'del'].includes(req.st) ? req.st : '';
  const row = st ? await db.prepare('SELECT * FROM pays WHERE id=?').bind(String(req.pid || '')).first() : null;
  let cut = 0;
  if (row && row.st === 'ok' && st && st !== 'ok') {
    const ok = Number((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM pays WHERE plan=? AND st='ok'`).bind(row.plan).first()).s) || 0, after = ok - (Number(row.amount) || 0);
    const R = (await db.prepare(`SELECT st, COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st IN ('open','paid') GROUP BY st`).bind(row.plan).all()).results, rp = Number((R.find(r => r.st === 'paid') || {}).s) || 0, ro = Number((R.find(r => r.st === 'open') || {}).s) || 0;
    if (rp + ro > after) {
      if (st === 'del' && rp > after) return { ok: false, error: 'از پول این پرداخت ' + Math.min(rp, Number(row.amount) || 0) + ' تومان به بیمار پس داده شده است؛ حذف آن ممکن نیست. اگر اشتباه ثبت شده، با حسابدار هماهنگ کنید.' };
      cut = Math.min(ro, rp + ro - after);
      if (!req.rfAck) return { ok: false, rfAck: 1, error: 'FX7RF|' + (rp + ro - after) + '|این پرداخت پشتوانه‌ی استرداد ثبت‌شده‌ی این بیمار است.' + (cut ? ' با ادامه، ' + cut + ' تومان از استرداد باز لغو می‌شود.' : '') + (rp > after ? ' چون ' + (rp - Math.max(0, after)) + ' تومان قبلاً به بیمار پس داده شده، بیمار به همین اندازه بدهکار می‌شود.' : '') };
    }
  }
  const out = await _ps(db, req, role);
  if (out && out.ok && cut > 0) {
    const rfs = (await db.prepare(`SELECT id, amount FROM refunds WHERE plan=? AND st='open' ORDER BY at DESC, id DESC`).bind(row.plan).all()).results, now = nowIso(), ops = []; let left = cut;
    for (const r of rfs) { if (left <= 0) break; const a = Number(r.amount) || 0, x = Math.min(a, left); left -= x;
      ops.push(x === a ? db.prepare(`UPDATE refunds SET st='cancel', note=COALESCE(note,'')||?, upd=? WHERE id=? AND st='open'`).bind(' — لغو: پرداخت پشتوانه ' + (st === 'del' ? 'حذف شد' : st === 'bounce' ? 'برگشت خورد' : 'به انتظار برگشت'), now, r.id)
        : db.prepare(`UPDATE refunds SET amount=amount-?, note=COALESCE(note,'')||?, upd=? WHERE id=? AND st='open'`).bind(x, ' — ' + x + ' تومان لغو (پرداخت پشتوانه تغییر کرد)', now, r.id)); }
    ops.push(fx7Ev(db, row.plan, 'fx7rf', 'استرداد باز کم شد', cut + ' تومان از استرداد باز لغو شد چون پرداخت پشتوانه‌ی آن ' + (st === 'del' ? 'حذف شد' : st === 'bounce' ? 'برگشت خورد' : 'دوباره در انتظار شد') + '.', req.by, role), bump(db));
    await db.batch(ops); out.fx7rf = cut;
  }
  return out;
}; }
