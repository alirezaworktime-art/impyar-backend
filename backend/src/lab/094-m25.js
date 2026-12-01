/* ---- m25 (owner, 2026-11-13): lab cartable like the lab's own site (Hani), order lists: (1) «مرجوع سفارش» — a sent / delivered order is marked as returned by the doctor, free or with a cost paid by the account or by the lab; (2) «سفارشات تجدیدشده» as Hani's table: one row per renewal with its date and who renewed it ---- */
try { L6_STAT.mrj = "json_extract(l.data,'$.mrj') IS NOT NULL"; } catch (e) { console.error('m25 init', e && e.message); }
{ const _l = lab5; lab5 = async function (db, req, role) {
  const op = String((req && req.op) || '');
  if (op !== 'ret' && op !== 'retUndo' && op !== 'renewals') return _l.apply(this, arguments);
  if (role !== 'lab' && role !== 'manager') return { ok: false, error: 'این بخش برای لابراتوار است.' };
  await l5Init(db); try { await l6Init(db); } catch (e) { }
  const me = await l2Me(db, req), sup = role === 'manager' || (role === 'lab' && me.sup), now = nowIso();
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
    const free = req.free === true || req.free === 1 || req.free === '1', cost = free ? 0 : l5Num(req.cost), payer = req.payer === 'lab' ? 'lab' : 'acct', note = tcut(req.note, 300);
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
  /* retUndo */
  if (!sup) return { ok: false, error: 'لغو مرجوعی با حساب سرپرست لابراتوار است.' };
  if (!d.mrj) return { ok: false, error: 'این سفارش مرجوع ثبت نشده است.' };
  const ops = [];
  if (d.mrj.inv) { const i = await db.prepare('SELECT id, fac, st FROM lab_inv WHERE id=?').bind(String(d.mrj.inv)).first(); if (i && i.st !== 'void') { if (i.fac) return { ok: false, error: 'هزینه‌ی این مرجوعی در فاکتور صادرشده آمده است؛ اول آن فاکتور را باطل کنید.' }; ops.push(db.prepare("UPDATE lab_inv SET st='void', upd=? WHERE id=?").bind(now, i.id)); } }
  delete d.mrj; log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'لغو مرجوعی سفارش', lab: 1 });
  ops.push(db.prepare('UPDATE labs SET data=?, log=?, upd=? WHERE id=?').bind(JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db));
  await db.batch(ops); return { ok: true };
}; }
