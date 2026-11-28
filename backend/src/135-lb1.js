/* ---- lb1 (owner, 2026-11-23): demo — no lab cartable and no work-order sheet. When the prosthesis doctor's step puts the case at the lab
   (stage «lab») and nothing is open there, an automatic lab item is opened with a 7-day due date; reception and the manager follow it up
   (list, change the date, «رسید» = the work came back, which does what the lab's «ready» used to do). Stock: only fixtures are taken out
   automatically; healing / cover screws and every other item move by hand. ---- */
const LB_OPEN = "('new','recv','making','redo')";
function lbFor(pr) { try { if (pr.after && PR2_FOR.includes(pr.after)) return pr.after; const t = pr2Type(pr), L = pr.log || []; let seen = 0;
    for (let i = L.length - 1; i >= 0 && seen < 12; i--) { const k = L[i] && L[i].k; if (!k || k === 'lab') continue; seen++; const n = pr2Next(t, k); if (n && n.st === 'lab' && PR2_FOR.includes(n.for)) return n.for; } } catch (e) { } return 'tryin'; }
async function lbEnsure(db, id, by, redo) {
  const o = await getRow(db, String(id || '')); if (!o) return ''; const pr = parse(o.pros, null); if (!pr || pr.stage !== 'lab') return '';
  const open = await db.prepare(`SELECT id, st FROM labs WHERE plan=? AND st IN ${LB_OPEN} ORDER BY created DESC LIMIT 1`).bind(o.id).first();
  if (open) { if (redo && open.st === 'redo') await db.batch([db.prepare('UPDATE labs SET due=?, upd=? WHERE id=?').bind(addDays(7), nowIso(), open.id), lbump(db), bump(db)]); return open.id; }
  const r = await labNew(db, { id: o.id, lid: uuid(), order: { m47: 1, for: lbFor(pr), note: 'ثبت خودکار؛ مهلت یک هفته', by }, due: addDays(7) });
  if (r && r.ok) await dm3Book(db, o, pr, addDays(7));
  return r && r.ok ? r.id : '';
}
{ const _a = prosSess; prosSess = async function (db, req) { const r = await _a.apply(this, arguments); try { if (r && r.ok && req && req.id) { const lid = await lbEnsure(db, req.id, tcut(req.by, 60) || 'پزشک', req.result === 'redo'); if (lid) r.lb = lid; } } catch (e) { } return r; }; }
{ const _a = prosSet; prosSet = async function (db, req) { const r = await _a.apply(this, arguments); try { if (r && r.ok && req && req.id) await lbEnsure(db, req.id, tcut(req.by, 60) || 'پزشک', false); } catch (e) { } return r; }; }
{ const _a = prosAct; prosAct = async function (db, req) { const r = await _a.apply(this, arguments); try { if (r && r.ok && req && req.id) await lbEnsure(db, req.id, tcut(req.by, 60) || 'پزشک', req.op === 'redo'); } catch (e) { } return r; }; }
async function lb(db, req, role) {
  if (role !== 'staff' && role !== 'manager') return { ok: false, error: 'پیگیری لابراتوار با منشی و مدیر است.' };
  const op = String(req.op || ''), td = tehranDay(), now = nowIso(), by = req._user ? req._user.name : (role === 'manager' ? 'مدیر' : 'منشی');
  if (op === 'list') {
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const { results } = await db.prepare(`SELECT l.id, l.plan, l.name, l.st, l.due, l.created, l.upd, l.data, l.no, p.data AS pdata FROM labs l LEFT JOIN plans p ON p.id=l.plan WHERE l.st IN ${LB_OPEN} OR (l.st='ready' AND l.upd>=?) ORDER BY l.due`).bind(since).all();
    const items = results.map(r => { const d = parse(r.data, {}) || {}, h = (parse(r.pdata, {}) || {}).h || {}; return { id: r.id, plan: r.plan, name: r.name, st: r.st, due: r.due, created: r.created, upd: r.upd, no: r.no || null, for: d.for || '', redo: d.redo || 0, phone: role === 'staff' ? (h.phone || '') : '' }; });
    return { ok: true, today: td, role, items };
  }
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first();
  if (!l || !['new', 'recv', 'making', 'redo'].includes(l.st)) return { ok: false, error: 'این کار دیگر نزد لابراتوار نیست.' };
  const log = parse(l.log, []) || [];
  if (op === 'due') {
    if (!isDay(req.due) || req.due < td) return { ok: false, error: 'موعد باید امروز یا بعد از آن باشد.' };
    log.push({ st: '', at: now, by, note: 'موعد لابراتوار: ' + l.due + ' ← ' + req.due });
    await db.batch([db.prepare('UPDATE labs SET due=?, upd=?, log=? WHERE id=?').bind(req.due, now, JSON.stringify(log.slice(-80)), l.id), lbump(db), bump(db)]);
    return { ok: true };
  }
  if (op === 'arrived') {
    log.push({ st: 'ready', at: now, by, note: 'کار از لابراتوار رسید' });
    const ops = [db.prepare(`UPDATE labs SET st='ready', upd=?, log=? WHERE id=?`).bind(now, JSON.stringify(log.slice(-80)), l.id), lbump(db), bump(db)];
    const o = await getRow(db, l.plan); let to = '';
    if (o && o.pros) { const pr = parse(o.pros, null) || { log: [] }; pr.log = pr.log || [];
      if (pr.stage !== 'done' && pr.stage !== 'fail') { const lf = (parse(l.data, {}) || {}).for; to = lf === 'abut' ? 'rabt' : PR2_FOR.includes(lf) ? lf : 'tryin';
        if (pr.stage === 'pause') pr.prev = to;
        else { delete pr.after; delete pr.wait; if (pr.stage !== to) { pr.stage = to; pr.at = now; pr.log.push({ k: to, at: now, by, note: 'کار از لابراتوار رسید' }); }
          if (!(await db.prepare(`SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0`).bind(o.id).first())) ops.push(taskIns(db, o, 'labready', td, 'کار لابراتوار آماده است|' + (PR2_AK[to] || 'tryin') + '|' + to)); }
        ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id)); } }
    await db.batch(ops);
    return { ok: true, stage: to };
  }
  return { ok: false, error: 'عملیات ناشناخته' };
}
STAFF_ACTIONS.lb = 1; MGR_ACTIONS.lb = 1;
{ const _lb = arc6Route; arc6Route = async function (db, req, role) { if (role === 'lab') return { ok: false, error: 'کارتابل لابراتوار در این نسخه نیست.' }; if (req && req.action === 'lb') return lb(db, req, role); return _lb.apply(this, arguments); }; }

