async function setPaymentStatus(db, req, role) {
  /* W2: deleting / bouncing a payment that a refund relies on: warn, then cancel the open refund by the same amount */
  await initPaymentFields(db);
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
  const out = await setPaymentStatusCore(db, req, role);
  if (out && out.ok && cut > 0) {
    const rfs = (await db.prepare(`SELECT id, amount FROM refunds WHERE plan=? AND st='open' ORDER BY at DESC, id DESC`).bind(row.plan).all()).results, now = nowIso(), ops = []; let left = cut;
    for (const r of rfs) { if (left <= 0) break; const a = Number(r.amount) || 0, x = Math.min(a, left); left -= x;
      ops.push(x === a ? db.prepare(`UPDATE refunds SET st='cancel', note=COALESCE(note,'')||?, upd=? WHERE id=? AND st='open'`).bind(' — لغو: پرداخت پشتوانه ' + (st === 'del' ? 'حذف شد' : st === 'bounce' ? 'برگشت خورد' : 'به انتظار برگشت'), now, r.id)
        : db.prepare(`UPDATE refunds SET amount=amount-?, note=COALESCE(note,'')||?, upd=? WHERE id=? AND st='open'`).bind(x, ' — ' + x + ' تومان لغو (پرداخت پشتوانه تغییر کرد)', now, r.id)); }
    ops.push(fx7Ev(db, row.plan, 'fx7rf', 'استرداد باز کم شد', cut + ' تومان از استرداد باز لغو شد چون پرداخت پشتوانه‌ی آن ' + (st === 'del' ? 'حذف شد' : st === 'bounce' ? 'برگشت خورد' : 'دوباره در انتظار شد') + '.', req.by, role), bump(db));
    await db.batch(ops); out.fx7rf = cut;
  }
  return out;
}
/* setPaymentStatus's own rule (called only by setPaymentStatus): the period lock and the receipt-day cash close do not stop a cheque from being cashed or bounced later */
async function setPaymentStatusCore(db, req, role) {
  const st = ['wait', 'ok', 'bounce', 'del'].includes(req.st) ? req.st : '';
  const row = st ? await db.prepare('SELECT * FROM pays WHERE id=?').bind(String(req.pid || '')).first() : null;
  if (row && row.kind !== 'chq' && (st === 'wait' || st === 'bounce')) return { ok: false, error: 'فقط چک وضعیت «در انتظار» یا «برگشتی» دارد.' };
  if (!row || row.kind !== 'chq' || st === 'del' || row.st === 'del' || row.st === st) return paySet(db, req, role);
  const set = await loadFinanceSettings(db); if (set.lockDay && tehranDay() <= set.lockDay) return { ok: false, error: 'این دوره‌ی حسابداری بسته شده است.' };
  const r = await db.prepare('UPDATE pays SET st=?, upd=?, note=CASE WHEN ?<>\'\' THEN ? ELSE note END WHERE id=? AND st<>\'del\'').bind(st, nowIso(), tcut(req.note, 300), tcut(req.note, 300), row.id).run();
  if (!r.meta.changes) return { ok: false, error: 'این پرداخت پیدا نشد.' };
  if (st === 'bounce') { try { await addCollectionTask(db, row.plan, 'چک برگشتی ' + (Number(row.amount) || 0) + ' تومان' + (row.no ? ' (شماره ' + row.no + ')' : '')); } catch (e) { } }
  await bump(db).run();
  return { ok: true, pay: { patient: tcut(row.name, 60), kind: row.kind, amount: Number(row.amount) || 0, day: tehranDay(row.at), from: row.st, to: st } };
}
/* a voided invoice takes its counter payments with it */
async function voidInvoiceWithPayments(db, req) {
  const r = await voidInvoiceWithPaymentsCore(db, req); FX7_X = null; /* M5: the M4 cache of other services is rebuilt */
  return r;
}
/* voidInvoiceWithPayments's own rule (called only by voidInvoiceWithPayments) */
async function voidInvoiceWithPaymentsCore(db, req) {
  const o = await db.prepare('SELECT id, st FROM fin_inv WHERE id=?').bind(String(req.iid || '')).first();
  const r = await finInvVoid(db, req); if (!r || !r.ok || !o) return r;
  const now = nowIso(), u = await db.prepare(`UPDATE pays SET st='del', upd=?, note=COALESCE(note,'')||' — صورتحساب باطل شد' WHERE substr(id, 1, ?) = ? AND st<>'del'`).bind(now, ('iv-' + o.id.slice(0, 36) + '-').length, 'iv-' + o.id.slice(0, 36) + '-').run();
  if (u.meta.changes) { await bump(db).run(); FIN_SYNC_AT = 0; FIN_FP = ''; }
  return Object.assign({}, r, { pays: u.meta.changes || 0 });
}