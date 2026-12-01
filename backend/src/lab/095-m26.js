/* ---- m26 (owner, 2026-11-13): lab definitions like the lab's own site (Hani): (1) department: «الزام ارسال برای تست» (the step cannot be completed before a «ارسال جهت تست» in its own turn) and a description; (2) account: more numbers, e-mail, region and address (lab_acct.ext, JSON); (3) boxes: delete several empty boxes at once ---- */
{ const _s = labStep; labStep = async function (db, req) {
  try { const op = String((req && req.op) || ''); if (op === 'done' || op === 'quick') { const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
    if (l) { const steps = await l2Steps(db, l.id), s = steps.find(x => x.id === String(req.sid || '')); if (s && (s.st === 'pend' || s.st === 'acc')) { const dp = ((await l2Defs(db)).depts || []).find(d => d.id === Number(s.dept));
      if (dp && dp.flags && dp.flags.test) { const since = l3Since(steps, s, l), lg = parse(l.log, []) || [];
        if (!lg.some(g => g && /^ارسال جهت تست/.test(String(g.note || '')) && String(g.at || '') >= since)) return { ok: false, error: 'دپارتمان «' + (s.dname || dp.name) + '» باید پیش از تکمیل «ارسال جهت تست» شود؛ اول از منوی سفارش «ارسال جهت تست» را ثبت کنید.' }; } } } } } catch (e) { console.error('m26 labStep', e && e.message); }
  return _s.apply(this, arguments);
}; }
const M26_EXT = [['tel', 20, 1], ['m2', 20, 1], ['m3', 20, 1], ['m4', 20, 1], ['t2', 20, 1], ['t3', 20, 1], ['t4', 20, 1], ['email', 80, 0], ['region', 40, 0], ['prov', 40, 0], ['city', 40, 0], ['addr', 300, 0]];
const m26En = v => String(v ?? '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
{ const _l = lab5; lab5 = async function (db, req, role) {
  const op = String((req && req.op) || '');
  if (op === 'acctSave') { const x = (req && req.x) || {}, has = M26_EXT.some(([k]) => x['e_' + k] !== undefined); let ext = null;
    if (has) { ext = {}; for (const [k, n, num] of M26_EXT) { let v = tcut(String(x['e_' + k] ?? '').trim(), n); if (num) { v = m26En(v).replace(/[^\d+\-\s]/g, '').trim(); } if (v) ext[k] = v; }
      if (ext.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ext.email)) return { ok: false, error: 'نشانی ایمیل درست نیست.' }; }
    const r = await _l.apply(this, arguments);
    if (r && r.ok && r.id && ext) { try { await db.prepare('ALTER TABLE lab_acct ADD COLUMN ext TEXT').run(); } catch (e) { } await db.prepare('UPDATE lab_acct SET ext=? WHERE id=?').bind(Object.keys(ext).length ? JSON.stringify(ext) : null, String(r.id)).run(); }
    return r; }
  if (op === 'boxDelMany') { await l5Init(db); const me = await l2Me(db, req), sup = role === 'manager' || (role === 'lab' && me.sup); if (!sup) return { ok: false, error: 'این کار با حساب سرپرست لابراتوار است.' };
    const nos = [...new Set((Array.isArray(req.nos) ? req.nos : []).map(v => tcut(m26En(v), 12)).filter(Boolean))].slice(0, 600); if (!nos.length) return { ok: false, error: 'جعبه‌ای انتخاب نشده است.' };
    const B = (await l8Boxes(db)).boxes, del = [], busy = [];
    for (const n of nos) { const b = B.find(x => String(x.no) === n && x.active); if (!b) continue; if (b.works.length) busy.push(n); else del.push(n); }
    for (let i = 0; i < del.length; i += 80) await db.batch(del.slice(i, i + 80).map(n => db.prepare('UPDATE lab_box SET active=0 WHERE no=?').bind(n)));
    return { ok: true, n: del.length, busy }; }
  return _l.apply(this, arguments);
}; }
