/* ---- fix6b: business-logic fixes (review-logic2 A1–A9, B1, B6) ---- */
const FX6_STALE = 'این پرونده در این فاصله تغییر کرده است؛ دوباره باز کنید.';
/* A1: the surgery login gets cs / cp = 100 when a cash-amount plan was paid in full (the discounted total), so its cost is on the same basis */
function fx6bSurgPay(d, p) {
  const c = String(d && d.pay && d.pay.cash != null ? d.pay.cash : '').trim(); if (!c) return;
  const C = Number(toEnD(c).replace(/[^\d]/g, '')) || 0, T = Number(d.ctot) || 0;
  if (T > 0 && C >= T) { p.cs = '100'; p.cp = '100'; } else { p.cs = '0'; p.cp = '0'; }
}
/* A4: version the form was opened with (data.updatedAt) */
async function fx6bPre(db, rec) {
  if (!rec || !rec.data || typeof rec.data !== 'object') return {};
  const v = rec.data._v, sgd = rec.data.sgDiff; delete rec.data._v; delete rec.data.sgDiff;
  const row = rec.id ? await getRow(db, String(rec.id)) : null, od = row ? (parse(row.data, {}) || {}) : {};
  if (row && typeof v === 'string' && String(od.updatedAt || '') !== v) return { err: { ok: false, stale: 1, error: FX6_STALE } };
  if (od.fx6b && rec.data.fx6b === undefined) rec.data.fx6b = od.fx6b;
  return { row, sgd: sgd === 'zero' ? 'zero' : '' };
}
{ const _sv = save; save = async function (db, rec, extra) { const pre = await fx6bPre(db, rec); if (pre.err) return pre.err; const r = await _sv(db, rec, extra); if (r && r.ok && !r.stale && rec && rec.data) r.ver = String(rec.data.updatedAt || ''); return r; }; }
{ const _cf = confirm; confirm = async function (db, req) {
  const rec = req && req.record, pre = await fx6bPre(db, rec); if (pre.err) return pre.err;
  if (rec && rec.data && typeof rec.data === 'object') rec.data.fx6b = 1; /* A2: confirmed with the one-split discount */
  const r = await _cf(db, req);
  if (r && r.ok && rec && rec.data) r.ver = String(rec.data.updatedAt || '');
  if (r && r.ok && pre.sgd === 'zero') await fx6bSgZero(db, r.id, req);
  return r; }; }
/* A3: the consultant said the new plan already contains the earlier surgery difference */
async function fx6bSgZero(db, id, req) {
  const o = await getRow(db, String(id || '')); if (!o) return; const sg = parse(o.surg, null); if (!sg || !Number(sg.diff)) return;
  const now = nowIso(), from = Number(sg.diff) || 0;
  sg.fx6z = { at: now, from, settled: Number(sg.settledDiff) || 0, planned: Number(sg.planned) || 0, by: tcut((req._user && req._user.name) || req.by, 60) };
  sg.diff = 0; sg.settledDiff = 0; sg.planned = Number(o.total) || 0;
  await db.batch([db.prepare("UPDATE plans SET surg=?, settle=CASE WHEN settle='pending' THEN '' ELSE settle END WHERE id=?").bind(JSON.stringify(sg), o.id),
    db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, now, tcut((req._user && req._user.name) || req.by, 60), req._role || 'consultant', 'fx6z', 'fin', 'اختلاف هزینه‌ی جراحی قبلی صفر شد (در طرح تازه آمده)', 'اختلاف قبلی ' + from + ' تومان'), bump(db)]);
}
/* A4: every plan the client opens carries its version (queue also reaches the client through ping) */
const fx6bTag = d => { if (d && typeof d === 'object') d._v = String(d.updatedAt || ''); };
{ const _q = queue; queue = async function () { const r = await _q.apply(this, arguments); try { if (r && Array.isArray(r.items)) r.items.forEach(it => fx6bTag(it.data)); } catch (e) { } return r; }; }
{ const _fp = fx4Post; fx4Post = async function (db, r, action, role) {
  r = await _fp(db, r, action, role);
  try { if (r && r.ok !== false) { const tag = d => { if (d && typeof d === 'object') d._v = String(d.updatedAt || ''); };
    if (action === 'queue') (r.items || []).forEach(it => tag(it.data)); else tag(r.data); } } catch (e) { }
  return r; }; }
/* A2: plans confirmed before fix6b — a rounding gap of up to 1,000,000 toman does not stop surgery / discharge */
{ const _fs = fx4Short; fx4Short = async function (db, o, step) { const s = await _fs(db, o, step);
  if (s > 0 && s <= 1e6 && (step === 'surg' || step === 'dis')) { const d = parse(o.data, {}) || {}; if (!d.fx6b) return 0; }
  return s; }; }
/* B6: discharge says why it is refused */
{ const _dc = discharge; discharge = async function (db, req) {
  const o = await getRow(db, req.id); if (o) { const sg = parse(o.surg, null);
    if (o.queue === 'surgery') return { ok: false, error: 'این بیمار هنوز در کارتابل جراحی است؛ ترخیص بعد از ثبت جلسه‌ی جراحی ممکن است.' };
    if (!sg || !(sg.sessions || []).length) return { ok: false, error: 'برای این بیمار جلسه‌ی جراحی ثبت نشده است؛ ترخیص بعد از ثبت جراحی ممکن است.' };
    if (!(o.queue === 'surgdone' || o.queue === 'surgpart')) return { ok: false, error: 'این بیمار در مرحله‌ی ترخیص نیست (جراحی او بسته شده یا طرح دوباره باز شده است).' };
    if (!sg.lastDay) return { ok: false, error: 'تاریخ آخرین جلسه‌ی جراحی این بیمار ثبت نشده است.' }; }
  return _dc(db, req); }; }
/* A7: stocked fixtures that the surgery catalog never reaches; map them (rename / merge) or mark them «خارج از فهرست» */
INV_ACTIONS.invCat = 1;
const FX6_INVX = 'fx6b:invx';
async function fx6bInvCat(db, req, role) {
  if (role !== 'inventory') return { ok: false, error: 'این بخش با ورود انباردار است.' };
  const op = ['list', 'map', 'out'].includes(req.op) ? req.op : 'list';
  const s = await settings(db), combos = new Map();
  for (const r of (Array.isArray(s.catalog) ? s.catalog : [])) for (const d of (r.d || [])) for (const l of (r.l || [])) { const sp = invSpec({ kind: 'fix', b: r.b, sys: r.sys, d, l }); if (sp.b && sp.d && sp.l && !combos.has(sp.k)) combos.set(sp.k, { b: sp.b, sys: sp.sys, d: sp.d, l: sp.l, k: sp.k }); }
  const outS = new Set((parse(await kvGet(db, FX6_INVX), []) || []).map(String));
  const saveOut = () => kvSet(db, FX6_INVX, JSON.stringify([...outS].slice(-2000)));
  if (op === 'out') {
    const it = await db.prepare("SELECT id FROM inv_items WHERE id=? AND kind='fix'").bind(tcut(req.item, 60)).first(); if (!it) return { ok: false, error: 'این قلم پیدا نشد.' };
    if (req.on) outS.add(it.id); else outS.delete(it.id); await db.batch([saveOut(), invBump(db)]); return { ok: true };
  }
  if (op === 'map') {
    const it = await db.prepare('SELECT * FROM inv_items WHERE id=?').bind(tcut(req.item, 60)).first(); if (!it || it.kind !== 'fix') return { ok: false, error: 'این قلم پیدا نشد.' };
    const c = combos.get(invSpec({ kind: 'fix', b: req.b, sys: req.sys, d: req.d, l: req.l }).k); if (!c) return { ok: false, error: 'این ترکیب در فهرست ایمپلنت‌های جراحی نیست.' };
    if (c.k === it.k) return { ok: true, same: 1 };
    const tg = await db.prepare('SELECT * FROM inv_items WHERE k=?').bind(c.k).first(), at = nowIso(), day = tehranDay(), by = tcut(req.by, 60);
    const note = 'تطبیق با فهرست جراحی: ' + [it.b, it.sys, (it.d || '') + '×' + (it.l || '')].filter(Boolean).join(' ') + ' ← ' + [c.b, c.sys, c.d + '×' + c.l].filter(Boolean).join(' ');
    const mv = (item, delta, qty, val, nt) => db.prepare('INSERT INTO inv_moves (id,item,delta,qty,type,at,by,note,ref,refName,val,day) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(uuid(), item, delta, qty, 'adj', at, by, tcut(nt, 300), '', '', val, day);
    outS.delete(it.id);
    if (!tg) { await db.batch([db.prepare('UPDATE inv_items SET k=?, b=?, sys=?, d=?, l=?, upd=?, act=1 WHERE id=?').bind(c.k, c.b, c.sys, c.d, c.l, at, it.id), mv(it.id, 0, Number(it.qty) || 0, 0, note), saveOut(), invBump(db)]); return { ok: true, id: it.id }; }
    const q = Number(it.qty) || 0, cq = Number(it.cq) || 0, v = Number(it.val) || 0, tq = (Number(tg.qty) || 0) + q, tcq = (Number(tg.cq) || 0) + cq, tv = (Number(tg.val) || 0) + v, own = tq - tcq;
    const avg = own > 0 ? tv / own : (tg.avg != null ? tg.avg : it.avg);
    await db.batch([db.prepare('UPDATE inv_items SET qty=0, cq=0, val=0, act=0, upd=? WHERE id=?').bind(at, it.id), mv(it.id, -q, 0, -v, note + ' (یکی شد)'),
      db.prepare('UPDATE inv_items SET qty=?, cq=?, val=?, avg=?, upd=?, act=1 WHERE id=?').bind(tq, tcq, tv, avg == null ? null : avg, at, tg.id), mv(tg.id, q, tq, v, note), saveOut(), invBump(db)]);
    return { ok: true, id: tg.id, merged: 1 };
  }
  const items = (await db.prepare("SELECT id, k, b, sys, d, l, qty FROM inv_items WHERE kind='fix'").all()).results, have = new Set(items.map(i => i.k));
  const pick = i => ({ id: i.id, b: i.b || '', sys: i.sys || '', d: i.d || '', l: i.l || '', qty: Number(i.qty) || 0 });
  return { ok: true,
    orphans: items.filter(i => Number(i.qty) > 0 && !combos.has(i.k) && !outS.has(i.id)).map(pick).sort((a, b) => (a.b + a.sys).localeCompare(b.b + b.sys) || b.qty - a.qty),
    out: items.filter(i => outS.has(i.id)).map(pick), neg: items.filter(i => Number(i.qty) < 0 && combos.has(i.k)).map(pick),
    missing: [...combos.values()].filter(c => !have.has(c.k)).map(c => ({ b: c.b, sys: c.sys, d: c.d, l: c.l })),
    cat: [...combos.values()].map(c => ({ b: c.b, sys: c.sys, d: c.d, l: c.l })) };
}
