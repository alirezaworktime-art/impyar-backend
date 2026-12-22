const LAB_ST_FA = { new: 'سفارش تازه', recv: 'دریافت‌شده', making: 'در حال ساخت', ready: 'ارسال‌شده به کلینیک', redo: 'برگشت برای اصلاح', done: 'تحویل‌شده', cancel: 'لغو' };
/* runLabOp: the lab operations, in run order: access of a plain lab employee (here), runLabReferralOps (referral checks), runLabExtendedOps (outsourcing, returns, account fields),
   runLabAuditedOps (boxes, events, account delete, audit), runLabCartableOp (the cartable operations) */
/* m40, owner 2026-11-17: a plain lab employee reaches only the orders referred to him */
async function runLabOp(db, req, role) { const op = String((req && req.op) || '');
  if (role === 'lab' && op === 'm40mine') { const me = await getLabActor(db, req); if (!me.id) return { ok: true, items: [], days: 0 };
    const days = Math.max(0, Math.min(3650, Number(req.days) || 0)), since = days ? new Date(Date.now() - days * 864e5).toISOString() : '';
    const { results } = await db.prepare(`SELECT s.id AS sid, s.lab, s.dname, s.done_at, s.part, l.no, l.name, l.st, l.due, l.data FROM lab_step s JOIN labs l ON l.id=s.lab WHERE s.done_by=? AND s.st='done' AND COALESCE(s.done_at,'')>=? ORDER BY s.done_at DESC LIMIT 400`).bind(me.id, since).all();
    return { ok: true, days, items: results.map(x => { const d = parse(x.data, {}) || {}, p = x.part && (d.parts || []).find(v => v.p === x.part); return { sid: x.sid, lid: x.lab, no: x.no || null, name: x.name, st: x.st, due: x.due, dname: x.dname, at: x.done_at, part: p ? p.label : '', teeth: Array.isArray(d.teeth) ? d.teeth : [], wt: d.wtName || d.type || '', del: d.del ? 1 : 0 }; }) }; }
  const me = role === 'lab' ? await getPlainLabEmployee(db, req) : null;
  if (me) {
    if (op === 'boot') { const r = await runLabReferralOps(db, req, role); if (!r || !r.ok) return r; return { ok: true, set: { lab_name: (r.set || {}).lab_name || '' }, accts: [], plists: [], boxes: [], me: r.me, m40: 1 }; }
    if (op === 'bstats') return { ok: true, today: 0, month: 0, all: 0, docs: 0, accts: 0, m40: 1 };
    if (!M40_OPS[op]) return M40_NO; if (!req.lid || !(await isLabOrderReferredTo(db, me, req.lid))) return M40_NOT; req._m40in = 1; }
  return runLabReferralOps(db, req, role); }
/* m36, owner 2026-11-16: lab flow by referral — checks before acceptFor / finishAll, the referral moves on after; used only by runLabOp */
async function runLabReferralOps(db, req, role) {
  const op = String((req && req.op) || '');
  if (role === 'lab' && req && req.lid && !L8_RO[op]) {
    await removeLabQcSteps(db);
    if (op === 'acceptFor') {
      if (!req.uid) return { ok: false, error: 'انجام‌دهنده را انتخاب کنید.' };
      const s = await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid || '')).first(); if (s && isFinalDeliveryStep(s)) return { ok: false, error: 'مرحله‌ی «' + s.dname + '» پذیرش ندارد؛ سفارش خودکار به «آماده‌ی خروج» می‌رود.' };
    }
    if (op === 'finishAll') {
      const F = (await loadLabDefinitions(db)).staff.filter(x => x.active), l9 = await db.prepare('SELECT data FROM labs WHERE id=?').bind(String(req.lid)).first(), na = (parse(l9 && l9.data, {}) || {}).noauto || [], one = s => !na.includes(s.id) && F.filter(x => (x.depts || []).map(Number).includes(Number(s.dept))).length === 1;
      const bad = (await listLabSteps(db, String(req.lid))).filter(s => !isLabStepFinished(s) && !isFinalDeliveryStep(s) && !s.asg && !isPersonalUserId(s.acc_by) && !one(s));
      if (bad.length) return { ok: false, error: 'این مرحله‌ها هنوز به کسی ارجاع نشده‌اند: ' + bad.map(s => '«' + s.dname + '»').join('، '), needAsg: 1 };
    }
  }
  const r = await runLabExtendedOps(db, req, role);
  if (role === 'lab' && r && r.ok && req && req.lid && !L8_RO[op]) {
    try { const cur = await advanceLabReferral(db, req.lid, { next: op === 'perf' ? req.next : '' }); if (cur && (op === 'perf' || op === 'finishAll') && r.all !== undefined || (cur && op === 'perf')) r.all = cur.all; } catch (e) { console.error('m36 after lab5', e && e.message); }
  }
  return r; }
/* outsourcing (m27), extra account fields and deleting several boxes (m26), returns by the doctor and renewals (m25); used only by runLabReferralOps */
async function runLabExtendedOps(db, req, role) {
  const op = String((req && req.op) || '');
  /* m27, owner 2026-11-13: a step handed to an outside company — out / outBack / outs */
  if (op === 'out' || op === 'outBack' || op === 'outs') {
    if (role !== 'lab' && role !== 'manager') return { ok: false, error: 'این بخش برای لابراتوار است.' };
    await initLabAccountTables(db); const me = await getLabActor(db, req), sup = role === 'manager' || (role === 'lab' && me.sup);
    if (!sup && !me.recep) return { ok: false, error: 'برون‌سپاری با حساب سرپرست یا پذیرش لابراتوار است.' };
    if (op === 'outs') { const st = req.st === 'out' || req.st === 'back' ? req.st : '', items = [];
      const R = (await db.prepare("SELECT id, no, name, st, data FROM labs WHERE json_valid(data) AND json_type(data,'$.outs')='object' AND json_extract(data,'$.del') IS NULL ORDER BY upd DESC LIMIT 3000").all()).results;
      for (const l of R) { const d = parse(l.data, {}) || {}; for (const [sid, o] of Object.entries(d.outs || {})) { if (!o || (st && o.st !== st)) continue; const day = String(o.at || '').slice(0, 10); if (isDay(req.from) && day < req.from) continue; if (isDay(req.to) && day > req.to) continue;
        items.push({ lid: l.id, sid, no: l.no, name: l.name || '', lst: l.st, doc: d.doc || '', acct: d.acctName || '', co: o.co, note: o.note || '', at: o.at, by: o.by || '', dname: o.dname || '', st: o.st, back_at: o.back_at || '', back_by: o.back_by || '' }); } }
      items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
      return { ok: true, items: items.slice(0, 1000), cos: [...new Set(items.map(x => x.co))].sort() }; }
    const lid = String(req.lid || ''), sid = String(req.sid || '');
    if (op === 'outBack') { const ok = await recordOutsourcedStepReturn(db, lid, sid, me.name || 'لابراتوار', 0); return ok ? { ok: true } : { ok: false, error: 'این مرحله در برون‌سپاری نیست.' }; }
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(lid).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
    const d = parse(l.data, {}) || {}, log = parse(l.log, []) || []; if (d.del) return { ok: false, error: 'این سفارش حذف شده است.' };
    if (l.st !== 'making') return { ok: false, error: 'فقط مرحله‌ی سفارشِ در حال ساخت برون‌سپاری می‌شود.' };
    const s = (await listLabSteps(db, l.id)).find(x => x.id === sid); if (!s) return { ok: false, error: 'این مرحله پیدا نشد.' };
    if (s.st !== 'pend' && s.st !== 'acc') return { ok: false, error: 'این مرحله تمام شده است.' };
    const co = tcut(String(req.co || '').trim(), 80), note = tcut(String(req.note || '').trim(), 300); if (co.length < 2) return { ok: false, error: 'نام شرکت یا لابراتوار بیرونی را بنویسید.' };
    d.outs = d.outs && typeof d.outs === 'object' ? d.outs : {}; if (d.outs[sid] && d.outs[sid].st === 'out') return { ok: false, error: 'این مرحله همین حالا در برون‌سپاری است (' + d.outs[sid].co + ').' };
    const now = nowIso(); d.outs[sid] = { co, note, at: now, by: tcut(me.name, 60), dept: s.dept, dname: s.dname || '', st: 'out' };
    log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'برون‌سپاری دپارتمان: ' + (s.dname || '') + ' → ' + co + (note ? ' — ' + note : ''), lab: 1 });
    await db.batch([db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db)]);
    return { ok: true, out: d.outs[sid] };
  }
  /* m26, owner 2026-11-13: account extra fields on acctSave; boxDelMany deletes several empty boxes */
  if (op === 'acctSave') { const x = (req && req.x) || {}, has = M26_EXT.some(([k]) => x['e_' + k] !== undefined); let ext = null;
    if (has) { ext = {}; for (const [k, n, num] of M26_EXT) { let v = tcut(String(x['e_' + k] ?? '').trim(), n); if (num) { v = convertToLatinDigits(v).replace(/[^\d+\-\s]/g, '').trim(); } if (v) ext[k] = v; }
      if (ext.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ext.email)) return { ok: false, error: 'نشانی ایمیل درست نیست.' }; }
    const r = await runLabAuditedOps(db, req, role);
    if (r && r.ok && r.id && ext) { try { await db.prepare('ALTER TABLE lab_acct ADD COLUMN ext TEXT').run(); } catch (e) { } await db.prepare('UPDATE lab_acct SET ext=? WHERE id=?').bind(Object.keys(ext).length ? JSON.stringify(ext) : null, String(r.id)).run(); }
    return r; }
  if (op === 'boxDelMany') { await initLabAccountTables(db); const me = await getLabActor(db, req), sup = role === 'manager' || (role === 'lab' && me.sup); if (!sup) return { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' };
    const nos = [...new Set((Array.isArray(req.nos) ? req.nos : []).map(v => tcut(convertToLatinDigits(v), 12)).filter(Boolean))].slice(0, 600); if (!nos.length) return { ok: false, error: 'جعبه‌ای انتخاب نشده است.' };
    const B = (await listLabBoxes(db)).boxes, del = [], busy = [];
    for (const n of nos) { const b = B.find(x => String(x.no) === n && x.active); if (!b) continue; if (b.works.length) busy.push(n); else del.push(n); }
    for (let i = 0; i < del.length; i += 80) await db.batch(del.slice(i, i + 80).map(n => db.prepare('UPDATE lab_box SET active=0 WHERE no=?').bind(n)));
    return { ok: true, n: del.length, busy }; }
  /* m25, owner 2026-11-13: an order returned by the doctor: ret / retUndo; the renewals table: renewals */
  if (op === 'ret' || op === 'retUndo' || op === 'renewals') {
    if (role !== 'lab' && role !== 'manager') return { ok: false, error: 'این بخش برای لابراتوار است.' };
    await initLabAccountTables(db); try { await initLabInvoiceTables(db); } catch (e) { }
    const me = await getLabActor(db, req), sup = role === 'manager' || (role === 'lab' && me.sup), now = nowIso();
    if (op === 'renewals') {
      const W = ["r.kind='refresh'"], B = [];
      if (isDay(req.from)) { W.push('r.day>=?'); B.push(req.from); } if (isDay(req.to)) { W.push('r.day<=?'); B.push(req.to); }
      const by = tcut(req.by, 60); if (by) { W.push('r.by=?'); B.push(by); }
      const items = (await db.prepare(`SELECT r.id, r.lab, r.at, r.day, r.by, r.reason, r.dname, r.no, r.name, json_extract(l.data,'$.acctName') AS acct, json_extract(l.data,'$.doc') AS doc FROM lab_ret r LEFT JOIN labs l ON l.id=r.lab WHERE ${W.join(' AND ')} ORDER BY r.at DESC LIMIT 1000`).bind(...B).all()).results;
      const staff = (await db.prepare("SELECT DISTINCT by FROM lab_ret WHERE kind='refresh' AND COALESCE(by,'')<>'' ORDER BY by").all()).results.map(x => x.by);
      return { ok: true, items, staff };
    }
    if (!sup && !me.recep) return { ok: false, error: 'مرجوع سفارش با حساب سرپرست یا پذیرش لابراتوار است.' };
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
    const d = parse(l.data, {}) || {}, log = parse(l.log, []) || []; if (d.del) return { ok: false, error: 'این سفارش حذف شده است؛ اول آن را برگردانید.' };
    if (op === 'ret') {
      if (!['ready', 'done'].includes(l.st)) return { ok: false, error: 'فقط سفارشی که به کلینیک ارسال یا تحویل شده مرجوع می‌شود.' };
      if (d.mrj) return { ok: false, error: 'این سفارش قبلاً مرجوع ثبت شده است.' };
      const free = req.free === true || req.free === 1 || req.free === '1', cost = free ? 0 : parseLabAmount(req.cost), payer = req.payer === 'lab' ? 'lab' : 'acct', note = tcut(req.note, 300);
      if (!free && !(cost > 0)) return { ok: false, error: 'هزینه‌ی بازگشت را بنویسید یا «بازگشت رایگان» را انتخاب کنید.' };
      if (!free && payer === 'acct' && !d.acct) return { ok: false, error: 'طرف حساب این سفارش مشخص نیست؛ پرداخت‌کننده را «لابراتوار» بگذارید یا اول طرف حساب سفارش را تعیین کنید.' };
      const ops = []; let inv = '';
      if (!free && payer === 'acct') { inv = uuid(); const t = 'هزینه‌ی مرجوعی سفارش ' + (l.no || '');
        ops.push(db.prepare(`INSERT INTO lab_inv (id,no,lab,acct,at,day,lines,sum,disc,vat,total,st,note,by,upd,kind,mat,dpct) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM lab_inv),?,?,?,?,?,?,0,0,?,'open',?,?,?,'manual',0,0)`).bind(inv, l.id, String(d.acct), now, tehranDay(), JSON.stringify([{ t, q: 1, u: 'item', p: cost, b: 0, amt: cost }]), cost, cost, t, tcut(me.name, 60), now)); }
      d.mrj = { at: now, by: tcut(me.name, 60), free: free ? 1 : 0, cost, payer: free ? '' : payer, note, inv };
      log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'مرجوع سفارش: ' + (free ? 'بازگشت رایگان' : 'هزینه ' + cost + ' — پرداخت‌کننده: ' + (payer === 'lab' ? 'لابراتوار' : (d.acctName || 'طرف حساب'))) + (note ? ' — ' + note : ''), lab: 1 });
      ops.push(db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db));
      await db.batch(ops); return { ok: true, mrj: d.mrj };
    }
    /* retUndo: takes back the return of an order */
    if (!sup) return { ok: false, error: 'لغو مرجوعی با حساب سرپرست لابراتوار است.' };
    if (!d.mrj) return { ok: false, error: 'این سفارش مرجوع ثبت نشده است.' };
    const ops = [];
    if (d.mrj.inv) { const i = await db.prepare('SELECT id, fac, st FROM lab_inv WHERE id=?').bind(String(d.mrj.inv)).first(); if (i && i.st !== 'void') { if (i.fac) return { ok: false, error: 'هزینه‌ی این مرجوعی در فاکتور صادرشده آمده است؛ اول آن فاکتور را باطل کنید.' }; ops.push(db.prepare("UPDATE lab_inv SET st='void', upd=? WHERE id=?").bind(now, i.id)); } }
    delete d.mrj; log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'لغو مرجوعی سفارش', lab: 1 });
    ops.push(db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db));
    await db.batch(ops); return { ok: true };
  }
  return runLabAuditedOps(db, req, role);
}
/* boxes, events, account delete/use, center links; every other operation runs in runLabCartableOp and its change is written to the lab events */
async function runLabAuditedOps(db, req, role) {
  await initLabEventTables(db);
  const op = String(req.op || ''), me = await getLabActor(db, req), sup = role === 'manager' || (role === 'lab' && me.sup);
  const need = () => sup ? null : { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' };
  if (op === 'boxes') { const x = await listLabBoxes(db); return Object.assign({ ok: true }, x); }
  if (op === 'ev') { const e = need(); if (e) return e; return listLabEvents(db, req); }
  if (op === 'deptChange') { const r = await changeLabStepDepartment(db, req, me, sup); if (r.ok && r._l8) { await addLabEvent(db, req, req.lid, 'dept', r._l8); delete r._l8; } return r; }
  if (op === 'procUse') { const e = need(); if (e) return e; return Object.assign({ ok: true }, await getLabProcessUse(db, Number(req.id) || 0)); }
  if (op === 'procDel') { const e = need(); if (e) return e; return deleteLabProcess(db, req); }
  if (op === 'acctUse') { const e = need(); if (e) return e; const u = await getLabAccountUse(db, String(req.id || '')); return u ? Object.assign({ ok: true }, u) : { ok: false, error: 'طرف حساب پیدا نشد.' }; }
  if (op === 'acctDel') { const e = need(); if (e) return e; const u = await getLabAccountUse(db, String(req.id || '')); if (!u) return { ok: false, error: 'طرف حساب پیدا نشد.' };
    if (!u.used) { await db.prepare('DELETE FROM lab_acct WHERE id=?').bind(u.id).run(); return { ok: true, hard: 1 }; }
    await db.prepare('UPDATE lab_acct SET active=0, hid=1 WHERE id=?').bind(u.id).run(); return { ok: true, hard: 0, use: u }; }
  if (op === 'acctShow') { const e = need(); if (e) return e; await db.prepare('UPDATE lab_acct SET hid=0, active=1 WHERE id=?').bind(String(req.id || '')).run(); return { ok: true }; }
  if (op === 'migProp') { const e = need(); if (e) return e; return proposeLabCenterLinks(db); }
  if (op === 'migRun') { const e = need(); if (e) return e; return applyLabCenterLinks(db, req); }
  if (op === 'acctSave') { const e = need(); if (e) return e; const x = req.x || {};
    if (x.parent !== undefined && x.parent !== '' && x.parent !== null) { const p = await db.prepare('SELECT id, parent FROM lab_acct WHERE id=?').bind(String(x.parent)).first(); if (!p || p.parent) return { ok: false, error: 'مرکز انتخاب‌شده درست نیست.' };
      if (x.id && String(x.id) === p.id) return { ok: false, error: 'یک طرف حساب زیر خودش نمی‌رود.' }; if (x.id && (await db.prepare('SELECT 1 x FROM lab_acct WHERE parent=?').bind(String(x.id)).first())) return { ok: false, error: 'این طرف حساب خودش پزشک‌هایی دارد و زیر مرکز دیگری نمی‌رود.' };
      req = Object.assign({}, req, { x: Object.assign({}, x, { kind: 'doctor' }) }); }
    const r = await runLabCartableOp(db, req, role);
    if (r && r.ok && x.parent !== undefined) await db.prepare('UPDATE lab_acct SET parent=? WHERE id=?').bind(x.parent ? String(x.parent) : null, r.id).run();
    return r; }
  const L0 = req.lid ? await db.prepare('SELECT st, data FROM labs WHERE id=?').bind(String(req.lid)).first() : null, d0 = L0 ? parse(L0.data, {}) || {} : {};
  const s0 = req.sid ? await db.prepare('SELECT * FROM lab_step WHERE id=?').bind(String(req.sid)).first() : null;
  const r = await runLabCartableOp(db, req, role);
  if (r && r.ok && !r.same) {
    if (op === 'boot') { const x = await listLabBoxes(db); r.boxes = x.boxes; }
    else if (op === 'edit') { if (req.x && req.x.acct !== undefined) await fillLabOrderDoctor(db, req.lid);
      const ch = r.ch || [], bx = ch.find(c => c.k === 'box'), rest = ch.filter(c => c.k !== 'box');
      if (bx) await addLabEvent(db, req, req.lid, 'box', { detail: 'جعبه: ' + (bx.o || '—') + ' ← ' + (bx.n || '—') });
      if (rest.length) await addLabEvent(db, req, req.lid, 'edit', { detail: rest.map(c => c.l + ': ' + (c.o || '—') + ' ← ' + (c.n || '—')).join('، ') }); }
    else if (op === 'del') await addLabEvent(db, req, req.lid, 'del', { detail: tcut(req.reason, 300) });
    else if (op === 'undel') await addLabEvent(db, req, req.lid, 'undel', {});
    else if (op === 'renew') await addLabEvent(db, req, req.lid, 'renew', { detail: tcut(req.reason, 300) });
    else if (op === 'reproc') await addLabEvent(db, req, req.lid, 'reproc', { detail: 'پروسه‌ی تازه: ' + ((d0.parts || []).length ? '' : '') + tcut(String(((await loadLabDefinitions(db)).procs.find(p => p.id === Number(req.proc)) || {}).name || ''), 80) + (req.note ? ' — ' + tcut(req.note, 200) : '') });
    else if (op === 'acceptFor' && s0) { const s1 = await db.prepare('SELECT acc_name FROM lab_step WHERE id=?').bind(s0.id).first(); await addLabEvent(db, req, s0.lab, 'accept', { step: s0.dname, dept: String(s0.dept), detail: 'پذیرش برای ' + ((s1 && s1.acc_name) || '') }); }
    else if (op === 'perf' && s0 && r.dc < r.tot) await addLabEvent(db, req, s0.lab, 'perf', { step: s0.dname, dept: String(s0.dept), detail: 'ثبت عملکرد: ' + r.dc + ' از ' + r.tot });
    else if (op === 'finishAll') await addLabEvent(db, req, req.lid, 'finishAll', { detail: 'تکمیل همه‌ی مراحل' });
    else if (op === 'onote') await addLabEvent(db, req, req.lid, 'note', { detail: tcut(req.text, 300) });
    else if (op === 'test') await addLabEvent(db, req, req.lid, 'test', { detail: (Array.isArray(req.items) ? req.items.join('، ') : '') });
    else if (op === 'testClear') await addLabEvent(db, req, req.lid, 'test', { detail: 'پایان تست' });
    else if (op === 'fileDel') { for (const id of (Array.isArray(req.ids) ? req.ids : []).slice(0, 200)) { const f = await db.prepare('SELECT lab, name FROM lab_file WHERE id=?').bind(String(id)).first(); if (f) await addLabEvent(db, req, f.lab, 'fileDel', { detail: f.name }); } }
  }
  return r; }