const AUDIT_SKIP = { labOrder: 1, labRet: 1, mgrReport: 1, invReport: 1, finCatalog: 1, finInvList: 1, finSuggest: 1, finJournal: 1, finTrial: 1, finLedger: 1, finParties: 1, finPayee: 1, finStatements: 1, finDash: 1, finProfit: 1, finTax: 1, finPayroll: 1, finChqoList: 1, finSync: 1, intakeGet: 1, intakeSubmit: 1, rxGet: 1, winback: 1, attMe: 1, attReport: 1, perf: 1, cashDay: 1, accReport: 1, ping: 1, list: 1, get: 1, queue: 1, apptList: 1, prosList: 1, labList: 1, invGet: 1, stats: 1, fileGet: 1, userList: 1, auditList: 1, backup: 1, patient: 1, import: 1, pwSharedGet: 1, surgEditList: 1, m43Get: 1, m43Apply: 1, m51Dup: 1, m52SurgDisc: 1, m54Pat: 1 }; /* m42, m42d, m43c, m51a, m52a, m54a: read-only actions, not audited */
async function auditLog(db, req, out) {
  /* lab8: lab rows carry the person and the step (shared password = «رمز مشترک لاب»); reads are not logged */
  if (req && req._role) {
    const a = req.action, lab = req._role === 'lab' || req._role === 'manager';
    if (a === 'lab5' && L8_RO[String(req.op || '')]) return;
    if (lab && (a === 'lab5' || a === 'labStep' || a === 'labStart' || a === 'lab4New' || a === 'labSet' || (a === 'labFile' && ['begin', 'del'].includes(req.op)) || (a === 'labDefs' && (req.op || 'get') !== 'get'))) {
      if (!out || out.ok === false || out.same || out.stale) return;
      const w = await getLabEventActor(db, req), s = {}, put = (k, v) => { if (v !== undefined && v !== null && v !== '') s[k] = v; };
      put('op', tcut(req.op, 20)); put('st', tcut(req.st, 20));
      if (req.sid) { const st = await db.prepare('SELECT dname, idx FROM lab_step WHERE id=?').bind(String(req.sid)).first(); put('step', st ? st.dname : ''); put('stepNo', st ? st.idx + 1 : ''); }
      put('note', tcut(req.text || req.note || req.reason, 80)); put('uid', tcut(req.uid, 40)); put('dept', tcut(req.dept, 10)); put('box', tcut(req.box, 10)); put('file', a === 'labFile' ? tcut(req.name, 60) : '');
      if (req.x && req.x.name) put('name', tcut(req.x.name, 60)); if (req.order && typeof req.order === 'object') put('teeth', (req.order.teeth || []).length); if (req.wt) put('wt', tcut(req.wt, 10)); if (req.from !== undefined && req.from !== '') put('from', tcut(req.from, 4));
      const target = tcut(req.lid || req.id || req.fid || (out && out.id) || '', 60);
      await db.prepare('INSERT INTO audit (at,user,role,action,target,info,ip) VALUES (?,?,?,?,?,?,?)').bind(nowIso(), tcut(w.name, 60), req._role, tcut(a, 30), target, JSON.stringify(s).slice(0, 700), tcut(req._ip, 60)).run();
      return;
    }
  }
  if (!req || !req._role || AUDIT_SKIP[req.action] || (req.action === 'invPo' && !['new', 'cancel'].includes(req.op)) || (req.action === 'invFin' && req.op !== 'costSave') || (req.action === 'labFile' && !['begin', 'del'].includes(req.op)) || (req.action === 'labDefs' && (req.op || 'get') === 'get') || (req.action === 'settings' && !(req.settings && typeof req.settings === 'object'))) return;
  if (!out || out.ok === false || out.same || out.stale) return;
  const s = {}, put = (k, v) => { if (v !== undefined && v !== null && v !== '') s[k] = v; };
  ['stage', 'st', 'type', 'n', 'rep', 'kind', 'undo', 'next', 'note', 'actual', 'planned', 'finish', 'doc'].forEach(k => put(k, typeof req[k] === 'string' ? req[k].slice(0, 80) : req[k]));
  if (req.pay && typeof req.pay === 'object') put('pay', { kind: req.pay.kind, part: req.pay.part, amount: req.pay.amount, due: req.pay.due });
  if (req.appt && typeof req.appt === 'object') put('appt', { name: tcut(req.appt.name, 40), day: req.appt.day, time: req.appt.time, kind: req.appt.kind });
  if (Array.isArray(req.pays)) put('pays', { n: req.pays.length, sum: req.pays.reduce((a, p) => a + (Number(p && p.amount) || 0), 0) });
  if (req.patient && typeof req.patient === 'object') put('patient', tcut(req.patient.name, 60));
  if (req.record && req.record.data && req.record.data.h) put('patient', tcut(req.record.data.h.name, 60));
  if (req.order && typeof req.order === 'object') put('teeth', (req.order.teeth || []).length);
  if (/^inv[A-Z]/.test(String(req.action))) { put('price', req.price); put('invNo', tcut(req.inv, 40)); put('day', req.day); put('sup', tcut(req.sup, 60));
    if (req.r && typeof req.r === 'object') put('recv', { sup: tcut(req.r.sup, 60), inv: tcut(req.r.inv, 40), day: req.r.day, po: tcut(req.r.po, 60), lines: Array.isArray(req.r.lines) ? req.r.lines.length : 0, total: out && out.total });
    if (req.c && typeof req.c === 'object') put('count', { lines: Array.isArray(req.c.lines) ? req.c.lines.length : 0, diff: out && out.diff });
    if (req.po && typeof req.po === 'object') put('po', { sup: tcut(req.po.sup, 60), lines: Array.isArray(req.po.lines) ? req.po.lines.length : 0, no: out && out.no }); if (req.op) put('op', tcut(req.op, 20));
    if (req.s && typeof req.s === 'object') put('supName', tcut(req.s.name, 60)); if (Array.isArray(req.rows)) put('rows', req.rows.length); }
  if (req.action === 'lab5') { put('op', tcut(req.op, 20)); if (req.lid) put('lid', tcut(req.lid, 60)); if (req.reason) put('reason', tcut(req.reason, 80)); if (req.amount) put('amount', tcut(req.amount, 20)); if (req.x && req.x.name) put('name', tcut(req.x.name, 60)); }
  if (req.file && typeof req.file === 'object') put('file', { kind: req.file.kind, name: tcut(req.file.name, 60) });
  if (req.settings && typeof req.settings === 'object') put('settings', Object.keys(req.settings).slice(0, 20));
  if (out && out.pay && typeof out.pay === 'object') put('payRow', out.pay);
  if (req.u && typeof req.u === 'object') put('user', { name: tcut(req.u.name, 40), role: req.u.role, active: req.u.active, pw: req.u.pw ? 'تغییر کرد' : undefined });
  const target = tcut(req.id || req.lid || req.aid || req.pid || req.fid || (req.record && req.record.id) || (out && out.id) || '', 60);
  if (Math.random() < 0.01) await db.prepare('DELETE FROM audit WHERE at < ?').bind(new Date(Date.now() - 400 * 864e5).toISOString()).run();
  await db.prepare('INSERT INTO audit (at,user,role,action,target,info,ip) VALUES (?,?,?,?,?,?,?)').bind(nowIso(), req._user ? req._user.name : '', req._role, tcut(req.action, 30), target, JSON.stringify(s).slice(0, 700), tcut(req._ip, 60)).run();
}
async function auditList(db, req) {
  const lim = Math.min(500, Math.max(20, Number(req.limit) || 200)), w = [], a = [];
  if (isDay(req.from)) { w.push('a.at >= ?'); a.push(tehStart(req.from)); }
  if (isDay(req.to)) { w.push('a.at < ?'); a.push(tehStart(addDays(1, req.to))); }
  if (req.user) { w.push('a.user = ?'); a.push(tcut(req.user, 60)); }
  if (req.act) { w.push('a.action = ?'); a.push(tcut(req.act, 30)); }
  if (req.before) { w.push('a.n < ?'); a.push(Number(req.before) || 0); }
  const { results } = await db.prepare(`SELECT a.*, COALESCE(p.name, l.name, ap.name, pp.name, fp.name, '') AS pname FROM audit a LEFT JOIN plans p ON p.id=a.target LEFT JOIN labs l ON l.id=a.target LEFT JOIN appts ap ON ap.id=a.target LEFT JOIN pays py ON py.id=a.target LEFT JOIN plans pp ON pp.id=py.plan LEFT JOIN files f ON f.id=a.target LEFT JOIN plans fp ON fp.id=f.plan ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY a.n DESC LIMIT ${lim}`).bind(...a).all();
  return { ok: true, items: results };
}