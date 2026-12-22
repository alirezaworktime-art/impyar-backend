/* ---- the audit table: lab rows carry the person and the step (shared password = «رمز مشترک لاب»); reads are not logged ---- */
const L8_RO = { boot: 1, list: 1, opts: 1, bstats: 1, macs: 1, moein: 1, agg: 1, facs: 1, facGet: 1, invGet: 1, ledger: 1, balances: 1, report: 1, files: 1, boxes: 1, ev: 1, acctUse: 1, procUse: 1, migProp: 1, seen: 1 };
/* auditLog: the lab rows of the audit table folded into core/003-fix5.js */
