/* who may do what in the accounting panel */
const FIN_READ = { finCatalog: 1, finInvList: 1, finSuggest: 1, finJournal: 1, finTrial: 1, finLedger: 1, finParties: 1, finPayee: 1, finStatements: 1, finDash: 1, finProfit: 1, finXl: 1, finXlForm: 1, finXlSheet: 1, finBudget: 1, finTax: 1, finPayroll: 1, finChqoList: 1 };
const FIN_WRITE = { finCatSave: 1, finInvSave: 1, finInvVoid: 1, finMove: 1, finChqo: 1, finDocVoid: 1, finRec: 1, finPayrollSave: 1, finSync: 1 };
async function finHandle(db, req, role) {
  /* m35: the manager edits every tariff — the accounting services and doctor tariffs too (saveFinanceCatalogItem; other accounting writes stay with the accountant) */
  if (role === 'manager' && req && req.action === 'finCatSave' && (req.t === 'svc' || req.t === 'fees')) { await finInit(db); return saveFinanceCatalogItem(db, req); }
  await finInit(db);
  const a = req.action;
  if ((role === 'staff' || role === 'consultant') && !XL3_LITE[a]) return { ok: false, error: 'این کار فقط با ورود حسابدار ممکن است.' };
  if (role === 'surgery' && a !== 'finXlWork' && a !== 'finCatalog') return { ok: false, error: 'این کار فقط با ورود حسابدار ممکن است.' };
  if (!['staff', 'consultant', 'surgery', 'accountant', 'manager'].includes(role)) return { ok: false, error: 'این کار فقط با ورود حسابدار ممکن است.' };
  if (role === 'manager' && FIN_WRITE[a]) return { ok: false, error: 'ورود مدیر فقط برای دیدن گزارش‌هاست.' };
  if (FIN_READ[a] && a !== 'finCatalog' && a !== 'finSuggest') await syncFinanceVouchers(db, false);
  switch (a) {
    case 'finSync': await syncFinanceVouchers(db, true); return { ok: true };
    case 'finCatalog': { const r = await finCatalog(db); if (role !== 'accountant' && role !== 'manager') { r.fees = []; r.emps = []; r.accs = []; r.costs = []; r.users = []; } return r; }
    case 'finCatSave': return saveFinanceCatalogItem(db, req);
    case 'finSuggest': { const r = await finSuggest(db, req); if (role === 'manager' && r && r.ok && r.patient) { r.patient.phone = ''; r.patient.nid = ''; } return r; }
    case 'finInvSave': return finInvSave(db, req, role);
    case 'finInvVoid': return voidInvoiceWithPayments(db, req);
    case 'finInvList': return finInvList(db, req, role);
    case 'finMove': return once(db, req.sendId, () => saveMoneyMovement(db, req), 'finMove');
    case 'finChqo': return handleIssuedCheque(db, req);
    case 'finChqoList': { const r = await db.prepare(`SELECT c.*, b.name bname FROM fin_chqo c LEFT JOIN fin_bank b ON b.id=c.bank ORDER BY c.due DESC LIMIT 3000`).all(); const p = await db.prepare(`SELECT * FROM pays WHERE kind='chq' AND st<>'del' ORDER BY due DESC LIMIT 5000`).all(); return { ok: true, out: r.results, in: p.results }; }
    case 'finDocVoid': return voidFinanceVoucher(db, req);
    case 'finRec': return markLineReconciled(db, req);
    case 'finJournal': return finJournal(db, req);
    case 'finTrial': return finTrial(db, req);
    case 'finLedger': return finLedger(db, req);
    case 'finParties': return finParties(db, req);
    case 'finPayee': return finPayee(db, req);
    case 'finStatements': return finStatements(db, req);
    case 'finDash': return finDash(db, req);
    case 'finProfit': return finProfit(db, req);
    case 'finXl': return buildDoctorServiceExcelReport(db, req);
    case 'finXlForm': return readExcelDayForm(db, req, role);
    case 'finXlWork': return handleExcelDayWork(db, req, role);
    case 'finXlSheet': if (role !== 'accountant' && role !== 'manager') return { ok: false, error: 'این کار فقط با ورود حسابدار ممکن است.' }; return buildExcelSheet(db, req);
    case 'finBudget': if (role === 'manager' && req.op === 'save') return { ok: false, error: 'ورود مدیر فقط برای دیدن گزارش‌هاست.' }; return finBudget(db, req);
    case 'finTax': return finTax(db, req);
    case 'finPayroll': return finPayroll(db, req);
    case 'finPayrollSave': return finPayrollSave(db, req);
  }
  return { ok: false, error: 'عملیات ناشناخته' };
}
const FIN_TB = { fin_acc: ['code', 'name', 'type', 'parent', 'sys', 'active'], fin_doc: ['id', 'no', 'day', 'desc', 'src', 'ref', 'sig', 'by', 'at', 'st', 'vby', 'vat', 'vnote'], fin_line: ['id', 'doc', 'day', 'acc', 'party', 'pname', 'dr', 'cr', 'note', 'live', 'rec'],
  fin_svc: ['id', 'name', 'cat', 'price', 'rule', 'ord', 'active'], fin_payee: ['id', 'name', 'kind', 'ord', 'active'], fin_fee: ['svc', 'payee', 'amount'], fin_inv: ['id', 'no', 'day', 'plan', 'party', 'pname', 'nid', 'phone', 'pfile', 'lines', 'total', 'discC', 'discD', 'parts', 'net', 'fees', 'note', 'by', 'at', 'st', 'doc'],
  fin_bank: ['id', 'name', 'kind', 'accno', 'acc', 'active'], fin_chqo: ['id', 'no', 'bank', 'payee', 'party', 'acc', 'amount', 'day', 'due', 'st', 'note', 'by', 'at', 'doc', 'pdoc'], fin_emp: ['id', 'name', 'uid', 'base', 'hourly', 'allow', 'insured', 'active', 'note'],
  fin_payroll: ['id', 'month', 'emp', 'data', 'gross', 'net', 'st', 'doc', 'at', 'by'], fin_budget: ['month', 'acc', 'amount'], fin_cost: ['k', 'cost'] };
