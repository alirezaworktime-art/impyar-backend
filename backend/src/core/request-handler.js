async function handle(req, env) {
  /* dm5 (owner, 2026-11-24): a patient who came back from «انصراف» — no stale «paylost» task, and an open refund is not forgotten */
  const a = String(req && req.action || ''); let pid = '', was = '';
  if (env && env.DB && (a === 'bookUndo' || a === 'queueReopen' || a === 'undecidedSet' || a === 'confirm')) { pid = String((req && (req.id || (req.record && req.record.id))) || '').slice(0, 80);
    if (pid) { try { const o = await getRow(env.DB, pid); was = o ? (o.queue || '') : ''; } catch (e) { was = ''; } } }
  /* m42d (owner, 2026-11-17): a picture of the plan before a surgery session is saved or edited */
  let pre = null, id = '';
  try { if (req && (req.action === 'surgSave' || req.action === 'surgEdit') && env && env.DB && typeof req.id === 'string' && req.id && req.id.length < 80) { id = req.id; await initSurgerySnapshots(env.DB); pre = await takeSurgerySnapshot(env.DB, id); } } catch (e) { console.error('m42d pre', e && e.message); pre = null; }
  /* m41b: once, the paper files stored with a raised total */
  try { if (env && env.DB && req && req.password) await recomputeOverpaidPaperFiles(env.DB); } catch (e) { }
  /* m40: the internal mark _m40in is never accepted from outside */
  if (req && typeof req === 'object') delete req._m40in;
  let r = await authorizeAndRouteAction(req, env);
  /* fix7b A5 / W1: the payment-gate acks deferred by checkPaymentGate are written only after the step succeeded */
  if (req && Array.isArray(req._fx7acks) && req._fx7acks.length) { const A = req._fx7acks; req._fx7acks = [];
    if (r && typeof r === 'object' && r.ok !== false) for (const a of A) { try { await logPaymentGateAck(env.DB, a[0], a[1], a[2], a[3], req, a[4]); } catch (e) { console.error('fix7b ack', e && e.message); } } }
  /* fix7c: a lost / reopened plan keeps its tasks and appointments in step */
  try { if (r && r.ok !== false && req && ['bookLost', 'undecidedSet', 'undecided', 'bookUndo', 'queueReopen', 'confirm'].includes(req.action)) { const id = String(req.id || (req.record && req.record.id) || (r && r.id) || ''); if (id) await syncLostProsthesisPatient(env.DB, id); } } catch (e) { console.error('fix7c lost', e && e.message); }
  /* m40: work list of a plain lab employee: only his own open orders, without money */
  try { if (req && req.action === 'labList' && r && r.ok && Array.isArray(r.items) && isPlainLabMember(r.me)) { const id = r.me.id;
    r.items = r.items.filter(x => !['done', 'cancel'].includes(x.st) && (x.steps || []).some(s => (s.st === 'pend' || s.st === 'acc') && (s.asg === id || s.acc_by === id))).map(x => Object.assign({}, x, { data: hideLabMoneyFields(x.data), log: hideMoneyLogEntries(x.log) })); r.m40 = 1; } }
  catch (e) { console.error('m40 list', e && e.message); if (req && req.action === 'labList' && r && isPlainLabMember(r.me)) r = { ok: false, error: 'فهرست کارها آماده نشد. دوباره تلاش کنید.' }; /* never the unfiltered list */ }
  /* m42: ping tells the page which roles this person holds */
  try { if (req && req.action === 'ping' && r && r.ok && req._user && Array.isArray(req._user.roles)) { r.roles = req._user.roles; r.uid = req._user.id; } } catch (e) { }
  /* m42d: the picture after the save */
  try { if (pre && r && r.ok && req._role === 'surgery') { const db = env.DB, post = await takeSurgerySnapshot(db, id), now = nowIso();
    if (post && req._m42dEdit) { if (req._m42dEdit.before) await db.prepare('UPDATE surg_snap SET before=?, after=?, edits=COALESCE(edits,0)+1 WHERE pid=? AND n=?').bind(JSON.stringify(req._m42dEdit.before), JSON.stringify(post), id, req._m42dEdit.n).run(); else await db.prepare('UPDATE surg_snap SET after=?, edits=COALESCE(edits,0)+1 WHERE pid=? AND n=?').bind(JSON.stringify(post), id, req._m42dEdit.n).run(); }
    else if (post && Number(post.plan.surgN) === Number(pre.plan.surgN) + 1) await db.batch([
      db.prepare('INSERT OR REPLACE INTO surg_snap (pid,n,at,day,by,name,edits,before,after) VALUES (?,?,?,?,?,?,0,?,?)').bind(id, Number(post.plan.surgN), now, tehranDay(), tcut(req.by || (req.session && req.session.by), 60), tcut(post.plan.name, 80), JSON.stringify(pre), JSON.stringify(post)),
      db.prepare('DELETE FROM surg_snap WHERE at<?').bind(new Date(Date.now() - 7 * 864e5).toISOString())]); } }
  catch (e) { console.error('m42d snap', e && e.message); }
  /* dm5: the returned patient's tasks and his open refund */
  if (pid && was === 'lost' && r && r.ok !== false) { try { await tidyReturnedPatient(env.DB, pid); } catch (e) { console.error('dm5 unlost', e && e.message); } }
  if (a === 'fx4RefundCancel' && r && r.ok && r.plan && env && env.DB) { try { const db = env.DB; if (!(await db.prepare("SELECT id FROM refunds WHERE plan=? AND st='open'").bind(String(r.plan)).first()))
    await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='استرداد لغو شد' WHERE plan=? AND kind='collect' AND done=0 AND info LIKE 'بیمار برگشته ولی استرداد باز%'").bind(nowIso(), String(r.plan)), bump(db)]); } catch (e) { console.error('dm5 rfc', e && e.message); } }
  /* dm6: closing the cash day opens a hand-over that a second person must confirm */
  try { if (req && req.action === 'cashClose' && r && r.ok && env && env.DB) { const db = env.DB; await initPaymentRequestTables(db); const day = isDay(req.day) ? req.day : tehranDay(), c = await db.prepare('SELECT * FROM cash WHERE day=?').bind(day).first();
      if (c) await db.batch([db.prepare("INSERT INTO dm6_hand (day,counted,expected,diff,by,role,at,note,st,okBy,okRole,okAt,okNote) VALUES (?,?,?,?,?,?,?,?,'wait','','','','') ON CONFLICT(day) DO UPDATE SET counted=excluded.counted, expected=excluded.expected, diff=excluded.diff, by=excluded.by, role=excluded.role, at=excluded.at, note=excluded.note, st='wait', okBy='', okRole='', okAt='', okNote=''")
        .bind(day, Number(c.counted) || 0, (Number(c.counted) || 0) - (Number(c.diff) || 0), Number(c.diff) || 0, tcut((req._user && req._user.name) || c.by || '', 60), String(req._role || ''), nowIso(), tcut(c.note, 300)), bump(db)]); } } catch (e) { console.error('dm6 hand', e && e.message); }
  /* dm8: the automations also run, at most every ten minutes, whenever somebody is working */
  try { if (env && env.DB && req && req._role && r && r.ok !== false && req.action !== 'dm6') await runDailyAutomations(env.DB, false); } catch (e) { console.error('dm8 tick', e && e.message); }
  return r;
}