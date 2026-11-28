/* ---- R2 (rv2 A2): an open refund is netted against a new extra surgery cost; only the remainder is collected ---- */
async function fx7NetPlan(db, id, by, role, dry) {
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
{ const _sg = surgSave; surgSave = async (db, req) => { const r = await _sg(db, req);
  if (r && r.ok) { try { const n = await fx7NetPlan(db, req.id, req.by || 'سیستم', 'surgery'); if (n.used) { r.settle = n.settle; r.fx7net = n.used; } } catch (e) { console.error('fix7d net', e && e.message); } } return r; }; }
{ const _ss = surgStop; surgStop = async (db, req) => { const r = await _ss(db, req);
  if (r && r.ok) { try { const n = await fx7NetPlan(db, req.id, req.by || 'سیستم', 'staff'); if (n.used) { r.settle = n.settle; r.fx7net = n.used; } } catch (e) { console.error('fix7d net', e && e.message); } } return r; }; }

/* ---- settleDone: amounts (M7), closed day (M2), card terminal (B5), card-to-card (M3), netting of an earlier open refund (R2) ---- */
{ const _sd = settleDone; settleDone = async (db, req) => {
  await fx7Init(db);
  const role = req._role || req._r5 || '';
  const e = fx7AmtList(req.pays, 'دریافت') || fx7AmtErr(req.refund && req.refund.amount, 'استرداد') || fx7AmtErr(req.waive && req.waive.amount, 'رایگان'); if (e) return { ok: false, error: e };
  const P = Array.isArray(req.pays) ? req.pays.slice(0, 24) : [];
  if (P.length && role !== 'accountant' && await fx7Closed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) + ' «بعداً» را بزنید تا حسابدار دریافت را ثبت کند.' };
  for (const p of P) if (p && p.kind === 'card') { if (p.pos ? !(await fx7PosOk(db, p.pos)) : !FIN1_ACC.includes(p.acct)) return { ok: false, error: p.pos ? 'کارتخوان انتخاب‌شده پیدا نشد.' : 'کارتخوان (یا حساب کارت‌به‌کارت) را انتخاب کنید.' }; }
  for (const p of P) { const c = cleanPay(p); if (!c.kind || !c.amount) return { ok: false, error: 'نوع و مبلغ پرداخت را درست وارد کنید.' }; if (c.kind === 'chq' && !c.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; }
  const pays = []; for (const p of P) pays.push(await fx7MapPay(db, p));
  const o = await getRow(db, String(req.id || ''));
  if (o && o.settle === 'pending' && req.actual === undefined) { /* R2 for a difference that became pending before this version */
    const dry = await fx7NetPlan(db, o.id, req.by, role, true);
    if (dry.used) { const sum = pays.reduce((s, p) => s + (cleanPay(p).amount || 0), 0), wv = req.waive && typeof req.waive === 'object' ? (parseInt(toEnD(req.waive.amount).replace(/[^\d]/g, ''), 10) || 0) : 0;
      if (sum + wv > dry.open - dry.used) return { ok: false, error: 'استرداد باز ' + dry.used + ' تومانی بیمار با این مبلغ تهاتر می‌شود؛ فقط ' + (dry.open - dry.used) + ' تومان دریافت کنید.' };
      const n = await fx7NetPlan(db, o.id, req.by, role);
      if (n.settle === 'done') return { ok: true, fx7net: n.used, msg: 'با استرداد باز تهاتر شد؛ دریافتی لازم نیست.' }; } }
  const out = await _sd(db, Object.assign({}, req, { pays }));
  if (out && out.ok && o) { try { await fx7FixXfer(db, o.id); } catch (x) { } }
  return out;
}; }