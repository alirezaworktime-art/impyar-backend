/* ---- m30 (owner, 2026-11-14, test of the published version): (1) a «فیلد شدن ایمپلنت» line is not a service of the fee table — it no longer shows in the doctors' work report as an
   unmatched service; (2) a department with «ارسال برای تست»: when a finished step is opened again, a NEW «ارسال جهت تست» is needed before it can be completed (labs.data.reop[<step>] = time of the reopening) ---- */
try { delete M1_ARC.ifail; } catch (e) { }
{ const _s = labStep; labStep = async function (db, req) {
  const op = String((req && req.op) || ''), lid = String((req && req.lid) || ''), sid = String((req && req.sid) || '');
  try { if ((op === 'done' || op === 'quick') && lid && sid) { const l = await db.prepare('SELECT id, data, log FROM labs WHERE id=?').bind(lid).first(); const d = l ? (parse(l.data, {}) || {}) : {}, at = d.reop && d.reop[sid];
    if (at) { const s = await db.prepare('SELECT dept, dname, st FROM lab_step WHERE id=? AND lab=?').bind(sid, lid).first();
      if (s && (s.st === 'pend' || s.st === 'acc')) { const dp = ((await l2Defs(db)).depts || []).find(x => x.id === Number(s.dept));
        if (dp && dp.flags && dp.flags.test && !(parse(l.log, []) || []).some(g => g && /^ارسال جهت تست/.test(String(g.note || '')) && String(g.at || '') >= at)) return { ok: false, error: 'مرحله‌ی «' + (s.dname || dp.name) + '» دوباره باز شده است؛ پیش از تکمیل، «ارسال جهت تست» را دوباره ثبت کنید.' }; } } } } catch (e) { console.error('m30 labStep', e && e.message); }
  const r = await _s.apply(this, arguments);
  try { if (r && r.ok && op === 'reopen' && lid && sid) { const l = await db.prepare('SELECT id, data FROM labs WHERE id=?').bind(lid).first(); if (l) { const d = parse(l.data, {}) || {}; d.reop = d.reop && typeof d.reop === 'object' ? d.reop : {}; d.reop[sid] = nowIso(); const ks = Object.keys(d.reop); if (ks.length > 60) delete d.reop[ks[0]];
    await db.prepare('UPDATE labs SET data=? WHERE id=?').bind(JSON.stringify(d), l.id).run(); } } } catch (e) { console.error('m30 reopen', e && e.message); }
  return r;
}; }
