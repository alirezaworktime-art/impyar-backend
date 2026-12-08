/* ---- M7 for the cash box and expenses; B4: «سایر کلینیک‌ها» cheque status must be one of the three ---- */
{ const _cc = cashClose; cashClose = async (db, req, role) => { const e = fx7AmtErr(req.counted, 'شمارش صندوق'); if (e) return { ok: false, error: e }; return _cc(db, req, role); }; }
{ const _ea = expAdd; expAdd = async (db, req, role) => { const e = fx7AmtErr(req.e && req.e.amount, 'هزینه'); if (e) return { ok: false, error: e }; return _ea(db, req, role); }; }
/* oc: the B4 cheque-status check was folded into other-clinics/032-oc1.js */
