/* ---- ex1: روند — مانده‌ی حساب هنگام «ادامه نمی‌دهد»، دوره‌ی درمان تازه، تعطیلات رسمی، فیکسچر امانی / فیل اولیه (تصمیم‌های مالک ۱۶ آبان ۱۴۰۵) ---- */
const ex1Ev = (db, o, req, role, kind, title, detail) => db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), o.id, nowIso(), tcut((req._user && req._user.name) || req.by || '', 60), role || req._role || req._r5 || '', kind, 'fin', title, tcut(detail, 500));
/* what the patient still owes for work already done (after the step the request is about to take) */
async function ex1Owe(db, o, after) { try { const o2 = after ? after(o) : o; const b = await fx4Bal(db, o2); return b.treated && b.rest > 0 ? Math.round(b.rest) : 0; } catch (e) { console.error('ex1 owe', e && e.message); return 0; } }
const ex1Valid = x => x && typeof x === 'object' && (x.mode === 'waive' || x.mode === 'collect');
async function ex1Apply(db, o, req, ctx) {
  const x = req.ex1 || {}, owe = Number(req._ex1owe) || 0; if (!owe) return;
  const o2 = await getRow(db, o.id); if (!o2) return; const note = tcut(x.note, 300);
  if (x.mode === 'waive') { const sg = parse(o2.surg, null) || { sessions: [] }; sg.waived = (Number(sg.waived) || 0) + owe; sg.waiveNote = tcut((sg.waiveNote ? sg.waiveNote + ' · ' : '') + 'بخشش مانده هنگام ' + ctx + ': ' + note, 300);
    await db.batch([db.prepare('UPDATE plans SET surg=? WHERE id=?').bind(JSON.stringify(sg), o.id), ex1Ev(db, o, req, null, 'ex1Waive', 'مانده‌ی حساب بخشیده شد', owe + ' تومان · ' + ctx + ' — ' + note), bump(db)]); }
  else { const due = isDay(x.due) ? x.due : tehranDay(); await db.batch([taskIns(db, o2, 'collect', due, tcut('وصول مانده‌ی ' + owe + ' تومان بعد از ' + ctx + (note ? ' — ' + note : ''), 300)), ex1Ev(db, o, req, null, 'ex1Collect', 'مانده‌ی حساب باید وصول شود', owe + ' تومان · پیگیری ' + due + ' · ' + ctx + (note ? ' — ' + note : '')), bump(db)]); }
}
{ const _s = surgStop; surgStop = async function (db, req) {
  const o = await getRow(db, req.id);
  if (o && o.queue === 'surgpart') { const owe = await ex1Owe(db, o, r => { const sg = parse(r.surg, null) || {}; const ac = Number(sg.actual), pl = Number(sg.planned); sg.diff = (Number.isFinite(ac) ? ac : 0) - (Number.isFinite(pl) ? pl : 0); return Object.assign({}, r, { surg: JSON.stringify(sg), queue: 'surgdone' }); });
    if (owe > 0) { if (!ex1Valid(req.ex1)) return { ok: false, error: 'EX1|' + owe + '|' + (o.name || '') }; req._ex1owe = owe; } }
  const r = await _s.apply(this, arguments); if (r && r.ok && req._ex1owe) await ex1Apply(db, o, req, 'ادامه ندادن جراحی').catch(e => console.error('ex1 apply', e && e.message)); return r; }; }
{ const _p = prosAct; prosAct = async function (db, req) {
  if (String(req.op || '') !== 'stop') return _p.apply(this, arguments);
  const o = await getRow(db, req.id);
  if (o) { const pr = parse(o.pros, null); if (pr && pr.stage === 'pause' && !(pr.pause && pr.pause.stop)) { const owe = await ex1Owe(db, o); if (owe > 0) { if (!ex1Valid(req.ex1)) return { ok: false, error: 'EX1|' + owe + '|' + (o.name || '') }; req._ex1owe = owe; } } }
  const r = await _p.apply(this, arguments); if (r && r.ok && req._ex1owe) await ex1Apply(db, o, req, 'ادامه ندادن درمان پروتز').catch(e => console.error('ex1 apply', e && e.message)); return r; }; }
/* c) new course: the new file remembers the old one and the old one lists the new */
{ const _q = queueAdd; queueAdd = async function (db, p, id) {
  const prev = tcut(p && p.prev, 60); const r = await _q.apply(this, arguments);
  if (r && r.ok && prev && r.id && prev !== r.id) { try { const po = await getRow(db, prev), no = await getRow(db, r.id);
    if (po && no && ['confirmed', 'modified'].includes(po.status || '')) { const nd = parse(no.data, {}) || {}, pd = parse(po.data, {}) || {}; nd.h = nd.h || {};
      if (nd.h.prev !== po.id) { nd.h.prev = po.id; nd.h.prevJ = po.jalali || ''; pd.next = [...new Set((Array.isArray(pd.next) ? pd.next : []).concat([no.id]))].slice(-10);
        await db.batch([db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(nd), no.id), db.prepare('UPDATE plans SET data=? WHERE id=?').bind(JSON.stringify(pd), po.id),
          db.prepare("INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,'',0)").bind(uuid(), po.id, nowIso(), '', 'staff', 'ex1Next', 'plan', 'دوره‌ی درمان تازه آغاز شد', tcut('پرونده‌ی تازه ' + no.id, 300)), bump(db)]); } } } catch (e) { console.error('ex1 prev', e && e.message); } }
  return r; }; }
/* h) official holidays (settings.holidays, ISO days): automatic follow-ups move to the next working day, like Fridays */
async function ex1Hol(db) { try { const s = parse(await kvGet(db, 'settings'), {}) || {}; return Array.isArray(s.holidays) ? s.holidays.filter(isDay) : []; } catch (e) { return []; } }
function ex1Shift(due, HOL) { if (!isDay(due)) return due; let n = 0; while (n++ < 12 && (new Date(due + 'T12:00:00Z').getUTCDay() === 5 || (HOL || []).includes(due))) due = tehranDay(Date.parse(due + 'T12:00:00Z') + 864e5); return due; }
/* d) backup copy check: the nightly job asks the Cloudflare copy for its row counts (same import key, nothing written) */
{ const _i = importAll; importAll = async function (db, req) {
  if (Array.isArray(req.count)) { const out = {}; for (const t of req.count.slice(0, 120)) { if (!/^[a-z_]{2,40}$/.test(String(t))) continue; try { const r = await db.prepare(`SELECT count(*) AS n FROM ${t}`).first(); out[t] = Number(r && r.n) || 0; } catch (e) { out[t] = null; } } return { ok: true, counts: out }; }
  return _i.apply(this, arguments); }; }
/* d2) the nightly copy sends oc_plan (other clinics' treatment plans) but the import never stored it — found by the new count check */
{ const _i2 = importAll; importAll = async function (db, req) {
  const T = req.tables || {}; const rows = Array.isArray(T.oc_plan) ? T.oc_plan : null; const wipe = Array.isArray(req.wipe) && req.wipe.includes('oc_plan');
  const r = await _i2.apply(this, arguments);
  if (r && r.ok && (rows || wipe)) { try { const C = ['id', 'clinic', 'pat', 's', 'note', 'at', 'by', 'upd', 'st']; const ops = []; if (wipe) ops.push(db.prepare('DELETE FROM oc_plan'));
    (rows || []).filter(x => x && x.id).forEach(x => ops.push(db.prepare(`INSERT OR REPLACE INTO oc_plan (${C.join(',')}) VALUES (${C.map(() => '?').join(',')})`).bind(...C.map(c => x[c] === undefined ? null : x[c]))));
    if (ops.length) await db.batch(ops); } catch (e) { console.error('ex1 oc_plan import', e && e.message); } }
  return r; }; }
