/* ---- the audit table: lab rows carry the person and the step (shared password = «رمز مشترک لاب»); reads are not logged ---- */
const L8_RO = { boot: 1, list: 1, opts: 1, bstats: 1, macs: 1, moein: 1, agg: 1, facs: 1, facGet: 1, invGet: 1, ledger: 1, balances: 1, report: 1, files: 1, boxes: 1, ev: 1, acctUse: 1, procUse: 1, migProp: 1, seen: 1 };
{ const _al = auditLog; auditLog = async function (db, req, out) {
  if (!req || !req._role) return _al.apply(this, arguments);
  const a = req.action, lab = req._role === 'lab' || req._role === 'manager';
  if (a === 'lab5' && L8_RO[String(req.op || '')]) return;
  if (!(lab && (a === 'lab5' || a === 'labStep' || a === 'labStart' || a === 'lab4New' || a === 'labSet' || (a === 'labFile' && ['begin', 'del'].includes(req.op)) || (a === 'labDefs' && (req.op || 'get') !== 'get')))) return _al.apply(this, arguments);
  if (!out || out.ok === false || out.same || out.stale) return;
  const w = await l8Who(db, req), s = {}, put = (k, v) => { if (v !== undefined && v !== null && v !== '') s[k] = v; };
  put('op', tcut(req.op, 20)); put('st', tcut(req.st, 20));
  if (req.sid) { const st = await db.prepare('SELECT dname, idx FROM lab_step WHERE id=?').bind(String(req.sid)).first(); put('step', st ? st.dname : ''); put('stepNo', st ? st.idx + 1 : ''); }
  put('note', tcut(req.text || req.note || req.reason, 80)); put('uid', tcut(req.uid, 40)); put('dept', tcut(req.dept, 10)); put('box', tcut(req.box, 10)); put('file', a === 'labFile' ? tcut(req.name, 60) : '');
  if (req.x && req.x.name) put('name', tcut(req.x.name, 60)); if (req.order && typeof req.order === 'object') put('teeth', (req.order.teeth || []).length); if (req.wt) put('wt', tcut(req.wt, 10)); if (req.from !== undefined && req.from !== '') put('from', tcut(req.from, 4));
  const target = tcut(req.lid || req.id || req.fid || (out && out.id) || '', 60);
  await db.prepare('INSERT INTO audit (at,user,role,action,target,info,ip) VALUES (?,?,?,?,?,?,?)').bind(nowIso(), tcut(w.name, 60), req._role, tcut(a, 30), target, JSON.stringify(s).slice(0, 700), tcut(req._ip, 60)).run();
}; }
