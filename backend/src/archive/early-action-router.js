async function listPaperFileDoctors(db) {
  await finInit(db);
  const { results } = await db.prepare(`SELECT name FROM fin_payee WHERE kind='doctor' AND active=1 ORDER BY ord, name`).all();
  return { ok: true, docs: results.map(r => r.name), def: { unc: 0, heal: 0 } };
}
/* actions answered before the role switch of the main router; null = not answered here */
async function routeEarlyActions(db, req, role) {
  /* dm6 (owner, 2026-11-24): payment requests, petty cash, hand-over, financial documents (routePaymentRequests) */
  if (req && req.action === 'dm6') return routePaymentRequests(db, req, role);
  /* dm3 (owner, 2026-11-24): demo — no «سایر کلینیک‌ها», no «تعامل لابراتوار و پزشک»; booking task after the impression */
  if (role === 'oclin' || role === 'lfdoc' || role === 'lflab') return { ok: false, error: 'این کارتابل در این نسخه نیست.' };
  { const a = String(req && req.action || ''); if (a === 'oc' || a === 'lf' || a === 'lfPw') return { ok: false, error: 'این بخش در این نسخه نیست.' }; }
  if (role === 'lab') return { ok: false, error: 'کارتابل لابراتوار در این نسخه نیست.' };
  /* follow-up of the lab orders; an order that arrived closes its «labready» task when the next prosthesis appointment is already set */
  if (req && req.action === 'lb') {
    const reply = await runLabFollowUpOp(db, req, role);
    try { if (req.op === 'arrived' && reply && reply.ok) { const l = await db.prepare('SELECT plan FROM labs WHERE id=?').bind(String(req.lid || '')).first();
      if (l && l.plan && await db.prepare("SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('tryin','rabt','deliv','rscr')").bind(l.plan, tehranDay()).first())
        await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='نوبت از قبل داده شده' WHERE plan=? AND kind='labready' AND done=0").bind(nowIso(), l.plan), bump(db)]); } } catch (e) { console.error('dm3 arrived', e && e.message); }
    return reply;
  }
  /* m54c (owner, 2026-11-18): m54Pat «set» and m54Surg refused, «get» gives only the closed state */
  { const a = req && req.action;
  if (a === 'm54Surg' || (a === 'm54Pat' && String(req.op || 'get') !== 'get')) return { ok: false, error: 'این بخش برداشته شده است.' };
  if (a === 'm54Pat') { const id = String(req.id || ''); if (!id) return { ok: false, error: 'بیمار مشخص نیست.' }; return { ok: true, p: {}, s: {}, c: parse(await kvGet(db, 'm54c:' + id), null) }; } }
  /* m54a: extra patient fields (m54Pat), extra surgery fields (m54Surg), closing / reopening a file (m54Close) */
  { const a = req && req.action;
  if (a === 'm54Pat') return handlePatientExtraFields(db, req, role); if (a === 'm54Surg') return saveSurgeryExtraFields(db, req, role); if (a === 'm54Close') return closeOrReopenPatientFile(db, req, role); }
  /* m52a: cash discount on the surgery part (m52SurgDisc) */
  if (req && req.action === 'm52SurgDisc') return handleSurgeryPartDiscount(db, req, role);
  /* m51a: is there another file with this file number / national id (m51Dup) */
  if (req && req.action === 'm51Dup') return findDuplicatePaperFile(db, req, role);
  /* m50b: way of payment of a confirmed plan (m50PayMode) */
  if (req && req.action === 'm50PayMode') return switchPlanPaymentMode(db, req, role);
  /* m43c: tariffs and doctor shares (manager only) */
  if (req && ['m43Get', 'm43Save', 'm43Apply'].includes(req.action)) { if (role !== 'manager') return { ok: false, error: 'تعرفه و سهم پزشکان فقط با ورود مدیر است.' };
    return req.action === 'm43Get' ? getDoctorTariffs(db) : req.action === 'm43Save' ? saveDoctorTariffs(db, req) : rebuildAutomaticInvoices(db, req); }
  /* m43b: the manager corrects a recorded surgery session (surgFix) */
  if (req && req.action === 'surgFix') return once(db, req.sendId, () => fixSurgerySessionByManager(db, req, role), 'surgFix');
  /* m42d: correcting a surgery session (surgEditList / surgEdit) */
  if (req && req.action === 'surgEditList') return role === 'surgery' ? listEditableSurgerySessions(db) : { ok: false, error: 'این فهرست برای ورود پزشک است.' };
  if (req && req.action === 'surgEdit') { if (role !== 'surgery') return { ok: false, error: 'ویرایش جلسه‌ی جراحی فقط با ورود پزشک (کارتابل روز جراحی) ممکن است.' };
    return once(db, req.sendId, () => editSurgerySession(db, req, role), 'surgEdit'); }
  /* m42: shared passwords of the cartables (manager only) */
  if (req && (req.action === 'pwShared' || req.action === 'pwSharedGet')) return role === 'manager' ? handleSharedPasswords(db, req) : { ok: false, error: 'فقط مدیر رمزهای مشترک را خاموش و روشن می‌کند.' };
  /* fix7a: fx7aLeft / fx7aBack / fx7aName, a patient without a name, online-form claim */
  { const a = req && req.action;
  if (a === 'fx7aLeft') return markPatientLeft(db, req, role);
  if (a === 'fx7aBack') return returnPlanToDoctor(db, req, role);
  if (a === 'fx7aName') return savePatientName(db, req, role);
  if (a === 'sendDoc' && req.kind !== 'surg' && req.id && !tcut(req.name, 200) && role === 'staff') { const o = await getRow(db, tcut(req.id, 60)); if (o && !o.name) return { ok: false, error: 'NONAME|' + o.id + '|این بیمار نام ندارد. برای ارسال به پزشک، نام بیمار لازم است؛ نام را بنویسید تا در پرونده ثبت شود.' }; }
  if (a === 'queueAdd' && req.intake && (role === 'staff' || role === 'consultant')) { const g = await claimIntakeForm(db, req); if (g) return g; } }
  /* saving a paper file, payments with an earlier date, the list of doctors for the paper-file form */
  const a = req.action;
  if (a === 'fxArc' && req.arc && typeof req.arc === 'object' && req.arc.v6) return req.sendId ? once(db, req.sendId, () => savePaperFile(db, req, role), 'fxArc6') : savePaperFile(db, req, role);
  if (a === 'payAdd' && req.pay && typeof req.pay === 'object' && req.pay.day && req.pay.day !== tehranDay()) return req.sendId ? once(db, req.sendId, () => saveEarlierPayment(db, req, role), 'payAdd') : saveEarlierPayment(db, req, role);
  if (a === 'arc6Meta') return listPaperFileDoctors(db);
  return null;
}
/* after any payment change: a settled / remaining-debt paper file keeps its balance */
async function updatePaperFileAfterAction(out, req, env) {
  try {
    if (!out || typeof out !== 'object' || out.ok === false) return out;
    const a = req.action, db = env.DB;
    if ((a === 'get' || a === 'pdfFull') && ['doctor', 'surgery', 'lab', 'inventory'].includes(req._role) && out.data && out.data.arc && out.data.arc.v6) { const A = out.data.arc; (A.lines || []).forEach(l => { delete l.price; delete l.amt; }); ['cost', 'net', 'dc', 'dd', 'disc', 'imp', 'vt', 'rem', 'settled'].forEach(k => delete A[k]); return out; }
    if (!['payAdd', 'paySet', 'refundPay', 'settleDone', 'fx4Refund', 'fx4RefundCancel'].includes(a)) return out;
    let id = String(req.id || req.plan || '');
    if (a === 'paySet' && req.pid) { const p = await db.prepare('SELECT plan FROM pays WHERE id=?').bind(String(req.pid)).first(); id = p ? p.plan : ''; }
    if (a === 'refundPay' && !id && req.rid) { const r = await db.prepare('SELECT plan FROM refunds WHERE id=?').bind(String(req.rid)).first(); id = r ? r.plan : ''; }
    if (id && id.startsWith('arc-')) await syncPaperFileBalance(db, id);
  } catch (e) { console.error('arc6After', e && e.message); }
  return out;
}
