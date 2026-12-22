/* ---- flow4: partial surgery that the patient does not continue ---- */
async function surgStop(db, req) {
  /* what the patient still owes when he does not continue — asked first (EX1|owe|name), then waived or collected */
  const o = await getRow(db, req.id);
  let r = null;
  if (o && o.queue === 'surgpart') { const owe = await amountOwedForDoneWork(db, o, r => { const sg = parse(r.surg, null) || {}; const ac = Number(sg.actual), pl = Number(sg.planned); sg.diff = (Number.isFinite(ac) ? ac : 0) - (Number.isFinite(pl) ? pl : 0); return Object.assign({}, r, { surg: JSON.stringify(sg), queue: 'surgdone' }); });
    if (owe > 0) { if (!isValidDropoutChoice(req.ex1)) r = { ok: false, error: 'EX1|' + owe + '|' + (o.name || '') }; else req._ex1owe = owe; } }
  if (!r) {
    /* a prosthesis record without a stage does not stop the prosthesis start */
    const id = String(req.id || ''), o7 = await getRow(db, id), stash = o7 && o7.queue === 'surgpart' ? await stashUnstagedProsthesis(db, o7) : null;
    try { r = await closeUnfinishedSurgery(db, req); } catch (e) { if (stash) await restoreStashedProsthesis(db, id, stash, false); throw e; }
    if (stash) await restoreStashedProsthesis(db, id, stash, !!(r && r.ok !== false));
    /* an open refund is netted against a new extra surgery cost */
    if (r && r.ok) { try { const n = await netRefundAgainstExtraCost(db, req.id, req.by || 'سیستم', 'staff'); if (n.used) { r.settle = n.settle; r.fx7net = n.used; } } catch (e) { console.error('fix7d net', e && e.message); } }
    /* the owed amount is waived or collected */
    if (r && r.ok && req._ex1owe) await applyDropoutBalance(db, o, req, 'ادامه ندادن جراحی').catch(e => console.error('ex1 apply', e && e.message));
  }
  /* the held impression task comes back */
  try { if (r && r.ok && req && req.id) await releaseImpressionTask(db, String(req.id)); } catch (e) { console.error('m53a stop', e && e.message); }
  return r;
}
/* finish the partial surgery: settle its cost difference, cancel its appointments, start the healing stage of the prosthesis */
async function closeUnfinishedSurgery(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'surgpart') return { ok: false, error: 'این بیمار جراحی ناتمام ندارد.' };
  const sg = parse(o.surg, null) || {}, now = nowIso(), by = tcut(req.by, 60);
  sg.finished = true; sg.finishedAt = now; sg.stopped = { at: now, by, note: tcut(req.note, 300) || 'بیمار جلسه‌های بعد را ادامه نداد' };
  const ac = Number(sg.actual), pl = Number(sg.planned); sg.diff = (Number.isFinite(ac) ? ac : 0) - (Number.isFinite(pl) ? pl : 0);
  const nd = sg.diff - (Number(sg.settledDiff) || 0), settle = nd ? 'pending' : (o.settle === 'done' ? 'done' : '');
  const ops = [db.prepare(`UPDATE plans SET surg=?, queue='surgdone', settle=?, updatedAt=? WHERE id=? AND queue='surgpart'`).bind(JSON.stringify(sg), settle, now, o.id), closeTasks(db, o.id, ['book'], 'بیمار ادامه نداد'),
    db.prepare(`UPDATE appts SET st='cancel' WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay()), bump(db)];
  if (!o.pros && (sg.sessions || []).some(x => Object.keys(x.imp || {}).length)) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(createProsthesisState(o, null, addMonths(4), by, 'جراحی ناتمام بسته شد؛ دوره‌ی جوش خوردن ایمپلنت')), o.id));
  await db.batch(ops);
  return { ok: true, settle };
}