/* one operation of the lab cartable (accounts, boxes, price lists, invoices, payments, settings, reports, files); order and ledger operations go to runLabBillingOps first */
async function runLabCartableOp(db, req, role) {
  await initLabAccountTables(db);
  const op = String(req.op || ''), me = await getLabActor(db, req), sup = role === 'manager' || (role === 'lab' && me.sup);
  const need = () => sup ? null : { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' };
  if (op === 'boot') {
    const S = await loadLabSettings(db), A = await listLabAccounts(db), P = (await db.prepare('SELECT * FROM lab_plist ORDER BY id').all()).results.map(p => Object.assign(p, { items: parse(p.items, []) }));
    const used = {}; for (const r of (await db.prepare(`SELECT no, json_extract(data,'$.box') AS box FROM labs WHERE st IN ('new','recv','making','redo') AND COALESCE(json_extract(data,'$.box'),'')<>''`).all()).results) used[String(r.box)] = r.no;
    const boxes = (await db.prepare('SELECT * FROM lab_box ORDER BY sort, CAST(no AS INTEGER)').all()).results.map(b => Object.assign(b, { used: used[b.no] || null }));
    return { ok: true, set: S, accts: A, plists: P, boxes, me: { id: me.id, name: me.name, sup: sup ? 1 : 0 } };
  }
  { const r6 = await runLabBillingOps(db, req, role, me, sup); if (r6) return r6; }
  if (op === 'list') return listLabOrders(db, req);
  if (op === 'edit') { { const l0 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (l0 && (parse(l0.data, {}) || {}).del) return { ok: false, error: 'این سفارش حذف شده است؛ اول آن را برگردانید.' }; } if (!(sup || me.recep)) return { ok: false, error: 'ویرایش سفارش با حساب سرپرست یا پذیرش لابراتوار است.' }; return editLabOrder(db, req, me); }
  if (op === 'seen') { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: true }; const d = parse(l.data, {}) || {}; if (d.cntChange && !d.cntChange.seen) { d.cntChange.seen = 1; await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } return { ok: true }; }
  if (op === 'files') return listLabFiles(db, req);
  if (op === 'fileDel') { const e = need(); if (e) return e; const ids = (Array.isArray(req.ids) ? req.ids : []).map(String).slice(0, 200); if (!ids.length) return { ok: false, error: 'فایلی انتخاب نشده.' }; await db.batch(ids.map(id => db.prepare('UPDATE lab_file SET del=1 WHERE id=?').bind(id)).concat([lbump(db)])); return { ok: true, n: ids.length }; }
  if (op === 'report') { const e = need(); if (e) return e; return getLabReport(db, req); }
  if (op === 'ledger') { const e = need(); if (e) return e; return getLabLedger(db, req); }
  if (op === 'balances') { const e = need(); if (e) return e; return { ok: true, items: await listLabBalances(db) }; }
  if (op === 'inv') { const e = need(); if (e) return e; return makeLabInvoice(db, req.lid, me.name, !!req.force); }
  if (op === 'invGet') { const i = await db.prepare(`SELECT i.*, l.no AS lno, l.name AS lname, l.data AS ldata, a.name AS aname, a.clinic AS aclinic FROM lab_inv i LEFT JOIN labs l ON l.id=i.lab LEFT JOIN lab_acct a ON a.id=i.acct WHERE i.id=? OR (i.lab=? AND i.st<>'void')`).bind(String(req.id || ''), String(req.lid || '')).first(); if (!i) return { ok: false, error: 'فاکتور پیدا نشد.' }; return { ok: true, inv: Object.assign(i, { lines: parse(i.lines, []), ldata: parse(i.ldata, {}) }), set: await loadLabSettings(db) }; }
  if (op === 'invSet') { const e = need(); if (e) return e; const i = await db.prepare('SELECT * FROM lab_inv WHERE id=?').bind(String(req.id || '')).first(); if (!i) return { ok: false, error: 'فاکتور پیدا نشد.' };
    if (req.void) { await db.prepare(`UPDATE lab_inv SET st='void', upd=? WHERE id=?`).bind(nowIso(), i.id).run(); return { ok: true }; }
    const lines = (Array.isArray(req.lines) ? req.lines : []).slice(0, 30).map(x => { const q = Math.max(0, Number(parseLabAmount(x.q)) || 0), p = parseLabAmount(x.p); return { t: tcut(x.t, 120), q, u: tcut(x.u, 10) || 'item', p, b: 0, amt: Math.round(q * p) }; }).filter(x => x.t);
    const S = await loadLabSettings(db), sum = lines.reduce((s, x) => s + x.amt, 0), disc = Math.min(sum, parseLabAmount(req.disc)), vat = Math.round((sum - disc) * (Number(S.vat) || 0) / 100);
    await db.prepare('UPDATE lab_inv SET lines=?, sum=?, disc=?, vat=?, total=?, note=?, upd=? WHERE id=?').bind(JSON.stringify(lines), sum, disc, vat, sum - disc + vat, tcut(req.note, 300), nowIso(), i.id).run(); return { ok: true }; }
  if (op === 'pay') { const e = need(); if (e) return e; const a = await db.prepare('SELECT id FROM lab_acct WHERE id=?').bind(String(req.acct || '')).first(); if (!a) return { ok: false, error: 'طرف حساب را انتخاب کنید.' };
    const amt = parseLabAmount(req.amount); if (!amt) return { ok: false, error: 'مبلغ را بنویسید.' };
    await db.prepare('INSERT INTO lab_pay (id,acct,day,amount,method,note,by,created,del) VALUES (?,?,?,?,?,?,?,?,0)').bind(uuid(), a.id, isDay(req.day) ? req.day : tehranDay(), amt, tcut(req.method, 30), tcut(req.note, 200), tcut(me.name, 60), nowIso()).run(); return { ok: true }; }
  if (op === 'payDel') { const e = need(); if (e) return e; await db.prepare('UPDATE lab_pay SET del=1 WHERE id=?').bind(String(req.id || '')).run(); return { ok: true }; }
  if (op === 'acctSave') { const e = need(); if (e) return e; const x = req.x || {}, name = tcut(String(x.name || '').trim(), 80); if (name.length < 2) return { ok: false, error: 'نام طرف حساب را بنویسید.' };
    const pl = x.plist ? Number(x.plist) : null, id = x.id ? String(x.id) : 'a' + uuid().slice(0, 8), ex = x.id ? await db.prepare('SELECT id FROM lab_acct WHERE id=?').bind(id).first() : null;
    if (x.id && !ex) return { ok: false, error: 'طرف حساب پیدا نشد.' };
    const v = [name, x.kind === 'clinic' ? 'clinic' : 'doctor', tcut(x.clinic, 80), tcut(String(x.phone || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)), 20), tcut(x.code, 20), pl || null, tcut(x.note, 300), x.active === false || x.active === 0 || x.active === '0' ? 0 : 1];
    if (ex) await db.prepare('UPDATE lab_acct SET name=?, kind=?, clinic=?, phone=?, code=?, plist=?, note=?, active=? WHERE id=?').bind(...v, id).run();
    else await db.prepare('INSERT INTO lab_acct (name,kind,clinic,phone,code,plist,note,active,id,created) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(...v, id, nowIso()).run();
    return { ok: true, id }; }
  if (op === 'plistSave') { const e = need(); if (e) return e; const x = req.x || {}, name = tcut(x.name, 80); if (name.length < 2) return { ok: false, error: 'نام لیست قیمت را بنویسید.' };
    const items = (Array.isArray(x.items) ? x.items : []).slice(0, 80).map((i, k) => ({ n: tcut(i.n, 120), v: tcut(i.v, 60), u: ['tooth', 'jaw', 'item'].includes(i.u) ? i.u : 'tooth', p: parseLabAmount(i.p), b: parseLabAmount(i.b), w: (Array.isArray(i.w) ? i.w : []).map(Number).filter(Boolean).slice(0, 60), s: k })).filter(i => i.n);
    let id = Number(x.id) || 0; if (id) await db.prepare('UPDATE lab_plist SET name=?, cur=?, items=?, active=?, upd=? WHERE id=?').bind(name, x.cur === 'تومان' ? 'تومان' : 'ریال', JSON.stringify(items), x.active === 0 ? 0 : 1, nowIso(), id).run();
    else { id = ((await db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM lab_plist').first()).n); await db.prepare('INSERT INTO lab_plist (id,name,cur,items,active,upd) VALUES (?,?,?,?,1,?)').bind(id, name, x.cur === 'تومان' ? 'تومان' : 'ریال', JSON.stringify(items), nowIso()).run(); }
    return { ok: true, id }; }
  if (op === 'boxSave') { const e = need(); if (e) return e; const no = String(parseLabAmount(req.no) || ''); if (!no || no === '0') return { ok: false, error: 'شماره جعبه را بنویسید.' }; await db.prepare('INSERT INTO lab_box (no,note,active,sort) VALUES (?,?,?,?) ON CONFLICT(no) DO UPDATE SET note=excluded.note, active=excluded.active').bind(no, tcut(req.note, 100), req.active === 0 ? 0 : 1, Number(no)).run(); return { ok: true }; }
  if (op === 'boxAdd') { const e = need(); if (e) return e; const a = parseLabAmount(req.from), b = parseLabAmount(req.to); if (!a || !b || b < a || b - a > 500) return { ok: false, error: 'بازه‌ی شماره‌ها درست نیست (حداکثر ۵۰۰ جعبه).' }; const ops = []; for (let n = a; n <= b; n++) ops.push(db.prepare('INSERT OR IGNORE INTO lab_box (no,note,active,sort) VALUES (?,?,1,?)').bind(String(n), '', n)); for (let i = 0; i < ops.length; i += 100) await db.batch(ops.slice(i, i + 100)); return { ok: true, n: ops.length }; }
  if (op === 'boxDel') { const e = need(); if (e) return e; await db.prepare('UPDATE lab_box SET active=0 WHERE no=?').bind(String(req.no || '')).run(); return { ok: true }; }
  if (op === 'staffSave') { const e = need(); if (e) return e; const x = req.x || {};
    if (x.pw) { /* at most 10 password changes in 15 minutes from one address */ const k8 = 'pwset:' + ipKey(tcut(req._ip, 60) || 'x') + ':' + Math.floor(Date.now() / 9e5), now8 = Date.now(); if ((Number(await kvGet(db, k8)) || 0) >= 10) return { ok: false, error: 'تعداد تعیین رمز زیاد بود؛ ۱۵ دقیقه بعد دوباره امتحان کنید.' };
      await db.batch([db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(k8, now8), db.prepare(`DELETE FROM kv WHERE k LIKE 'pwset:%' AND t < ?`).bind(now8 - 36e5)]); }
    const old = x.id ? await db.prepare(`SELECT * FROM users WHERE id=? AND role='lab'`).bind(String(x.id)).first() : null; if (x.id && !old) return { ok: false, error: 'کارمند پیدا نشد.' };
    return userSave(db, { u: { id: old ? old.id : '', name: x.name, role: 'lab', pw: x.pw || '', active: x.active === false || x.active === 0 ? 0 : 1, lab: { depts: x.depts || [], sup: x.sup ? 1 : 0, recep: x.recep ? 1 : 0, designer: x.designer ? 1 : 0 } }, by: me.name }); }
  if (op === 'setSave') { const e = need(); if (e) return e; const x = req.x || {}, S = await loadLabSettings(db), out = {};
    for (const k of Object.keys(L5_SET0)) { if (x[k] === undefined) { out[k] = S[k]; continue; } const d0 = L5_SET0[k]; out[k] = typeof d0 === 'number' ? Math.min(k === 'vat' ? 100 : 1e9, Math.max(0, Number(x[k]) || 0)) : tcut(String(x[k]), (k === 'address' || k === 'bank') ? 300 : 80); }
    await kvSet(db, 'l5set', JSON.stringify(out)).run(); return { ok: true }; }
  return { ok: false, error: 'درخواست نامعتبر' };
}
/* the automatic invoice when an order is sent: first the price check, then the time of sending, then the invoice (setting auto_invoice) */
async function makeAutoLabInvoice(db, lid) {
  /* fix7c B3: no automatic invoice of 0 when the price list has no price for the work type; the supervisor issues it by hand */
  try {
    await initLabAccountTables(db); const S = await loadLabSettings(db); if (!Number(S.auto_invoice)) return;
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(lid || '')).first(); if (!l) return;
    const d = parse(l.data, {}) || {}, A = await listLabAccounts(db), acct = await resolveLabAccount(db, l, d, S, A);
    if (acct && !(await db.prepare(`SELECT 1 x FROM lab_inv WHERE lab=? AND st<>'void' LIMIT 1`).bind(l.id).first())) { const pr = await priceLabOrder(db, l, d, acct, A); if (!pr.lines.length) return; }
  } catch (e) { console.error('fix7c inv', e && e.message); }
  /* lab6, owner 2026-11-03: the order keeps the time it was sent, readyAt */
  try { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(String(lid || '')).first(); if (l) { const d = parse(l.data, {}) || {}; d.readyAt = nowIso(); await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } } catch (e) { }
  /* lab5: the invoice itself */
  await initLabAccountTables(db); const S = await loadLabSettings(db); if (Number(S.auto_invoice)) await makeLabInvoice(db, lid, 'خودکار', false);
}
