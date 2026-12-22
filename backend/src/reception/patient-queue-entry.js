async function queueAdd(db, p, id) { /* folded (step2 batch 13): base (queueAddCore) → ex1 */
  const prev = tcut(p && p.prev, 60); const r = await queueAddCore(db, p, id);
  /* ex1 c) new course: the new file remembers the old one and the old one lists the new */
  if (r && r.ok && prev && r.id && prev !== r.id) { try { const po = await getRow(db, prev), no = await getRow(db, r.id);
    if (po && no && ['confirmed', 'modified'].includes(po.status || '')) { const nd = parse(no.data, {}) || {}, pd = parse(po.data, {}) || {}; nd.h = nd.h || {};
      if (nd.h.prev !== po.id) { nd.h.prev = po.id; nd.h.prevJ = po.jalali || ''; pd.next = [...new Set((Array.isArray(pd.next) ? pd.next : []).concat([no.id]))].slice(-10);
        await db.batch([db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(nd), no.id), db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(pd), po.id),
          db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), po.id, nowIso(), '', 'staff', 'ex1Next', 'plan', 'دوره‌ی درمان تازه آغاز شد', tcut('پرونده‌ی تازه ' + no.id, 300)), bump(db)]); } } } catch (e) { console.error('ex1 prev', e && e.message); } }
  return r;
}
async function queueAddCore(db, p, id) { /* the base queueAdd; called only by queueAdd */
  p = cleanPatient(p);
  { const e = patErr(p); if (e) return { ok: false, error: e }; }
  id = tcut(id, 60) || uuid();
  if (await getRow(db, id)) return { ok: true, id };
  const now = nowIso();
  const o = { id, name: p.name, nid: p.nid, status: 'queued', total: 0, edits: 0, createdAt: now, updatedAt: now, queue: 'waiting', queuedAt: now,
    data: JSON.stringify({ h: { name: p.name, nid: p.nid, date: p.date, phone: p.phone, age: p.age, asst: p.asst, city: p.city, ref: p.ref, pOnly: p.pOnly, nophone: p.nophone ? 1 : 0, iOnly: p.iOnly ? 1 : 0, oOnly: p.oOnly ? 1 : 0 }, med: p.med, note: p.note, status: 'queued' }) };
  await db.batch([putRow(db, o), bump(db)]);
  return { ok: true, id };
}
async function queueUpdate(db, id, p) {
  p = cleanPatient(p);
  { const e = patErr(p); if (e) return { ok: false, error: e }; }
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'waiting') return { ok: false, error: 'پزشک پرونده را باز کرده؛ دیگر قابل ویرایش نیست.' };
  const d = parse(o.data, {}), now = nowIso();
  d.h = Object.assign(d.h || {}, { name: p.name, nid: p.nid, date: p.date, phone: p.phone, age: p.age, asst: p.asst, city: p.city, ref: p.ref, pOnly: p.pOnly, nophone: p.nophone ? 1 : 0, iOnly: p.iOnly ? 1 : 0, oOnly: p.oOnly ? 1 : 0 });
  d.note = p.note; d.med = p.med;
  const r = await db.prepare(`UPDATE plans SET name=?, nid=?, data=?, updatedAt=? WHERE id=? AND queue='waiting'`).bind(p.name, p.nid, JSON.stringify(d), now, id).run();
  if (!r.meta.changes) return { ok: false, error: 'پزشک پرونده را باز کرده؛ دیگر قابل ویرایش نیست.' };
  await bump(db).run();
  return { ok: true };
}
async function queueReopen(db, id, p) { /* folded (step2 batch 6): fix7e → base → fix7a post */
  /* fix7e: «ارسال به پزشک» keeps «فقط پروتز» for a patient whose prosthesis case started without surgery here (the reception form does not re-tick it) */
  try { const o = await getRow(db, tcut(id, 60));
    if (o && fx7aPOnly(o) && !(p && p.pOnly)) { const sg = parse(o.surg, null) || {}; const pr = parse(o.pros, null);
      if (pr && pr.stage && !(sg.sessions || []).some(s => Object.keys(s.imp || {}).length)) p = Object.assign({}, p || {}, { pOnly: 1 }); } } catch (e) { console.error('fix7e reopen', e && e.message); }
  p = cleanPatient(p);
  { const e = patErr(p); if (e) return { ok: false, error: e }; }
  const o = await getRow(db, tcut(id, 60));
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const q = o.queue || '';
  if (['waiting', 'reviewing', 'consult', 'consulting'].includes(q)) return { ok: false, error: 'این بیمار همین الان در کارتابل است.' };
  if (q === 'surgery' || q === 'surgdone' || q === 'surgpart') return { ok: false, error: 'طرح این بیمار در مرحله‌ی جراحی است؛ برای او طرح تازه بسازید.' };
  const d = parse(o.data, {}), now = nowIso();
  d.h = Object.assign(d.h || {}, { name: p.name, nid: p.nid, date: p.date, phone: p.phone, age: p.age, asst: p.asst, city: p.city, ref: p.ref, pOnly: p.pOnly, nophone: p.nophone ? 1 : 0, iOnly: p.iOnly ? 1 : 0, oOnly: p.oOnly ? 1 : 0 });
  d.note = p.note; d.med = p.med; d.updatedAt = now;
  const r = await db.prepare(`UPDATE plans SET name=?, nid=?, data=?, updatedAt=?, queue='waiting', queuedAt=?, lost=NULL WHERE id=? AND (queue IS NULL OR queue IN ('','done','undecided','lost'))`).bind(p.name, p.nid, JSON.stringify(d), now, now, o.id).run();
  if (!r.meta.changes) return { ok: false, error: 'وضعیت این بیمار همین حالا عوض شد؛ دوباره امتحان کنید.' };
  await db.batch([closeTasks(db, o.id, ['book', 'fol1', 'fol4', 'fol3', 'reno'], 'طرح بازنگری شد'), db.prepare(`UPDATE appts SET st='cancel' WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay())]);
  await bump(db).run();
  const out = { ok: true, id: o.id };
  /* fix7a A11: reopening for the plan doctor also closes past still-open surgery appointments */
  if (out.id) { try { const ca = await cancelOpenSurgeryAppointments(db, out.id, tehranDay()); if (ca.length) await bump(db).run(); } catch (e) { console.error('fx7a reopen', e && e.message); } }
  return out;
}
async function queueDelete(db, id) {
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.status === 'confirmed' || o.status === 'modified' || o.jalali) return { ok: false, error: 'طرح این بیمار قبلاً تأیید شده؛ پرونده حذف نمی‌شود. اگر بیمار منصرف شده، «انصراف» ثبت کنید.' }; /* fx3 */
  { const [a1, a2, a3] = await db.batch([db.prepare("SELECT COUNT(*) n FROM pays WHERE plan=? AND st<>'del'").bind(o.id), db.prepare("SELECT COUNT(*) n FROM appts WHERE plan=? AND st<>'cancel'").bind(o.id), db.prepare('SELECT COUNT(*) n FROM labs WHERE plan=?').bind(o.id)]);
    if ((a1.results[0] || {}).n || (a2.results[0] || {}).n || (a3.results[0] || {}).n) return { ok: false, error: 'این بیمار پرداخت، نوبت یا کار لابراتوار دارد؛ پرونده حذف نمی‌شود.' }; }
  const r = await db.prepare(`DELETE FROM plans WHERE id=? AND queue='waiting'`).bind(id).run();
  if (!r.meta.changes) return { ok: false, error: 'پزشک پرونده را باز کرده؛ دیگر قابل حذف نیست.' };
  await bump(db).run();
  return { ok: true };
}
async function queueOpen(db, id, role) {
  const from = role === 'consultant' ? 'consult' : 'waiting', to = role === 'consultant' ? 'consulting' : 'reviewing';
  const r = await db.prepare('UPDATE plans SET queue=? WHERE id=? AND queue=?').bind(to, String(id || ''), from).run();
  if (r.meta.changes) await bump(db).run();
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  return { ok: true, id: o.id, data: role === 'doctor' ? hideMoney(parse(o.data, {}), role) : parse(o.data, {}), status: o.status, jalali: o.jalali, emailStatus: o.emailStatus, pdfName: o.fileName, edits: Number(o.edits) || 0 };
}