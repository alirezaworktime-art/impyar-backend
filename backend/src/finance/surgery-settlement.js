async function settleDone(db, req) { /* folded (step2 batch 13): base (settleDoneCore) → R2 */
  /* fix7d / R2: amounts (M7), closed day (M2), card terminal (B5), card-to-card (M3), netting of an earlier open refund (R2) */
  await initPaymentFields(db);
  const role = req._role || req._r5 || '';
  const e = fx7AmtList(req.pays, 'دریافت') || amountError(req.refund && req.refund.amount, 'استرداد') || amountError(req.waive && req.waive.amount, 'رایگان'); if (e) return { ok: false, error: e };
  const P = Array.isArray(req.pays) ? req.pays.slice(0, 24) : [];
  if (P.length && role !== 'accountant' && await isCashDayClosed(db, tehranDay())) return { ok: false, error: FX7_CLOSED(tehranDay()) + ' «بعداً» را بزنید تا حسابدار دریافت را ثبت کند.' };
  for (const p of P) if (p && p.kind === 'card') { if (p.pos ? !(await isKnownCardReader(db, p.pos)) : !FIN1_ACC.includes(p.acct)) return { ok: false, error: p.pos ? 'کارتخوان انتخاب‌شده پیدا نشد.' : 'کارتخوان (یا حساب کارت‌به‌کارت) را انتخاب کنید.' }; }
  for (const p of P) { const c = cleanPay(p); if (!c.kind || !c.amount) return { ok: false, error: 'نوع و مبلغ پرداخت را درست وارد کنید.' }; if (c.kind === 'chq' && !c.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; }
  const pays = []; for (const p of P) pays.push(await mapPaymentAccount(db, p));
  const o = await getRow(db, String(req.id || ''));
  if (o && o.settle === 'pending' && req.actual === undefined) { /* R2 for a difference that became pending before this version */
    const dry = await netRefundAgainstExtraCost(db, o.id, req.by, role, true);
    if (dry.used) { const sum = pays.reduce((s, p) => s + (cleanPay(p).amount || 0), 0), wv = req.waive && typeof req.waive === 'object' ? (parseInt(toEnD(req.waive.amount).replace(/[^\d]/g, ''), 10) || 0) : 0;
      if (sum + wv > dry.open - dry.used) return { ok: false, error: 'استرداد باز ' + dry.used + ' تومانی بیمار با این مبلغ تهاتر می‌شود؛ فقط ' + (dry.open - dry.used) + ' تومان دریافت کنید.' };
      const n = await netRefundAgainstExtraCost(db, o.id, req.by, role);
      if (n.settle === 'done') return { ok: true, fx7net: n.used, msg: 'با استرداد باز تهاتر شد؛ دریافتی لازم نیست.' }; } }
  const out = await settleDoneCore(db, Object.assign({}, req, { pays }));
  if (out && out.ok && o) { try { await fixCardTransferRows(db, o.id); } catch (x) { } }
  return out;
}
async function settleDoneCore(db, req) { /* the base settleDone; called only by settleDone (with a copy of req carrying the mapped pays) */
  const o = await getRow(db, req.id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.settle !== 'pending') return { ok: false, error: 'تسویه‌ی این بیمار قبلاً ثبت شده است.' };
  const sg = parse(o.surg, null) || {};
  if (req.actual !== undefined && (req._role === 'consultant' || req._role === 'manager') && !sg.arc) { const ac = Math.round(Number(req.actual)); if (Number.isFinite(ac) && ac >= 0 && ac < 1e13 && ac !== Number(sg.actual)) { await db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, nowIso(), tcut(req.by, 60), req._role, 'fx5ac', 'fin', 'هزینه‌ی جراحی هنگام تسویه دوباره حساب شد', 'از ' + (Number(sg.actual) || 0) + ' به ' + ac).run(); sg.fx4ac = { from: Number(sg.actual) || 0, to: ac, at: nowIso() }; sg.actual = ac; sg.diff = ac - (Number(sg.planned) || 0); } } /* fx4: counted again by the person who settles */
  const P = (Array.isArray(req.pays) ? req.pays : []).slice(0, 24).map(cleanPay), open = (Number(sg.diff) || 0) - (Number(sg.settledDiff) || 0);
  for (const p of P) {
    if (!p.kind || !p.amount) return { ok: false, error: 'نوع و مبلغ پرداخت را درست وارد کنید.' };
    if (p.kind === 'chq' && !p.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; { const e1 = id1Chq(p); if (e1) return { ok: false, error: e1 }; }
  }
  if (P.length && !(open > 0)) return { ok: false, error: 'برای این بیمار مبلغی برای دریافت نمانده است.' };
  const rfq = req.refund && typeof req.refund === 'object' ? req.refund : null, rfa = rfq ? Math.max(0, Math.min(1e13, parseInt(String(rfq.amount || '').replace(/[^\d]/g, ''), 10) || 0)) : 0;
  if (rfq && !(open < 0)) return { ok: false, error: 'این بیمار بستانکار نیست.' };
  if (rfq && (!rfa || rfa > -open)) return { ok: false, error: 'مبلغ استرداد درست نیست.' };
  if (P.length && P.reduce((a, p) => a + p.amount, 0) > open) return { ok: false, error: 'جمع مبلغ‌ها از اختلاف بیشتر است.' };
  { const wq = req.waive && typeof req.waive === 'object' ? req.waive : null, wv = wq ? Math.max(0, Math.min(1e13, parseInt(String(wq.amount || '').replace(/[^\d]/g, ''), 10) || 0)) : 0; /* fx4: free (waived) part of a higher surgery cost */
    if (wq) { if (!(open > 0)) return { ok: false, error: 'برای این بیمار مبلغی برای بخشودن نمانده است.' }; if (!wv) return { ok: false, error: 'مبلغ رایگان را وارد کنید.' }; if (tcut(wq.note, 300).length < 3) return { ok: false, error: 'دلیل رایگان بودن را بنویسید.' }; if (wv + P.reduce((a, p) => a + p.amount, 0) > open) return { ok: false, error: 'مبلغ رایگان و دریافتی از اختلاف بیشتر است.' };
      sg.waived = (Number(sg.waived) || 0) + wv; sg.waiveNote = tcut(wq.note, 300); req._wv = wv; } }
  if (rfa) { const pb = await getPatientBalance(db, Object.assign({}, o, { surg: JSON.stringify(sg) })); if (rfa > pb.credit) return { ok: false, error: pb.credit > 0 ? 'حداکثر استرداد ' + pb.credit + ' تومان است (پرداختی بیمار منهای هزینه‌ی تازه‌ی درمان). باقی را «از مانده کم شود» ثبت کنید.' : (pb.rest > 0 ? 'بیمار با هزینه‌ی تازه‌ی درمان هنوز ' + pb.rest + ' تومان بدهکار است (یا چک در راه دارد)' : 'پرداختی بیمار از هزینه‌ی تازه‌ی درمان بیشتر نیست' + (pb.rfOpen ? ' (استرداد باز ' + pb.rfOpen + ' تومان قبلاً ثبت شده)' : '')) + '؛ «از مانده کم شود» را انتخاب کنید.' }; } /* fx4 */
  if (rfa) { const pr0 = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM pays WHERE plan=? AND st='ok'").bind(o.id).first(), rf0 = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st<>'cancel'").bind(o.id).first(), cr = (Number(pr0.s) || 0) - (Number(rf0.s) || 0); /* fx3 */
    if (rfa > cr) return { ok: false, error: 'مبلغ استرداد از پولی که بیمار واقعاً پرداخته بیشتر است' + (cr > 0 ? ' (حداکثر ' + cr + ' تومان)' : '؛ بیمار پرداختی ندارد') + '. باقی را «کم از بدهی» ثبت کنید.' }; }
  const now = nowIso(), by = tcut(req.by, 60), sn = (Number(sg.settleN) || 0) + 1;
  sg.settledAt = now; sg.settleNote = tcut(req.note, 500); sg.settleBy = by; sg.settledDiff = Number(sg.diff) || 0; sg.settleN = sn;
  if (rfa) sg.refund = { amount: rfa, at: now, by };
  const ops = [db.prepare(`UPDATE plans SET settle='done', surg=? WHERE id=? AND settle='pending'`).bind(JSON.stringify(sg), o.id), bump(db)];
  P.forEach((p, i) => ops.push(db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind('st-' + o.id + '-' + sn + '-' + i, o.id, o.name || '', p.kind, 's', p.amount, p.due, p.no, p.bank, p.kind === 'chq' ? 'wait' : 'ok', now, by, p.note || 'تسویه‌ی اختلاف جراحی', now, p.pos)));
  { const got = P.reduce((a, p) => a + p.amount, 0) + (req._wv || 0); if (open > 0 && got < open) ops.push(taskIns(db, o, 'collect', tehranDay(), tcut('تسویه‌ی اختلاف جراحی: ' + (open - got) + ' تومان مانده' + (req.note ? ' — ' + req.note : ''), 300))); } /* fx3 */
  if (rfa) ops.push(db.prepare('INSERT OR IGNORE INTO refunds (id,plan,name,amount,note,st,by,at,paidAt,paidBy,method,upd) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind('rf-' + o.id + '-' + sn, o.id, o.name || '', rfa, tcut(rfq.note, 300), 'open', by, now, '', '', '', now));
  await db.batch(ops);
  return { ok: true };
}