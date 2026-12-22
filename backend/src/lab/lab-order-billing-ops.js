/* order and ledger operations of the lab cartable: extra checks, the operation (runLabOrderBillingOp), then VAT of a manual row and the sums of a new group invoice */
async function runLabBillingOps(db, req, role, me, sup) {
  /* a deleted order is not restored over a newer order or a finished case */
  if (String(req.op || '') === 'undel' && sup) {
    const l = await db.prepare('SELECT id, plan, created FROM labs WHERE id=?').bind(String(req.lid || '')).first();
    if (l && l.plan) {
      const nw = await db.prepare(`SELECT no FROM labs WHERE plan=? AND id<>? AND created>? AND ${F7C_OPEN} LIMIT 1`).bind(l.plan, l.id, l.created || '').first();
      if (nw) return { ok: false, error: 'برای این بیمار سفارش تازه‌تری' + (nw.no ? ' (#' + nw.no + ')' : '') + ' باز است؛ سفارش حذف‌شده برگردانده نمی‌شود.' };
      const o = await getRow(db, l.plan), pr = o ? parse(o.pros, null) : null;
      if (pr && ['done', 'fail'].includes(pr.stage)) return { ok: false, error: pr.stage === 'done' ? 'پروتز این بیمار تحویل شده است؛ سفارش حذف‌شده برگردانده نمی‌شود.' : 'برای این بیمار شکست ایمپلنت ثبت شده است؛ سفارش حذف‌شده برگردانده نمی‌شود.' };
    }
  }
  /* lab7 (owner, 2026-11-03): test needs supervisor / reception; invSet is refused for a row with material or a discount percent; madd needs a live order and an existing account */
  const op = String(req.op || '');
  if (op === 'test' || op === 'testClear') { if (!sup && !me.recep) return { ok: false, error: 'ارسال جهت تست با حساب سرپرست یا پذیرش لابراتوار است.' }; }
  if (op === 'invSet') { const i = await db.prepare('SELECT fac, mat, dpct FROM lab_inv WHERE id=?').bind(String(req.id || '')).first(); if (i && !i.fac && ((Number(i.mat) || 0) || (Number(i.dpct) || 0))) return { ok: false, error: 'این ردیف هزینه‌ی متریال یا درصد تخفیف دارد؛ از «دفتر معین فاکتورها» ویرایش کنید.' }; }
  if (op === 'madd' && sup) { await initLabInvoiceTables(db); const l = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid || '')).first(); const d = l ? parse(l.data, {}) || {} : {};
    if (l && d.del) return { ok: false, error: 'این سفارش حذف شده است.' };
    const acct = String(req.acct || d.acct || ''); if (l && acct && !(await db.prepare('SELECT 1 x FROM lab_acct WHERE id=?').bind(acct).first())) return { ok: false, error: 'طرف حساب پیدا نشد.' }; }
  const r = await runLabOrderBillingOp(db, req, role, me, sup);
  try {
    if (r && r.ok && op === 'madd') { const S = await loadLabSettings(db), v = Number(S.vat) || 0; if (v) await db.prepare(`UPDATE lab_inv SET vat=ROUND(sum*?/100.0), total=sum+ROUND(sum*?/100.0) WHERE id=(SELECT id FROM lab_inv WHERE lab=? AND kind='manual' ORDER BY no DESC LIMIT 1)`).bind(v, v, String(req.lid || '')).run(); }
    if (r && r.ok && op === 'facMake' && r.id) await recalcLabGroupInvoice(db, r.id);
  } catch (e) { }
  return r;
}
/* one order or ledger operation; null = not one of these operations (the caller goes on) */
async function runLabOrderBillingOp(db, req, role, me, sup) {
  const op = String(req.op || '');
  const L6 = { list: 1, opts: 1, del: 1, undel: 1, onote: 1, renew: 1, reproc: 1, acceptFor: 1, perf: 1, test: 1, testClear: 1, finishAll: 1, bstats: 1, macs: 1, moein: 1, mset: 1, madd: 1, mdel: 1, facMake: 1, facs: 1, facGet: 1, facDel: 1, facUnrow: 1, facSt: 1, pay6: 1, agg: 1, invSet: 1 };
  if (!L6[op]) return null;
  await initLabInvoiceTables(db);
  const need = () => sup ? null : { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' }, now = nowIso();
  const getL = async () => { const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); return l ? Object.assign(l, { d: parse(l.data, {}) || {} }) : null; };
  if (op === 'list') return listLabOrdersFiltered(db, req);
  if (op === 'opts') { const docs = (await db.prepare(`SELECT DISTINCT json_extract(data,'$.doc') v FROM labs WHERE COALESCE(json_extract(data,'$.doc'),'')<>'' ORDER BY v LIMIT 400`).all()).results.map(r => r.v);
    const shades = (await db.prepare(`SELECT DISTINCT json_extract(data,'$.shade') v FROM labs WHERE COALESCE(json_extract(data,'$.shade'),'')<>'' ORDER BY v LIMIT 200`).all()).results.map(r => r.v); return { ok: true, docs, shades }; }
  if (op === 'invSet') { const i = await db.prepare('SELECT fac FROM lab_inv WHERE id=?').bind(String(req.id || '')).first(); if (i && i.fac) return { ok: false, error: 'این ردیف در فاکتور صادرشده است؛ اول آن را از فاکتور برگردانید.' }; return null; }
  if (op === 'del') { const e = need(); if (e) return e; const l = await getL(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' }; if (l.d.del) return { ok: true, same: 1 };
    const reason = tcut(req.reason, 300); if (reason.length < 2) return { ok: false, error: 'دلیل حذف را بنویسید.' };
    if (await db.prepare(`SELECT 1 x FROM lab_inv WHERE lab=? AND st<>'void' AND fac IS NOT NULL LIMIT 1`).bind(l.id).first()) return { ok: false, error: 'این سفارش در فاکتور صادرشده است؛ اول ردیف آن را از فاکتور برگردانید.' };
    const inv = (await db.prepare(`SELECT id FROM lab_inv WHERE lab=? AND st<>'void'`).bind(l.id).all()).results.map(r => r.id);
    l.d.del = { at: now, by: tcut(me.name, 60), reason, prev: l.st, inv };
    await db.batch(inv.map(id => db.prepare(`UPDATE lab_inv SET st='void', upd=? WHERE id=?`).bind(now, id)).concat([db.prepare(`UPDATE labs SET st='cancel', data=?, log=?, upd=? WHERE id=?`).bind(JSON.stringify(l.d), appendLabLogEntry(l, { by: me.name, note: 'حذف سفارش: ' + reason }), now, l.id), lbump(db), bump(db)]));
    return { ok: true }; }
  if (op === 'undel') { const e = need(); if (e) return e; const l = await getL(); if (!l || !l.d.del) return { ok: false, error: 'این سفارش در حذف‌شده‌ها نیست.' }; const x = l.d.del; delete l.d.del;
    await db.batch((x.inv || []).map(id => db.prepare(`UPDATE lab_inv SET st='open', upd=? WHERE id=? AND st='void'`).bind(now, id)).concat([db.prepare('UPDATE labs SET st=?, data=?, log=?, upd=? WHERE id=?').bind(LAB_ST.includes(x.prev) ? x.prev : 'new', JSON.stringify(l.d), appendLabLogEntry(l, { by: me.name, note: 'برگرداندن سفارش حذف‌شده' }), now, l.id), lbump(db), bump(db)]));
    return { ok: true }; }
  if (op === 'onote') { const l = await getL(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' }; const t = tcut(req.text, 600); if (!t) return { ok: false, error: 'متن یادداشت را بنویسید.' };
    l.d.notes = (l.d.notes || []).concat([{ at: now, by: tcut(me.name, 60), t }]).slice(-40);
    await db.batch([db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(l.d), appendLabLogEntry(l, { by: me.name, note: 'یادداشت: ' + t }), now, l.id), lbump(db)]); return { ok: true }; }
  if (op === 'test' || op === 'testClear') { const l = await getL(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
    if (op === 'test') { const items = toShortTextList(req.items, 12); if (!items.length) return { ok: false, error: 'دست‌کم یک مورد تست را انتخاب کنید.' }; l.d.test = { items, note: tcut(req.note, 500), at: now, by: tcut(me.name, 60) }; }
    else { if (!l.d.test) return { ok: true }; l.d.testLog = (l.d.testLog || []).concat([Object.assign({}, l.d.test, { end: now })]).slice(-20); delete l.d.test; }
    await db.batch([db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(l.d), appendLabLogEntry(l, { by: me.name, note: op === 'test' ? 'ارسال جهت تست: ' + l.d.test.items.join('، ') + (l.d.test.note ? ' — ' + l.d.test.note : '') : 'پایان تست' }), now, l.id), lbump(db), bump(db)]); return { ok: true }; }
  if (op === 'bstats') { const day = tehranDay(), mf = isDay(req.mfrom) ? req.mfrom : day.slice(0, 8) + '01';
    const c = async (w, b) => (await db.prepare(`SELECT COUNT(*) n FROM labs WHERE json_extract(data,'$.del') IS NULL AND ${w}`).bind(...b).first()).n;
    return { ok: true, today: await c('created>=?', [day + 'T00:00:00']), month: await c('created>=?', [mf + 'T00:00:00']), all: await c('1=1', []), docs: await c("COALESCE(plan,'')<>''", []), accts: (await db.prepare(`SELECT COUNT(DISTINCT json_extract(data,'$.acct')) n FROM labs WHERE COALESCE(json_extract(data,'$.acct'),'')<>''`).first()).n }; }
  if (['acceptFor', 'perf', 'finishAll', 'renew', 'reproc'].includes(op)) {
    const l = await getL(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' }; const steps = await listLabSteps(db, l.id), defs = await loadLabDefinitions(db);
    if (op === 'acceptFor') { const e = need(); if (e) return e; const s = steps.find(x => x.id === String(req.sid || '')); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
      if (!isLabStepAvailable(steps, s, l.st)) return { ok: false, error: 'نوبت این مرحله نرسیده یا قبلاً پذیرش شده است.' };
      const u = req.uid ? defs.staff.find(x => x.id === String(req.uid)) : null; if (req.uid && !u) return { ok: false, error: 'کارمند پیدا نشد.' }; const id = u ? u.id : (me.id || 'shared'), name = u ? u.name : me.name;
      const ra = await db.prepare(`UPDATE lab_step SET st='acc', acc_by=?, acc_name=?, acc_at=?, asg=?, asg_name=? WHERE id=? AND st='pend'`).bind(id, name, now, u ? u.id : null, u ? u.name : null, s.id).run(); if (!ra.meta || !ra.meta.changes) return { ok: false, error: 'این مرحله را همین الان شخص دیگری پذیرش کرد.' };
      const o2 = []; await saveCurrentLabStep(db, l, l.d, o2, { st: '', at: now, by: me.name, note: `پذیرش مرحله‌ی «${s.dname}» برای ${name}`, lab: 1 }); o2.push(bump(db)); await db.batch(o2); return { ok: true }; }
    if (op === 'perf') { const s = steps.find(x => x.id === String(req.sid || '')); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
      if (!canWorkOnLabStep(me, s)) return { ok: false, error: 'این مرحله در دپارتمان‌های شما نیست.' }; if (s.st !== 'acc') return { ok: false, error: 'اول مرحله را پذیرش کنید.' }; if (s.acc_by !== me.id && !me.sup) return { ok: false, error: 'این مرحله را شخص دیگری پذیرش کرده است.' };
      const pt = (l.d.parts || []).find(p => p.p === s.part), tot = Math.max(1, ((pt ? pt.teeth : l.d.teeth) || []).length), n = Math.max(0, Math.round(Number(parseLabAmount(req.n)) || 0)), dc = Math.min(tot, (Number(s.dc) || 0) + n);
      if (!n) return { ok: false, error: 'تعداد کارشده را بنویسید.' };
      if (dc < tot) { await db.prepare('UPDATE lab_step SET dc=?, note=COALESCE(NULLIF(?,\'\'),note) WHERE id=?').bind(dc, tcut(req.note, 500), s.id).run(); const o2 = []; await saveCurrentLabStep(db, l, l.d, o2, { st: '', at: now, by: me.name, note: `ثبت عملکرد «${s.dname}»: ${dc} از ${tot}`, lab: 1 }); await db.batch(o2); return { ok: true, dc, tot }; }
      await db.prepare('UPDATE lab_step SET dc=? WHERE id=?').bind(dc, s.id).run();
      const r = await labStep(db, Object.assign({}, req, { op: 'done', text: req.note || '' })); if (!r.ok) return r;
      if (isDay(req.day) && req.day < tehranDay() && req.day >= getTehranDayOfTime(s.acc_at || now)) await db.prepare('UPDATE lab_step SET done_at=? WHERE id=?').bind(req.day + 'T' + now.slice(11), s.id).run();
      return Object.assign(r, { dc, tot }); }
    if (op === 'finishAll') { const e = need(); if (e) return e; if (l.st !== 'making') return { ok: false, error: 'فقط سفارش در حال ساخت.' };
      const open = steps.filter(s => !isLabStepFinished(s)); if (!open.length) return { ok: true, all: 1 };
      await db.batch(open.map(s => db.prepare(`UPDATE lab_step SET st='done', acc_by=COALESCE(acc_by,?), acc_name=COALESCE(acc_name,?), acc_at=COALESCE(acc_at,?), done_by=?, done_name=?, done_at=? WHERE id=?`).bind(me.id || 'shared', me.name, now, me.id || 'shared', me.name, now, s.id)));
      const o2 = []; await saveCurrentLabStep(db, l, l.d, o2, { st: '', at: now, by: me.name, note: 'تکمیل همه‌ی مراحل (' + open.length + ' مرحله)؛ آماده‌ی ارسال', lab: 1 }); o2.push(bump(db)); await db.batch(o2); return { ok: true, all: 1 }; }
    if (op === 'renew') { if (!sup && !me.recep) return { ok: false, error: 'تجدید کار با حساب سرپرست یا پذیرش لابراتوار است.' };
      if (!['making', 'ready', 'done'].includes(l.st) || !steps.length) return { ok: false, error: 'این سفارش هنوز شروع نشده؛ از «دریافت و شروع» استفاده کنید.' };
      const reason = tcut(req.reason, 500); if (reason.length < 2) return { ok: false, error: 'دلیل تجدید را بنویسید.' };
      const all = !(Number(req.from) >= 0 && req.from !== '' && req.from !== null && req.from !== undefined), s0 = all ? steps[0] : steps.find(s => s.idx === Number(req.from)); if (!s0) return { ok: false, error: 'مرحله پیدا نشد.' };
      const ops = [await recordLabReturn(db, l, 'refresh', steps, s0, reason, me.name)];
      steps.filter(s => all || (s.idx >= s0.idx && (s.part || '') === (s0.part || ''))).forEach(s => ops.push(db.prepare(`UPDATE lab_step SET st='pend', acc_by=NULL, acc_name=NULL, acc_at=NULL, done_by=NULL, done_name=NULL, done_at=NULL, dc=NULL WHERE id=?`).bind(s.id)));
      l.d.renew = (Number(l.d.renew) || 0) + 1; l.d.rets = (Number(l.d.rets) || 0) + 1;
      ops.push(db.prepare(`UPDATE labs SET st='making' WHERE id=?`).bind(l.id)); await db.batch(ops);
      const o2 = []; await saveCurrentLabStep(db, Object.assign({}, l, { st: 'making' }), l.d, o2, { st: 'making', at: now, by: me.name, note: (all ? 'تجدید کار کلی' : `تجدید کار از مرحله‌ی «${s0.dname}»`) + ': ' + reason, lab: 1 }); o2.push(bump(db)); await db.batch(o2); return { ok: true }; }
    if (op === 'reproc') { if (!sup && !me.recep) return { ok: false, error: 'تغییر پروسه با حساب سرپرست یا پذیرش لابراتوار است.' }; if (l.st !== 'making' || !steps.length) return { ok: false, error: 'فقط برای سفارش در حال ساخت.' };
      const part = tcut(req.part, 8), proc = defs.procs.find(p => p.id === Number(req.proc)); if (!proc || !proc.steps.length) return { ok: false, error: 'پروسه‌ی تازه را انتخاب کنید.' };
      const mine = steps.filter(s => (s.part || '') === part); if (!mine.length) return { ok: false, error: 'این بخش پیدا نشد.' };
      const start = Math.max(0, Math.min(proc.steps.length - 1, Number(req.start) || 0)), drop = mine.filter(s => !isLabStepFinished(s));
      let idx = Math.max(...steps.map(s => s.idx)) + 1; const gb = (Math.max(0, ...steps.map(s => Number(s.grp) || 0)) + 100);
      const ops = drop.map(s => db.prepare('DELETE FROM lab_step WHERE id=?').bind(s.id));
      proc.steps.slice(start).forEach(s => { const dp = defs.depts.find(z => z.id === Number(s.d)); ops.push(db.prepare('INSERT INTO lab_step (id,lab,idx,dept,dname,grp,st,part) VALUES (?,?,?,?,?,?,?,?)').bind(uuid(), l.id, idx++, Number(s.d), dp ? dp.name : '؟', Number(s.g) ? gb + Number(s.g) : 0, 'pend', part || null)); });
      const pt = (l.d.parts || []).find(p => p.p === part); if (pt) { pt.proc = proc.id; pt.procName = proc.name; l.d.procName = l.d.parts.map(p => p.procName).join(' + '); } else { l.d.proc = proc.id; l.d.procName = proc.name; }
      await db.batch(ops); const o2 = []; await saveCurrentLabStep(db, l, l.d, o2, { st: '', at: now, by: me.name, note: `تغییر پروسه${pt ? ' («' + pt.label + '»)' : ''} به «${proc.name}» از مرحله‌ی «${(defs.depts.find(z => z.id === Number(proc.steps[start].d)) || {}).name || ''}»؛ ${drop.length} مرحله‌ی انجام‌نشده برداشته شد` + (req.note ? ' — ' + tcut(req.note, 300) : ''), lab: 1 });
      o2.push(bump(db)); await db.batch(o2); return { ok: true }; }
  }
  /* دفتر معین */
  { const e = need(); if (e) return e; }
  if (op === 'macs') return listLabAccountTotals(db, req);
  if (op === 'moein') return getLabStatement(db, req);
  if (op === 'agg') return sumLabRowsByGroup(db, req);
  if (op === 'facs') return listLabGroupInvoices(db, String(req.acct || ''));
  if (op === 'facGet') return getLabGroupInvoice(db, req.id);
  if (op === 'mset') { const i = await db.prepare('SELECT * FROM lab_inv WHERE id=?').bind(String(req.id || '')).first(); if (!i || i.st === 'void') return { ok: false, error: 'ردیف پیدا نشد.' }; if (i.fac) return { ok: false, error: 'این ردیف در فاکتور صادرشده است.' };
    const ln = parse(i.lines, []) || [], l0 = Object.assign({ t: 'ردیف', u: 'item', b: 0 }, ln[0] || {}); if (req.p !== undefined) l0.p = parseLabAmount(req.p); if (req.q !== undefined) l0.q = Math.max(0, Number(parseLabAmount(req.q)) || 0); l0.amt = Math.round((Number(l0.p) || 0) * (Number(l0.q) || 0)); ln[0] = l0;
    const mat = req.mat !== undefined ? parseLabAmount(req.mat) : (Number(i.mat) || 0), sum = req.sum !== undefined && req.sum !== '' && req.sum !== null ? parseLabAmount(req.sum) : ln.reduce((s, x) => s + (Number(x.amt) || 0), 0) + mat;
    const dpct = req.dpct !== undefined ? Math.min(100, Math.max(0, Number(String(req.dpct).replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))) || 0)) : (Number(i.dpct) || 0), disc = Math.round(sum * dpct / 100), S = await loadLabSettings(db), vat = Math.round((sum - disc) * (Number(S.vat) || 0) / 100);
    await db.prepare('UPDATE lab_inv SET lines=?, mat=?, matinfo=?, sum=?, dpct=?, disc=?, vat=?, total=?, note=?, upd=? WHERE id=?').bind(JSON.stringify(ln), mat, req.matinfo !== undefined ? tcut(req.matinfo, 200) : (i.matinfo || ''), sum, dpct, disc, vat, sum - disc + vat, req.note !== undefined ? tcut(req.note, 300) : (i.note || ''), now, i.id).run();
    return { ok: true, total: sum - disc + vat }; }
  if (op === 'madd') { const l = await getL(); if (!l) return { ok: false, error: 'سفارش را انتخاب کنید.' }; const acct = String(req.acct || l.d.acct || ''); if (!acct) return { ok: false, error: 'طرف حساب سفارش مشخص نیست.' };
    const p = parseLabAmount(req.p), q = Math.max(1, Number(parseLabAmount(req.q)) || 1), t = tcut(req.note, 120) || 'ردیف دستی'; if (!p) return { ok: false, error: 'قیمت را بنویسید.' };
    await db.prepare(`INSERT INTO lab_inv (id,no,lab,acct,at,day,lines,sum,disc,vat,total,st,note,by,upd,kind,mat,dpct) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM lab_inv),?,?,?,?,?,?,0,0,?,'open',?,?,?,'manual',0,0)`).bind(uuid(), l.id, acct, now, tehranDay(), JSON.stringify([{ t, q, u: 'item', p, b: 0, amt: p * q }]), p * q, p * q, t, tcut(me.name, 60), now).run(); return { ok: true }; }
  if (op === 'mdel') { const i = await db.prepare('SELECT * FROM lab_inv WHERE id=?').bind(String(req.id || '')).first(); if (!i || i.kind !== 'manual' || i.fac) return { ok: false, error: 'فقط ردیف دستیِ صادرنشده حذف می‌شود.' }; await db.prepare(`UPDATE lab_inv SET st='void', upd=? WHERE id=?`).bind(now, i.id).run(); return { ok: true }; }
  if (op === 'facMake') { const acct = String(req.acct || ''), ids = toShortTextList(req.ids, 300); if (!ids.length) return { ok: false, error: 'دست‌کم یک ردیف را تیک بزنید.' };
    const R = (await db.prepare(`SELECT id, total FROM lab_inv WHERE acct=? AND st<>'void' AND fac IS NULL AND COALESCE(kind,'')<>'fdisc' AND id IN (${ids.map(() => '?').join(',')})`).bind(acct, ...ids).all()).results; if (R.length !== ids.length) return { ok: false, error: 'برخی ردیف‌ها دیگر صادرنشده نیستند؛ صفحه را تازه کنید.' };
    const sum = R.reduce((s, r) => s + (r.total || 0), 0), disc = Math.min(sum, parseLabAmount(req.disc)), id = uuid(), title = tcut(req.title, 120);
    const ops = [db.prepare(`INSERT INTO lab_fac (id,no,acct,title,day,at,sum,disc,total,st,note,by,del) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM lab_fac),?,?,?,?,?,?,?,'open',?,?,0)`).bind(id, acct, title, tehranDay(), now, sum, disc, sum - disc, tcut(req.note, 300), tcut(me.name, 60))].concat(R.map(r => db.prepare('UPDATE lab_inv SET fac=?, upd=? WHERE id=?').bind(id, now, r.id)));
    ops.push(db.prepare(`INSERT INTO lab_inv (id,no,lab,acct,at,day,lines,sum,disc,vat,total,st,note,by,upd,kind,fac) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM lab_inv),NULL,?,?,?,'[]',?,0,0,?,'open','تخفیف کلی فاکتور',?,?,'fdisc',?)`).bind(uuid(), acct, now, tehranDay(), -disc, -disc, tcut(me.name, 60), now, id));
    await db.batch(ops); return { ok: true, id }; }
  if (op === 'facDel') { const f = await db.prepare('SELECT * FROM lab_fac WHERE id=? AND del=0').bind(String(req.id || '')).first(); if (!f) return { ok: false, error: 'فاکتور پیدا نشد.' };
    await db.batch([db.prepare(`UPDATE lab_inv SET fac=NULL, upd=? WHERE fac=? AND COALESCE(kind,'')<>'fdisc'`).bind(now, f.id), db.prepare(`UPDATE lab_inv SET st='void', upd=? WHERE fac=? AND kind='fdisc'`).bind(now, f.id), db.prepare('UPDATE lab_fac SET del=1 WHERE id=?').bind(f.id)]); return { ok: true }; }
  if (op === 'facUnrow') { const f = await db.prepare('SELECT * FROM lab_fac WHERE id=? AND del=0').bind(String(req.id || '')).first(); if (!f) return { ok: false, error: 'فاکتور پیدا نشد.' };
    await db.prepare(`UPDATE lab_inv SET fac=NULL, upd=? WHERE id=? AND fac=? AND COALESCE(kind,'')<>'fdisc'`).bind(now, String(req.row || ''), f.id).run(); await recalcLabGroupInvoice(db, f.id); return { ok: true }; }
  if (op === 'facSt') { await db.prepare('UPDATE lab_fac SET st=?, title=COALESCE(NULLIF(?,\'\'),title), disc=COALESCE(?,disc) WHERE id=?').bind(req.st === 'paid' ? 'paid' : 'open', tcut(req.title, 120), req.disc !== undefined ? parseLabAmount(req.disc) : null, String(req.id || '')).run(); if (req.disc !== undefined) await recalcLabGroupInvoice(db, String(req.id || '')); return { ok: true }; }
  if (op === 'pay6') { const a = await db.prepare('SELECT id FROM lab_acct WHERE id=?').bind(String(req.acct || '')).first(); if (!a) return { ok: false, error: 'طرف حساب را انتخاب کنید.' };
    const amt = parseLabAmount(req.amount); if (!amt) return { ok: false, error: 'مبلغ را بنویسید.' }; const T = { cash: 'نقد', card: 'کارت به کارت', pos: 'پوز', cheque: 'چک', other: 'سایر' }, type = T[req.type] ? req.type : 'cash';
    if (type === 'cheque' && !normalizeLabQuery(req.chq)) return { ok: false, error: 'شماره‌ی چک را بنویسید.' };
    await db.prepare('INSERT INTO lab_pay (id,acct,day,amount,method,note,by,created,del,type,chq,chqday,fac) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?)').bind(uuid(), a.id, isDay(req.day) ? req.day : tehranDay(), amt, T[type], tcut(req.note, 200), tcut(me.name, 60), now, type, normalizeLabQuery(req.chq) || null, isDay(req.chqday) ? req.chqday : null, req.fac ? String(req.fac) : null).run(); return { ok: true }; }
  return { ok: false, error: 'درخواست نامعتبر' };
}
