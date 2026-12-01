/* ---- q7 (owner, 2026-11-10): plan chosen by reception on the surgery day («ارجاع به پذیرش جهت نوبت‌دهی»); the other plans are archived in data.alts, never deleted ---- */
async function q7Plan(db, req, role) {
  if (!['staff', 'consultant'].includes(role)) return { ok: false, error: 'این کار با منشی یا مشاور است.' };
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (!['confirmed', 'modified'].includes(o.status)) return { ok: false, error: 'طرح این بیمار تأیید نشده است.' };
  const d = parse(o.data, {}) || {}; if (!(d.pay && d.pay.plater && d.alt && d.alt.mode !== 'none')) return { ok: false, error: 'طرح این بیمار قبلاً انتخاب شده است.' };
  const all = [d.s].concat((Array.isArray(d.sx) && d.sx.length) ? d.sx : (d.s2 ? [d.s2] : [])); const n = Math.round(Number(req.pick));
  if (!(n >= 1 && n <= all.length) || !all[n - 1] || typeof all[n - 1] !== 'object') return { ok: false, error: 'طرح را انتخاب کنید.' };
  if (n >= 2 && d.alt.mode !== 'full') return { ok: false, error: 'طرح دوم فقط توضیحی است؛ پزشک باید آن را به‌صورت طرح کامل بنویسد.' };
  const now = nowIso(), who = (req._user && req._user.name) || ({ staff: 'منشی', consultant: 'مشاور' })[role];
  d.alts = { at: now, pick: n, by: tcut(who, 60), mode: d.alt.mode, text: d.alt.text || '', plans: all.map((s, i) => ({ no: i + 1, s })) };
  d.s = all[n - 1]; d.sx = []; d.s2 = null; d.alt = { mode: 'none', text: '' }; d.pay.plater = 0; d.pay.plBy = tcut(who, 60); d.pay.plAt = now;
  const N = v => Math.round(Number(v)); let total = o.total;
  if (req.total != null && d.brand && d.brand !== 'ref') { const t = N(req.total), S0 = N(req.parts && req.parts.S), P0 = N(req.parts && req.parts.P); if ([t, S0, P0].every(v => Number.isFinite(v) && v >= 0 && v < 1e13) && t) { total = t; if (S0 + P0 > 0) { const s2 = Math.round(S0 * t / (S0 + P0)); d.parts = { S: s2, P: t - s2 }; } if (pl10Opt3(d) && req.cash != null) { const c = N(req.cash); if (Number.isFinite(c) && c >= 0) d.pay.cash = String(c); } } }
  await db.batch([db.prepare('UPDATE plans SET data=?, total=?, updatedAt=? WHERE id=?').bind(JSON.stringify(d), total, now, o.id),
    db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, now, tcut(who, 60), role, 'q7Plan', 'plan', 'طرح درمان بیمار انتخاب شد', tcut('طرح ' + n + ' از ' + all.length + ' (توسط ' + who + ')', 300)), bump(db)]);
  return { ok: true, pick: n, total };
}
STAFF_ACTIONS.q7Plan = 1;
{ const _g = fx4Gate; fx4Gate = async function (db, req, role) {
  try { const n = await fx3Step(db, req);
    if (n && n.step === 'surg' && role === 'staff') { const o = n.o || await getRow(db, n.id); if (o) { const d = parse(o.data, {}) || {}; if (d.pay && d.pay.plater && d.alt && d.alt.mode !== 'none') return { ok: false, error: 'طرح درمان بیمار هنوز انتخاب نشده (مشاور به پذیرش ارجاع داده)؛ از «تعیین تکلیف مالی» طرح انتخابی بیمار را ثبت کنید.' }; } } } catch (e) { console.error('q7 gate', e && e.message); }
  return _g.apply(this, arguments); }; }

