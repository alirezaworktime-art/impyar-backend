/* a refund outside the surgery settlement: a lost patient, a plan confirmed again for less, an over-payment */
async function createPatientRefund(db, req, role) {
  { const e = amountError(req.amount, 'استرداد'); if (e) return { ok: false, error: e }; } /* W2: amount check */
  if (!['consultant', 'accountant'].includes(role)) return { ok: false, error: 'استرداد را مشاور یا حسابدار ثبت می‌کند.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const a = Math.max(0, Math.min(1e13, parseInt(String(req.amount || '').replace(/[^\d]/g, ''), 10) || 0)), note = tcut(req.note, 300);
  if (!a) return { ok: false, error: 'مبلغ استرداد را وارد کنید.' };
  if (note.length < 3) return { ok: false, error: 'علت استرداد را بنویسید.' };
  const b = await getPatientBalance(db, o);
  if (a > b.credit) return { ok: false, error: b.credit > 0 ? 'بستانکاری قابل استرداد این بیمار ' + b.credit + ' تومان است.' : 'این بیمار بستانکار نیست' + (b.rfOpen ? ' (استرداد باز ' + b.rfOpen + ' تومان قبلاً ثبت شده)' : '') + '.' };
  const now = nowIso(), id = 'rf4-' + o.id.slice(0, 40) + '-' + Date.now().toString(36);
  await db.batch([db.prepare('INSERT INTO refunds (id,plan,name,amount,note,st,by,at,paidAt,paidBy,method,upd) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, o.id, o.name || '', a, note, 'open', tcut(req.by, 60), now, '', '', '', now),
    closeTasks(db, o.id, ['paylost'], 'استرداد ثبت شد'), bump(db)]);
  return { ok: true, id };
}
async function cancelPatientRefund(db, req, role) {
  if (!['consultant', 'accountant'].includes(role)) return { ok: false, error: 'لغو استرداد با مشاور یا حسابدار است.' };
  const x = await db.prepare('SELECT * FROM refunds WHERE id=?').bind(String(req.rid || '')).first(); if (!x) return { ok: false, error: 'مورد استرداد پیدا نشد.' };
  if (x.st === 'cancel') return { ok: true }; if (x.st !== 'open') return { ok: false, error: 'این استرداد پرداخت شده و لغو نمی‌شود.' };
  const note = tcut(req.note, 300); if (note.length < 3) return { ok: false, error: 'علت لغو را بنویسید.' };
  await db.batch([db.prepare(`UPDATE refunds SET st='cancel', note=COALESCE(note,'')||' — لغو: '||?, upd=? WHERE id=? AND st='open'`).bind(note, nowIso(), x.id), bump(db)]);
  return { ok: true, plan: x.plan, amount: Number(x.amount) || 0 };
}