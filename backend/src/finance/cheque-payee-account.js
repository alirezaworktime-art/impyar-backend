/* ---- M3: the collected cheque goes into the bank account of its payee ---- */
let FX7_PACC = {}, FX7_LOCK = '';
const getPayeeChequeAccount = (p, sd) => { const a = p && p.payee && FX7_PACC[p.payee]; return a && !(FX7_LOCK && sd <= FX7_LOCK) ? a : ''; };
const getPayeeChequeSignature = (p, sd) => { const a = getPayeeChequeAccount(p, sd); return a ? '|' + a : ''; };
