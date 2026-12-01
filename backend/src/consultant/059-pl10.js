/* ---- pl10 (owner, 2026-11-05): brand chosen later by the patient (reception sets it, terms of the consultant, amounts of that brand);
   «۷۰٪ نقد، بقیه روز قالب‌گیری» (opt 3, % of the whole plan before surgery); referral to the surgeon locked until the surgery part is
   settled — only the consultant or the manager can allow it with a reason. ---- */
const PL10_B = ['ir', 'ko', 'it', 'sw', 'rt'];
const pl10Opt3 = d => d && d.pay && String(d.pay.opt) === '3';
const pl10Pct = d => { const v = Number(toEnD(String((d && d.pay && d.pay.c3) || '')).replace(/[^\d.]/g, '')); return v > 0 && v <= 100 ? v : 70; };
/* opt 3: before surgery / discharge only the agreed % of the whole plan is asked for */
{ const _fs = fx4Short; fx4Short = async function (db, o, step) {
  try { if (o && step !== 'deliv') { const d = parse(o.data, {}) || {}; if (pl10Opt3(d)) { const b = await fx4Bal(db, o), T = Math.max(0, Number(o.total) || 0), got = b.paid + b.wait, need = Math.min(T, Math.round(T * pl10Pct(d) / 100)); return Math.max(0, (step === 'dis' ? need + Math.max(0, (b.diff || 0) - (b.waived || 0)) : need) - got); } } } catch (e) { console.error('pl10 short', e && e.message); }
  return _fs.apply(this, arguments); }; }
/* referral to the surgeon: reception cannot go on with a short payment; the consultant / manager allow it (fx4ok) */
{ const _g = fx4Gate; fx4Gate = async function (db, req, role) {
  try { const n = await fx3Step(db, req);
    if (n && n.step === 'surg' && role === 'staff') { const o = n.o || await getRow(db, n.id);
      if (o) { const d = parse(o.data, {}) || {};
        if (d.pay && d.pay.blater && d.brand === 'ref') return { ok: false, error: 'برند ایمپلنت بیمار هنوز انتخاب نشده؛ از «تعیین تکلیف مالی» برند را بپرسید و ثبت کنید.' };
        const short = await fx4Short(db, o, 'surg');
        if (short > 0) { const k = 'fx4ok:' + o.id + ':surg'; if (!(await kvGet(db, k))) return { ok: false, error: 'تسویه‌ی مالی بیمار انجام نشده (' + ux2N(short) + ' تومان مانده)؛ اول از «تعیین تکلیف مالی» نقد و چک‌ها را طبق طرح ثبت کنید. استثنا فقط با اجازه‌ی مشاور یا مدیر.' }; if (tcut(req.payAck, 300).length < 3) req.payAck = 'با اجازه‌ی مشاور / مدیر'; } } } } catch (e) { console.error('pl10 gate', e && e.message); }
  return _g.apply(this, arguments); }; }
{ const _a = fx4Allow; fx4Allow = async function (db, req, role) { if (role === 'staff' && String(req.step || '') === 'surg') return { ok: false, error: 'اجازه‌ی ارجاع به جراح بدون تسویه فقط با مشاور یا مدیر است.' }; return _a.apply(this, arguments); }; }
/* reception (or the consultant) records the brand the patient chose later */
async function pl10Brand(db, req, role) {
  if (!['staff', 'consultant'].includes(role)) return { ok: false, error: 'این کار با منشی یا مشاور است.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (!['confirmed', 'modified'].includes(o.status)) return { ok: false, error: 'طرح این بیمار تأیید نشده است.' };
  const d = parse(o.data, {}) || {}; if (!(d.pay && d.pay.blater && d.brand === 'ref')) return { ok: false, error: 'برند این بیمار قبلاً تعیین شده است.' };
  const b = String(req.brand || ''); if (!PL10_B.includes(b)) return { ok: false, error: 'برند را انتخاب کنید.' };
  const N = v => Math.round(Number(v)), total = N(req.total), S0 = N(req.parts && req.parts.S), P0 = N(req.parts && req.parts.P);
  if (![total, S0, P0].every(v => Number.isFinite(v) && v >= 0 && v < 1e13) || !total) return { ok: false, error: 'مبلغ طرح درست نیست.' };
  const now = nowIso(), who = (req._user && req._user.name) || ({ staff: 'منشی', consultant: 'مشاور' })[role];
  d.brand = b; d.pay.blater = 0; d.pay.blBy = tcut(who, 60); d.pay.blAt = now;
  if (S0 + P0 > 0) { const s2 = Math.round(S0 * total / (S0 + P0)); d.parts = { S: s2, P: total - s2 }; }
  if (pl10Opt3(d) && req.cash != null) { const c = N(req.cash); if (Number.isFinite(c) && c >= 0) d.pay.cash = String(c); }
  await db.batch([db.prepare('UPDATE plans SET data=?, total=?, updatedAt=? WHERE id=?').bind(JSON.stringify(d), total, now, o.id),
    db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, now, tcut(who, 60), role, 'pl10Brand', 'fin', 'برند بیمار انتخاب شد', tcut('برند ' + ({ ir: 'ایرانی', ko: 'کره‌ای', it: 'ایتالیایی', sw: 'سوئیسی', rt: 'Root' })[b] + ' · جمع طرح ' + total, 300)), bump(db)]);
  return { ok: true, brand: b, total };
}
STAFF_ACTIONS.pl10Brand = 1;
/* reception: the remaining 30 % (opt 3) shows on the impression appointment */
queue0 = (orig => async function (db, v, sv, role, td) {
  const r = await orig.apply(this, arguments);
  if (role === 'staff' && r && r.ok) { try {
    const A = (Array.isArray(r.appts) ? r.appts : []).filter(a => a && a.plan && a.kind === 'impr' && a.st === 'set' && a.day >= td);
    const M = {}; for (const id of [...new Set(A.map(a => a.plan))].slice(0, 100)) { const o = await getRow(db, id); if (!o || !['confirmed', 'modified'].includes(o.status)) continue; const d = parse(o.data, {}) || {}; if (!pl10Opt3(d)) continue; const s = await fx4Short(db, o, 'deliv'); if (s > 0) M[id] = s; }
    A.forEach(a => { if (M[a.plan]) a.owe = M[a.plan]; });
  } catch (e) { console.error('pl10 owe', e && e.message); } }
  return r;
})(queue0);
