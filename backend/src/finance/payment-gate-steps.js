/* ---- fx3: payment gate (warning + logged reason + collection task), payment fixes ---- */
const FX3_G = { toSurgery: 1, discharge: 1, prosSet: 1, prosSess: 1, apptSet: 1, sendDoc: 1 }; /* sendDoc: fx5 sendDoc gate */
const FX3_SL = { surg: 'ارجاع به جراحی', dis: 'ترخیص', deliv: 'تحویل پروتز' };
const isProsthesisInProgress = pr => pr && pr.stage && !['done', 'tmpd', 'heal', 'tmpx', 'fail', 'pause'].includes(pr.stage);
/* the payment-gated step of this request, or null when there is none or the step cannot happen anyway */
async function gatedPaymentStep(db, req) {
  const n = await findPaymentStepOfRequest(db, req);
  /* the payment question is not asked when the referral itself is impossible (lost, prosthesis-only, not confirmed, still in a cartable) */
  if (n && n.step === 'surg') { const o = n.o || await getRow(db, n.id);
    if (!o || o.queue === 'lost' || isProsthesisOnlyPatient(o) || !isPlanConfirmed(o) || FX7A_CART.includes(o.queue || '') || o.queue === 'undecided') return null; }
  /* the payment gate asks only for a step that can happen */
  if (!n) return n;
  try { if (n.step === 'surg' || n.step === 'dis') { const o = n.o || await getRow(db, n.id); if (!o) return null; if (n.step === 'surg' ? isSurgeryReferralBlocked(o) : await isDischargeBlocked(db, o)) return null; } } catch (e) { console.error('fix7b step', e && e.message); }
  return n;
}
/* which payment-gated step the action asks for: surgery, discharge or prosthesis delivery (null: none) */
async function findPaymentStepOfRequest(db, req) {
  const a = req.action, id = String(req.id || '');
  if (a === 'toSurgery' || (a === 'sendDoc' && req.kind === 'surg' && id)) return { id, step: 'surg' };
  if (a === 'discharge') return { id, step: 'dis' };
  if (a === 'prosSet') return req.stage === 'done' ? { id, step: 'deliv' } : null;
  if (a === 'prosSess') { if (req.work !== 'deliv') return null; const o = await getRow(db, id); return o && isProsthesisInProgress(parse(o.pros, null)) ? { id, step: 'deliv', o } : null; }
  if (a === 'apptSet') { if (req.st !== 'done' || !req.aid) return null; const ap = await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(String(req.aid)).first(); if (!ap || ap.kind !== 'deliv' || !ap.plan) return null;
    const o = await getRow(db, ap.plan); return o && isProsthesisInProgress(parse(o.pros, null)) ? { id: ap.plan, step: 'deliv', o } : null; }
  return null;
}
/* what the agreement asks for by this step: the surgery part before surgery / discharge, everything (and any extra surgery work) before the prosthesis is delivered */
async function agreedPaymentShortage(db, o, step) {
  const d = parse(o.data, {}) || {}, pt = d.parts && typeof d.parts === 'object' ? d.parts : null, sg = parse(o.surg, {}) || {};
  const S = pt ? Math.max(0, Number(pt.S) || 0) : 0, T = Math.max(0, Number(o.total) || 0);
  const need = step === 'deliv' ? T + Math.max(0, Number(sg.diff) || 0) : Math.min(S, T || S);
  if (!(need > 0)) return 0;
  const p = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM pays WHERE plan=? AND st IN ('ok','wait')").bind(o.id).first();
  const r = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st='paid'").bind(o.id).first();
  return Math.max(0, need - ((Number(p && p.s) || 0) - (Number(r && r.s) || 0)));
}
async function checkAgreedPaymentGate(db, req, role) {
  const n = await gatedPaymentStep(db, req); if (!n) return null;
  const o = n.o || await getRow(db, n.id); if (!o) return null;
  const short = await agreedPaymentShortage(db, o, n.step); if (!(short > 0)) return null;
  const ack = tcut(req.payAck, 300), money = ['staff', 'consultant', 'manager', 'accountant'].includes(role);
  if (ack.length < 3) return { ok: false, needAck: 1, error: 'ACK|' + (money ? short : 0) + '|' + n.step + '|' + (money ? 'پرداخت بیمار طبق قرار کامل نیست.' : 'پرداخت بیمار طبق قرار کامل نیست؛ با پذیرش یا مشاور هماهنگ کنید.') };
  const who = (req._user && req._user.name) || tcut(req.by, 60) || '';
  const ops = [db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, nowIso(), tcut(who, 60), role, 'fxAck', 'fin', 'ادامه بدون پرداخت کامل · ' + FX3_SL[n.step], tcut('مانده ' + short + ' تومان — دلیل: ' + ack, 500))];
  if (!(await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='collect' AND done=0").bind(o.id).first())) ops.push(taskIns(db, o, 'collect', tehranDay(), tcut(FX3_SL[n.step] + ' با ' + formatPersianNumber(short) + ' تومان مانده — ' + ack, 300)));
  ops.push(bump(db)); await db.batch(ops); return null;
}
async function addCollectionTask(db, planId, info) {
  const o = await getRow(db, planId); if (!o) return;
  if (await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='collect' AND done=0").bind(o.id).first()) return;
  await db.batch([taskIns(db, o, 'collect', tehranDay(), tcut(info, 300)), bump(db)]);
}
async function addLostPatientPaymentTask(db, id) {
  const o = await getRow(db, String(id || '')); if (!o || o.queue !== 'lost') return;
  const p = await db.prepare("SELECT COALESCE(SUM(CASE WHEN st='ok' THEN amount ELSE 0 END),0) ok, COALESCE(SUM(CASE WHEN st='wait' THEN amount ELSE 0 END),0) w FROM pays WHERE plan=?").bind(o.id).first();
  if (!(Number(p.ok) > 0 || Number(p.w) > 0)) return;
  if (await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='paylost' AND done=0").bind(o.id).first()) return;
  await db.batch([taskIns(db, o, 'paylost', tehranDay(), 'دریافتی ' + p.ok + (Number(p.w) ? ' · چک منتظر وصول ' + p.w : '')), bump(db)]);
}