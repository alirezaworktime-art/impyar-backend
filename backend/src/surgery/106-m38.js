/* ---------- m38 (owner, 2026-11-17): a surgery appointment marked «نیامد» / «لغو» while its patient still waits in the surgery cartable (referred, no
   session recorded) takes the patient back to booking, exactly like «امروز جراحی نشد». Only for the appointment(s) that this referral itself closed. ---------- */
{ const _as38 = apptSet0; apptSet0 = async function (db, req) {
  const out = await _as38.apply(this, arguments);
  try { if (out && out.ok !== false && req && !req.sms && (req.st === 'noshow' || req.st === 'cancel')) {
    const aid = String(req.aid || ''), a = aid ? await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(aid).first() : null;
    if (a && a.plan && ['surg', 'tooth', 'soft'].includes(a.kind)) { const o = await getRow(db, a.plan);
      if (o && o.queue === 'surgery') { const back = (parse(o.surg, null) || {}).fx7back;
        if (back && Array.isArray(back.ap) && back.ap.map(String).includes(aid)) {
          const r = await fx5SurgCancel(db, { id: o.id, reason: req.st === 'noshow' ? 'بیمار نیامد (نوبت جراحی «نیامد» ثبت شد)' : 'نوبت جراحی لغو شد', by: req.by, _user: req._user }, 'staff');
          if (r && r.ok) out.m38back = r.back; else console.error('m38 apptSet back', r && r.error); } } } } }
  catch (e) { console.error('m38 apptSet', e && e.message); }
  return out; }; }
