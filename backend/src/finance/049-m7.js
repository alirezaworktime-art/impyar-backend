/* ---- M7 for the cash box and expenses; B4: «سایر کلینیک‌ها» cheque status must be one of the three ---- */
{ const _cc = cashClose; cashClose = async (db, req, role) => { const e = fx7AmtErr(req.counted, 'شمارش صندوق'); if (e) return { ok: false, error: e }; return _cc(db, req, role); }; }
{ const _ea = expAdd; expAdd = async (db, req, role) => { const e = fx7AmtErr(req.e && req.e.amount, 'هزینه'); if (e) return { ok: false, error: e }; return _ea(db, req, role); }; }
{ const _oc = oc; oc = async (db, req) => { if (String(req.op || '') === 'chq' && !['wait', 'ok', 'back'].includes(req.cst)) return { ok: false, error: 'وضعیت چک نامعتبر است.' }; return _oc(db, req); }; }
