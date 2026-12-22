/* backup / import / patient-page actions, then login and the role gates, then the action itself; called only by handle, which adds the steps before and after */
async function authorizeAndRouteAction(req, env) {
  const db = env.DB;
  await init(db);
  if (req.action === 'backup') {
    const bip = tcut(req._ip, 60) || 'x'; if (await isBackupKeyBlocked(db, bip)) return { ok: false, error: 'auth' }; if (typeof BACKUP_HASH === 'undefined' || !BACKUP_HASH || (await sha('ipk-bk|' + String(req.key || ''))) !== BACKUP_HASH) { await countBackupKeyFailure(db, bip); await new Promise(r => setTimeout(r, 600)); return { ok: false, error: 'auth' }; }
    return req.part === 'files' ? sendBackupFilesPart(db, req) : backupAll(db);
  }
  if (req.action === 'patient') return patientView(db, req);
  if (req.action === 'intakeGet') return intakeGet(db, req);
  if (req.action === 'intakeSubmit') return intakeSubmit(db, req);
  if (req.action === 'import') { const iip = tcut(req._ip, 60) || 'x'; if (!IMPORT_KEY || await isBackupKeyBlocked(db, iip)) return { ok: false, error: 'auth' };
    if ((await sha('imp|' + String(req.key || ''))) !== (await sha('imp|' + IMPORT_KEY))) { await countBackupKeyFailure(db, iip); await new Promise(r => setTimeout(r, 600)); return { ok: false, error: 'auth' }; }
    await initPaymentMethodColumn(db); return importAll(db, req); }
  const ip = tcut(req._ip, 60) || 'x', ik = ipKey(ip), pw0 = String(req.password || '');
  const pc = pw0 ? PW_CACHE.get(pw0) : null; let role = pc ? pc.role : '', user = pc ? pc.user : null;
  if (!role) {
    if (!pw0) return { ok: false, error: 'auth' };
    if ((AUTH_PEND.get(ik) || 0) >= 20 || await isLoginBlocked(db, ip)) return { ok: false, error: 'تلاش ناموفق زیاد بود؛ ۱۵ دقیقه بعد دوباره امتحان کنید.' };
    AUTH_PEND.set(ik, (AUTH_PEND.get(ik) || 0) + 1);
    try {
      const g8 = PW_GEN; /* sec8 AR3 */
      { const L7 = await loginWithPassword(db, pw0); role = L7.role; user = L7.user; }
      if (!role) { const gl = await shouldSlowFailedLogin(db, ip); await countLoginFailure(db, ip); await new Promise(r => setTimeout(r, gl ? 2000 : 600)); return { ok: false, error: 'auth' }; }
      if (PW_GEN === g8) { if (PW_CACHE.size > 50) PW_CACHE.clear(); PW_CACHE.set(pw0, { role, user }); }
    } finally { const n = (AUTH_PEND.get(ik) || 1) - 1; if (n > 0) AUTH_PEND.set(ik, n); else AUTH_PEND.delete(ik); }
  }
  if (user && Array.isArray(user.roles) && typeof req.as === 'string' && req.as !== role && user.roles.includes(req.as)) role = req.as; /* m42: the cartable this person chose */ req._role = role; req._user = user; if (user) { req.by = user.name; for (const k of ['pay', 'order', 'appt']) if (req[k] && typeof req[k] === 'object') req[k].by = user.name; }
  const has = (m, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(m, k);
  if (req.id !== undefined && req.id !== null && typeof req.id === 'object') return { ok: false, error: 'درخواست نامعتبر' };
  if (['save', 'confirm', 'toConsult', 'undecided'].includes(req.action) && req.record && req.record.id) { try { const p = await getRow(db, String(req.record.id)); if (p) { const pd = parse(p.data, {}) || {}; req._prev = { total: Number(p.total) || 0, status: p.status, brand: pd.brand, pay: pd.pay || {}, s: pd.s || {} }; if (pd.h && pd.h.pOnly && req.record.data && typeof req.record.data === 'object') { req.record.data.h = Object.assign({}, req.record.data.h || {}, { pOnly: 1 }); } } } catch (e) { } }
  if (role === 'doctor' && !has(DOC_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود پزشک طرح درمان ممکن نیست.' };
  if (role === 'doctor' && (req.action === 'save' || req.action === 'toConsult') && req.record && req.record.data && typeof req.record.data === 'object' && req._prev && req._prev.pay && Object.keys(req._prev.pay).length) req.record.data.pay = req._prev.pay;
  if (role === 'doctor' && (req.action === 'save' || req.action === 'toConsult') && req.record && req._prev && (req._prev.status === 'confirmed' || req._prev.status === 'modified')) req.record.total = req._prev.total; /* fx4: the doctor does not see the payment terms (discount) */
  if (role === 'staff' && !has(STAFF_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود منشی ممکن نیست.' };
  if (role === 'surgery' && !has(SURG_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود پزشک ممکن نیست.' };
  if (role === 'inventory' && !has(INV_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود انباردار ممکن نیست.' };
  if (role === 'lab' && !has(LAB_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود لابراتوار ممکن نیست.' };
  if (role === 'accountant' && !has(ACC_ACTIONS, req.action) && !/^fin[A-Z]/.test(String(req.action))) return { ok: false, error: 'این کار با ورود حسابدار ممکن نیست.' };
  if (role === 'manager' && !has(MGR_ACTIONS, req.action) && !/^fin[A-Z]/.test(String(req.action))) return { ok: false, error: 'ورود مدیر فقط برای دیدن گزارش‌هاست.' };
  if (role === 'oclin' && !has(OC_ACTIONS, req.action)) return { ok: false, error: 'این کار با ورود سایر کلینیک‌ها ممکن نیست.' }; /* oc1 */
  if (role === 'lfdoc' || role === 'lflab' || role === 'lfnazer' || role === 'oclin') return { ok: false, error: 'این کارتابل در این نسخه نیست.' }; if (req.action === 'lf' || req.action === 'lfPw' || req.action === 'oc') return { ok: false, error: 'این بخش در این نسخه نیست.' }; /* dm3 */ /* lf1 + m20 */
  if (req.action === 'lfPw') return role === 'manager' ? setLabFeedbackPassword(db, req) : { ok: false, error: 'فقط مدیر رمز را عوض می‌کند.' }; /* lf1 */
  if (req.action === 'lf') return role === 'manager' ? runLabFeedbackOp(db, req, role) : { ok: false, error: 'این بخش فقط برای ورود تعامل لابراتوار و پزشک است.' }; /* lf1 */
  const ONLY = { lab5: ['lab', 'manager'], lab4New: ['lab'], lab4Pats: ['lab'], lab4Find: ['lab'], mgrReport: ['manager'], invReport: ['inventory', 'manager', 'accountant'], inv3: ['inventory', 'manager', 'accountant'], invPo: ['inventory', 'manager', 'accountant'], invBudget: ['inventory', 'manager', 'accountant'], invRecv: ['inventory'], invCount: ['inventory'], invSup: ['inventory'], settings: ['consultant', 'doctor', 'manager'], patLink: ['consultant', 'staff'], intakeNew: ['staff', 'consultant'], intakeDel: ['staff', 'consultant'], posList: ['consultant', 'staff', 'manager', 'accountant'], posSave: ['manager', 'accountant'], surgStop: ['staff'], rxGet: ['doctor', 'consultant', 'surgery', 'staff'], rxSave: ['doctor', 'consultant'], rxGive: ['surgery', 'doctor', 'staff'], discharge: ['staff'], bookLost: ['staff'], bookUndo: ['staff'], winback: ['staff', 'consultant'], wbSnooze: ['staff', 'consultant'], attIps: ['manager'], attReport: ['manager'], perf: ['manager'], expAdd: ['consultant', 'manager', 'accountant'], expDel: ['consultant', 'manager', 'accountant'], cashDay: ['manager', 'accountant'], cashClose: ['accountant'], accReport: ['consultant', 'manager', 'accountant'], attReport: ['manager', 'accountant'], surgSave: ['surgery'], settleDone: ['consultant', 'staff'], refundPay: ['consultant', 'accountant'], refundList: ['consultant', 'accountant', 'manager', 'staff'], fileAdd: ['consultant', 'staff'], fileDel: ['consultant', 'staff'], userList: ['manager'], userSave: ['manager'], auditList: ['manager'], prosMap: ['doctor', 'surgery', 'staff', 'consultant'], prosAct: ['doctor', 'surgery', 'staff', 'consultant'], payAdd: ['consultant', 'accountant', 'staff'], paySet: ['consultant', 'accountant', 'staff'], undecided: ['consultant'], undecidedSet: ['consultant', 'staff'], stats: ['manager'], labNew: ['doctor', 'surgery'], prosRef: ['staff', 'surgery'], prosSess: ['surgery', 'doctor'], labStart: ['lab'], labStep: ['lab'], labRet: ['lab', 'manager'], labOrder: ['lab', 'manager', 'staff', 'surgery', 'doctor', 'consultant'], labFile: ['lab', 'manager', 'staff', 'surgery', 'doctor', 'consultant'], labDefs: ['lab', 'manager', 'staff', 'surgery', 'doctor', 'consultant'] };
  if (req.action === 'apptSave' && role !== 'staff') return { ok: false, error: 'نوبت را منشی ثبت می‌کند.' }; /* bk1 */ if (has(ONLY, req.action) && !ONLY[req.action].includes(role)) return { ok: false, error: 'این کار با این ورود ممکن نیست.' };
  if ((req.action === 'invGet') && !INV_READ[role]) return { ok: false, error: 'دسترسی به انبار ندارید.' };
  if ((req.action === 'invMove' || req.action === 'invItem') && role !== 'inventory') return { ok: false, error: 'ثبت ورود و خروج انبار فقط با ورود انباردار ممکن است.' };
  { const a6 = await routeEarlyActions(db, req, role); if (a6) return a6; } /* arc6 */
  req._r5 = role; if (FX3_G[req.action]) { const g = await checkPaymentGate(db, req, role); if (g) return g; } /* fx4 */
  switch (req.action) {
    case 'ping': { const noQ = role === 'inventory' || role === 'lab' || role === 'accountant' || role === 'oclin';
      const [s, q] = await Promise.all([settings(db), noQ ? { ok: true, ver: '0', items: [] } : queue(db, '', role)]);
      if (role === 'inventory' || role === 'surgery' || role === 'lab' || role === 'oclin') { s.prices = {}; } if (role === 'lab' || role === 'inventory' || role === 'oclin') { s.recep = []; s.consent = ''; s.recipient = ''; s.docs = []; s.assts = []; s.surgeon = ''; if (role === 'lab') s.catalog = []; } return { ok: true, role, user: req._user ? req._user.name : '', settings: s, sender: (role === 'doctor' || role === 'consultant' || role === 'staff') ? SENDER : '', queue: q }; }
    case 'invGet': return invGet(db, req.ver, role);
    case 'invFin': return handleStockPurchaseCosts(db, req, role);
    case 'invCat': return matchStockToCatalog(db, req, role); /* fix6b A7 */
    case 'invReport': return invReport(db, req, role);
    case 'mgrReport': return mgrReport(db, req);
    case 'invRecv': return once(db, req.sendId, () => invRecv(db, req), 'invRecv');
    case 'invCount': return once(db, req.sendId, () => invCount(db, req), 'invCount');
    case 'invSup': return invSup(db, req);
    case 'invBudget': return invBudget(db, req);
    case 'invPo': return req.op === 'new' ? once(db, req.sendId, () => invPo(db, req, role), 'invPo') : invPo(db, req, role);
    case 'invMove': return once(db, req.sendId, () => invMove(db, req), 'invMove');
    case 'inv3': return handleConsignmentAssetsKits(db, req, role);
    case 'invItem': return invItem(db, req);
    case 'list': { if (['staff', 'consultant', 'manager', 'accountant'].includes(role)) { try { await backfillPaperFileStock(db, req.by); } catch (e) { console.error('a17 tick', e && e.message); } } return list(db, role); }
    case 'get': return applyMoneyVisibility(db, await get(db, req.id, role), 'get', role);
    case 'pdfFull': return applyMoneyVisibility(db, await pdfFull(db, req.id, role), 'pdfFull', role);
    case 'queue': return applyMoneyVisibility(db, await queue(db, req.ver, role, typeof req.qh === 'string' ? req.qh.slice(0, 40) : ''), 'queue', role);
    case 'queueAdd': { const r = await queueAdd(db, req.patient, req.id); if (r.ok && req.intake) await intakeUse(db, req.intake, r.id, req.by); if (r.ok) { try { await assignExcelFileNumber(db, await getRow(db, r.id)); } catch (e) { } } return r; }
    case 'queueUpdate': return queueUpdate(db, req.id, req.patient);
    case 'queueReopen': return queueReopen(db, req.id, req.patient);
    case 'queueDelete': return queueDelete(db, req.id);
    case 'queueOpen': return applyMoneyVisibility(db, await queueOpen(db, req.id, role), 'get', role);
    case 'toConsult': return once(db, req.sendId, () => toConsult(db, req.record), 'toConsult');
    case 'save': return save(db, req.record);
    case 'confirm': return once(db, req.sendId, () => confirm(db, req), 'confirm');
    case 'setFile': return setPlanFileStatus(db, req);
    case 'fxFile': return savePatientFileNumber(db, req, role);
    case 'fxNote': return req.op === 'add' ? once(db, req.sendId, () => handlePatientNote(db, req, role), 'fxNote') : handlePatientNote(db, req, role);
    case 'fx5SurgCancel': return once(db, req.sendId, () => cancelSurgeryDay(db, req, role), 'fx5SurgCancel');
    case 'fxArc': { if (req.id) { const c = await checkArchiveMoneyEdit(db, req, role); if (c && c.error) return { ok: false, error: c.error }; req._arcSame = !!(c && !c.changed); const r = await saveFirstFormPaperFile(db, req, role); if (r && r.ok && c && c.changed) r.money = c.txt; return r; } return once(db, req.sendId, () => saveFirstFormPaperFile(db, req, role), 'fxArc'); }
    case 'settings': return req.settings && typeof req.settings === 'object' && role !== 'doctor' ? setSettings(db, req.settings, role) /* fx3: the manager edits the settings too */ : { ok: true, settings: await settings(db) };
    case 'toSurgery': return toSurgery(db, req.id);
    case 'taskDone': if (role === 'surgery' || role === 'doctor') { /* fix6b A5 */ const tk = await db.prepare('SELECT kind FROM tasks WHERE id=?').bind(String(req.id || '')).first(); if (!tk || !['numb', 'week', 'suture', 'uncover'].includes(tk.kind)) return { ok: false, error: role === 'doctor' ? 'این کار با پذیرش یا مشاور است؛ با ورود پزشک طرح درمان بسته نمی‌شود.' : 'این کار با ورود دستیار جراحی ممکن نیست.' }; } return taskDone(db, req);
    case 'setPhoto': if (role !== 'consultant' && role !== 'doctor') return { ok: false, error: 'فقط مشاور عکس بیمار را ثبت می‌کند.' }; return setPhoto(db, req);
    case 'surgSave': { const r = await once(db, req.sendId, () => surgSave(db, req), 'surgSave'); if (r && r.ok) await autoWriteExcelDayForm(db, String(req.id || ''), tehranDay(req.session && req.session.at), req.by); return r; }
    case 'refundList': return refundList(db);
    case 'refundPay': return refundPay(db, req);
    case 'q9Allow': return once(db, req.sendId, () => allowSurgeryWithoutSettlement(db, req, role), 'q9Allow'); case 'm14Cat': return getManagerFinanceCatalog(db, req, role); case 'm14Save': return saveManagerFinanceItem(db, req, role); case 'q7Plan': return choosePatientPlan(db, req, role); case 'pl10Brand': return saveLateBrandChoice(db, req, role); case 'fx4Allow': return once(db, req.sendId, () => allowStepWithShortPayment(db, req, role), 'fx4Allow');
    case 'fx4Refund': return once(db, req.sendId, () => createPatientRefund(db, req, role), 'fx4Refund');
    case 'fx4RefundCancel': return cancelPatientRefund(db, req, role);
    case 'bookUndo': return bookUndo(db, req);
    case 'posList': return posList(db);
    case 'posSave': return posSave(db, req);
    case 'events': return events(db, req, role);
    case 'evUndo': return undoPatientEvent(db, req);
    case 'surgStop': return surgStop(db, req);
    case 'settleDone': req._role = role; return once(db, req.sendId, () => settleDone(db, req), 'settleDone');
    case 'payAdd': return once(db, req.sendId, () => payAdd(db, req), 'payAdd');
    case 'paySet': return setPaymentStatus(db, req, role);
    case 'prosSet': return prosSet(db, req);
    case 'prosMap': return saveProsthesisToothMap(db, req);
    case 'prosAct': return prosAct(db, req);
    case 'fileAdd': return once(db, req.sendId, () => fileAdd(db, req), 'fileAdd');
    case 'fileGet': return fileGet(db, req);
    case 'fileDel': return fileDel(db, req);
    case 'userList': return userList(db);
    case 'userSave': return userSave(db, req);
    case 'auditList': return auditList(db, req);
    case 'prosList': { const r = await prosList(db); if (role === 'manager') r.items.forEach(x => { x.phone = ''; }); return r; }
    case 'labNew': return once(db, req.sendId, () => labNew(db, req), 'labNew');
    case 'labSet': { const r5 = await labSet(db, req, role); if (r5 && r5.ok && req.st === 'ready') { try { await makeAutoLabInvoice(db, req.lid); } catch (e) { } } return r5; }
    case 'lab4New': return once(db, req.sendId || req.lid, () => createLabOwnOrder(db, req), 'lab4New');
    case 'lab4Pats': return searchLabPatients(db, req);
    case 'lab4Find': return searchLabOrders(db, req);
    case 'lab5': return runLabOp(db, req, role);
    case 'labList': { try { await initLabResinProcess(db); } catch (e) { } if (role === 'lab') { try { await initLabInvoiceTables(db); } catch (e) { } } const r = await labList(db, req.ver, role); if (role === 'lab' && r.ok) { r.me = await getLabActor(db, req); r.dv = (await kvGet(db, 'l2ver')) || '0'; } return r; }
    case 'prosRef': return prosRef(db, req, role);
    case 'apptRef': return apptRef(db, req, role);
    case 'sendDoc': return sendDoc(db, req, role);
    case 'prosSess': { const r = await once(db, req.sendId || req.lid, () => prosSess(db, req), 'prosSess'); if (r && r.ok) await autoWriteExcelDayForm(db, String(req.id || ''), tehranDay(), req.by); return r; }
    case 'labStart': return startLabOwnOrder(db, req);
    case 'labStep': return labStep(db, req);
    case 'labOrder': return labOrder(db, req, role);
    case 'labFile': return labFile(db, req, role);
    case 'labDefs': try { await initLabResinProcess(db); } catch (e) { } return labDefs(db, req, role);
    case 'labRet': return listLabReturns(db, req);
    case 'apptSave': return once(db, req.sendId, () => apptSave(db, req), 'apptSave');
    case 'oc': if (role !== 'oclin' && role !== 'accountant') return { ok: false, error: 'این بخش فقط برای ورود سایر کلینیک‌ها و حسابدار است.' }; return handleOtherClinics(db, req); /* oc1 */
    case 'apptSet': if (role === 'surgery') { const ap = await db.prepare('SELECT kind FROM appts WHERE id=?').bind(String(req.aid || '')).first(); if (!ap || (!req.sms && (ap.kind === 'visit' || ap.kind === 'other' || !['done', 'noshow', 'set'].includes(req.st) || (req.doc !== undefined && req.st !== 'done')))) return { ok: false, error: 'این کار با ورود پزشک ممکن نیست.' }; } { const r3 = await apptSet(db, req); if (r3 && r3.ok !== false && ['done', 'noshow', 'cancel'].includes(req.st)) await clearProsthesisReferral(db, req.aid); return r3; }
    case 'discharge': return discharge(db, req);
    case 'bookLost': { const r = await bookLost(db, req); if (r && r.ok !== false) { try { await addLostPatientPaymentTask(db, req.id); } catch (e) { } } return r; }
    case 'apptList': { const r = await apptList(db, req); if (role === 'manager') r.items.forEach(x => { x.phone = ''; }); return r; }
    case 'undecided': { const u = await checkUndecidedAllowed(db, req); if (u) return u; return once(db, req.sendId, () => undecided(db, req), 'undecided'); }
    case 'undecidedSet': { const r = await undecidedSet(db, req); if (r && r.ok !== false) { try { await addLostPatientPaymentTask(db, req.id); } catch (e) { } } return r; }
    case 'patLink': return patLink(db, req);
    case 'stats': { if (S_CACHE.r && Date.now() - S_CACHE.t < 60000) return S_CACHE.r; const r = await stats(db); S_CACHE.t = Date.now(); S_CACHE.r = r; return r; }
    case 'intakeNew': return intakeNew(db, req);
    case 'intakeDel': return intakeDel(db, req);
    case 'rxGet': return getRxTemplates(db);
    case 'rxSave': return saveRxTemplates(db, req, role);
    case 'rxGive': return giveRxToPatient(db, req);
    case 'winback': return listWinbackPatients(db);
    case 'wbSnooze': return snoozeWinbackPatient(db, req);
    case 'attMe': return getMyAttendance(db, req);
    case 'attMark': return markAttendance(db, req);
    case 'attIps': return manageAttendanceIps(db, req);
    case 'attReport': return getAttendanceReport(db, req);
    case 'perf': return getStaffPerformance(db, req);
    case 'expAdd': return once(db, req.sendId, () => addExpense(db, req, role), 'expAdd');
    case 'expDel': return deleteExpense(db, req, role);
    case 'cashDay': return getCashDay(db, req);
    case 'cashClose': return closeCashDay(db, req, role);
    case 'm1Rep': return getFinanceReport(db, req, role);
    case 'accReport': return getSimpleAccountingReport(db, req, role);
    default: if (/^fin[A-Z]/.test(String(req.action))) return finHandle(db, req, role); return { ok: false, error: 'عملیات ناشناخته' };
  }
}
