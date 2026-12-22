async function checkPaymentGate(db, req, role) {
  /* q7: reception cannot refer to the surgeon while the plan the patient chose is not recorded yet */
  try { const n = await gatedPaymentStep(db, req);
    if (n && n.step === 'surg' && role === 'staff') { const o = n.o || await getRow(db, n.id); if (o) { const d = parse(o.data, {}) || {}; if (d.pay && d.pay.plater && d.alt && d.alt.mode !== 'none') return { ok: false, error: 'طرح درمان بیمار هنوز انتخاب نشده (مشاور به پذیرش ارجاع داده)؛ از «تعیین تکلیف مالی» طرح انتخابی بیمار را ثبت کنید.' }; } } } catch (e) { console.error('q7 gate', e && e.message); }
  /* pl10: referral to the surgeon: reception cannot go on with a short payment; the consultant / manager allow it (fx4ok) */
  try { const n = await gatedPaymentStep(db, req);
    if (n && n.step === 'surg' && role === 'staff') { const o = n.o || await getRow(db, n.id);
      if (o) { const d = parse(o.data, {}) || {};
        if (d.pay && d.pay.blater && d.brand === 'ref') return { ok: false, error: 'برند ایمپلنت بیمار هنوز انتخاب نشده؛ از «تعیین تکلیف مالی» برند را بپرسید و ثبت کنید.' };
        const short = await paymentShortageForStep(db, o, 'surg');
        if (short > 0) { const k = 'fx4ok:' + o.id + ':surg'; if (!(await kvGet(db, k))) return { ok: false, error: 'تسویه‌ی مالی بیمار انجام نشده (' + formatPersianNumber(short) + ' تومان مانده)؛ اول از «تعیین تکلیف مالی» نقد و چک‌ها را طبق طرح ثبت کنید. استثنا فقط با اجازه‌ی مشاور یا مدیر.' }; if (tcut(req.payAck, 300).length < 3) req.payAck = 'با اجازه‌ی مشاور / مدیر'; } } } } catch (e) { console.error('pl10 gate', e && e.message); }
  /* fix7c R7: delivery when no lab order was ever placed asks first («F7NOLAB|…»; «noLabAck» continues) */
  if (!req.noLabAck) { try { const ask = await askDeliveryWithoutLabOrder(db, req); if (ask) return ask; } catch (e) { console.error('fix7c nolab', e && e.message); } }
  /* fix7b A5 / W1: while the gate runs, logPaymentGateAck only queues the ack (written by handle after the step succeeded) */
  req._fx7defer = 1;
  try {
    /* fix6a: delivery while the lab is still making an order asks first («F6LAB|…»; «labAck» continues) */
    if (!req.labAck) { try { const ask = await askDeliveryWithOpenLab(db, req); if (ask) return ask; } catch (e) { console.error('fix6a deliv', e && e.message); } }
    const n = await gatedPaymentStep(db, req); if (!n) return null;
    const o = n.o || await getRow(db, n.id); if (!o) return null;
    const d = parse(o.data, {}) || {};
    if ((n.step === 'surg' || n.step === 'deliv') && o.status === 'modified' && d.fx4chg) return { ok: false, error: 'طرح درمان این بیمار بعد از تأیید تغییر کرده است؛ ' + (n.step === 'surg' ? 'قبل از جراحی' : 'قبل از تحویل پروتز') + ' مشاور باید طرح تازه را تأیید کند و از بیمار امضا بگیرد.' };
    const short = await paymentShortageForStep(db, o, n.step); if (!(short > 0)) return null;
    if (!FX4_ACK[role]) { /* doctor, surgery, accountant: reception or the consultant decides */
      const k = 'fx4ok:' + o.id + ':' + n.step;
      if (await kvGet(db, k)) { req._fx4ok = k; return null; } /* fx5: removed after the step succeeds */
      if (!(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='payok' AND done=0").bind(o.id).first())) await db.batch([taskIns(db, o, 'payok', tehranDay(), n.step), bump(db)]);
      return { ok: false, error: 'پرداخت بیمار طبق قرار کامل نیست؛ «' + FX3_SL[n.step] + '» منتظر تأیید پذیرش یا مشاور است. برای پذیرش کار «تأیید ادامه با پرداخت ناقص» ساخته شد؛ بعد از تأیید دوباره بزنید.' };
    }
    const ack = tcut(req.payAck, 300);
    if (ack.length < 3) return { ok: false, needAck: 1, error: 'ACK|' + short + '|' + n.step + '|پرداخت بیمار طبق قرار کامل نیست.' };
    await logPaymentGateAck(db, o, n.step, short, ack, req, role);
    return null;
  } finally { req._fx7defer = 0; }
}
async function logPaymentGateAck(db, o, step, short, why, req, role) {
  /* fix7b A5 / W1: inside checkPaymentGate the ack is only queued */
  if (req && req._fx7defer) { (req._fx7acks = req._fx7acks || []).push([o, step, short, why, role]); return; }
  const who = (req._user && req._user.name) || tcut(req.by, 60) || '';
  const ops = [db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, nowIso(), tcut(who, 60), role, 'fxAck', 'fin', 'ادامه بدون پرداخت کامل · ' + FX3_SL[step], tcut('مانده ' + short + ' تومان — دلیل: ' + why, 500))];
  if (!(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='collect' AND done=0").bind(o.id).first())) ops.push(taskIns(db, o, 'collect', tehranDay(), tcut(FX3_SL[step] + ' با ' + formatPersianNumber(short) + ' تومان مانده — ' + why, 300)));
  ops.push(bump(db)); await db.batch(ops);
}
/* reception / consultant / manager allows the doctor or the surgery room to go on although the payment is short */
async function allowStepWithShortPayment(db, req, role) {
  if (role === 'staff' && String(req.step || '') === 'surg') return { ok: false, error: 'اجازه‌ی ارجاع به جراح بدون تسویه فقط با مشاور یا مدیر است.' }; /* referral to the surgeon without settling only by the consultant / manager */
  if (!FX4_ACK[role]) return { ok: false, error: 'این تأیید با پذیرش، مشاور یا مدیر است.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const step = ['surg', 'dis', 'deliv'].includes(req.step) ? req.step : ''; if (!step) return { ok: false, error: 'مرحله نامعتبر است.' };
  const why = tcut(req.reason, 300); if (why.length < 3) return { ok: false, error: 'دلیل را بنویسید.' };
  const short = await paymentShortageForStep(db, o, step);
  if (short > 0) await logPaymentGateAck(db, o, step, short, why, req, role);
  await db.batch([kvSet(db, 'fx4ok:' + o.id + ':' + step, JSON.stringify({ at: nowIso(), why })), closeTasks(db, o.id, ['payok'], 'ادامه تأیید شد: ' + why), bump(db)]);
  return { ok: true, short };
}