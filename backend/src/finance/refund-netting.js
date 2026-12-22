/* ---- R2 (rv2 A2): an open refund is netted against a new extra surgery cost; only the remainder is collected ---- */
async function netRefundAgainstExtraCost(db, id, by, role, dry) {
  const o = await getRow(db, String(id || '')); if (!o || o.settle !== 'pending') return { used: 0 };
  const sg = parse(o.surg, null) || {}, open = (Number(sg.diff) || 0) - (Number(sg.settledDiff) || 0); if (!(open > 0)) return { used: 0, open };
  const rfs = (await db.prepare(`SELECT id, amount, note FROM refunds WHERE plan=? AND st='open' ORDER BY at DESC, id DESC`).bind(o.id).all()).results;
  const have = rfs.reduce((s, r) => s + (Number(r.amount) || 0), 0); if (!have) return { used: 0, open };
  const used = Math.min(open, have); if (dry) return { used, open };
  let left = used; const now = nowIso(), ops = [];
  for (const r of rfs) { if (left <= 0) break; const a = Number(r.amount) || 0, x = Math.min(a, left); left -= x;
    if (x === a) ops.push(db.prepare(`UPDATE refunds SET st='cancel', note=COALESCE(note,'')||?, upd=? WHERE id=? AND st='open'`).bind(' — تهاتر با هزینه‌ی اضافه‌ی جراحی', now, r.id));
    else ops.push(db.prepare(`UPDATE refunds SET amount=amount-?, note=COALESCE(note,'')||?, upd=? WHERE id=? AND st='open'`).bind(x, ' — ' + x + ' تومان تهاتر با هزینه‌ی اضافه‌ی جراحی', now, r.id)); }
  sg.settledDiff = (Number(sg.settledDiff) || 0) + used; sg.fx7net = (Array.isArray(sg.fx7net) ? sg.fx7net : []).concat([{ at: now, amount: used }]);
  const rest = open - used, st = rest > 0 ? 'pending' : 'done'; if (st === 'done') { sg.settledAt = now; sg.settleNote = 'تهاتر با استرداد باز'; sg.settleBy = tcut(by, 60); }
  ops.unshift(db.prepare(`UPDATE plans SET surg=?, settle=? WHERE id=? AND settle='pending'`).bind(JSON.stringify(sg), st, o.id));
  ops.push(fx7Ev(db, o.id, 'fx7net', 'تهاتر استرداد باز با هزینه‌ی اضافه‌ی جراحی', used + ' تومان از استرداد باز کم شد' + (rest > 0 ? '؛ ' + rest + ' تومان برای دریافت مانده است.' : '؛ چیزی برای دریافت نمانده است.'), by, role), bump(db));
  await db.batch(ops); FIN_FP = ''; FIN_SYNC_AT = 0;
  return { used, open, rest, settle: st };
}

/* ---- settleDone: amounts (M7), closed day (M2), card terminal (B5), card-to-card (M3), netting of an earlier open refund (R2) — folded into lab/017-lab7.js (step2 batch 13) ---- */