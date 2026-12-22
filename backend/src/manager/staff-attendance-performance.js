/* -- attendance (personal accounts only, from the clinic internet) -- */
async function loadAttendanceIps(db) { return parse(await kvGet(db, 'attIps'), []) || []; }
async function getMyAttendance(db, req) {
  const ips = await loadAttendanceIps(db), mine = ipKey(req._ip || ''), inside = !ips.length ? false : ips.some(x => x.k === mine);
  if (!req._user) return { ok: true, personal: false, inside, set: ips.length > 0 };
  const { results } = await db.prepare('SELECT * FROM att WHERE uid=? AND day=? ORDER BY inAt').bind(req._user.id, tehranDay()).all();
  return { ok: true, personal: true, inside, set: ips.length > 0, rows: results };
}
async function markAttendance(db, req) {
  if (!req._user) return { ok: false, error: 'برای ثبت ورود و خروج باید با حساب شخصی وارد شوید.' };
  const ips = await loadAttendanceIps(db); if (!ips.some(x => x.k === ipKey(req._ip || ''))) return { ok: false, error: 'ثبت ورود و خروج فقط با اینترنت (وای‌فای) خود کلینیک ممکن است.' };
  const day = tehranDay(), now = nowIso(), open = await db.prepare(`SELECT * FROM att WHERE uid=? AND day=? AND (outAt IS NULL OR outAt='') ORDER BY inAt DESC`).bind(req._user.id, day).first();
  if (req.type === 'in') { if (open) return { ok: false, error: 'ورود امروز شما قبلاً ثبت شده است.' }; await db.prepare('INSERT INTO att (id,uid,name,role,day,inAt,outAt,inIp,outIp) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(), req._user.id, req._user.name, req._role, day, now, '', tcut(req._ip, 60), '').run(); }
  else { if (!open) return { ok: false, error: 'ورودی باز برای امروز ثبت نشده است.' }; await db.prepare('UPDATE att SET outAt=?, outIp=? WHERE id=?').bind(now, tcut(req._ip, 60), open.id).run(); }
  return { ok: true };
}
async function manageAttendanceIps(db, req) {
  let ips = await loadAttendanceIps(db);
  if (req.op === 'add') { const k = ipKey(req._ip || ''); if (!k || k === 'x') return { ok: false, error: 'آدرس اینترنت این دستگاه پیدا نشد.' }; if (!ips.some(x => x.k === k)) ips.push({ k, label: tcut(req.label, 60) || 'اینترنت کلینیک', at: nowIso() }); }
  if (req.op === 'del') ips = ips.filter(x => x.k !== String(req.k || ''));
  if (req.op) await kvSet(db, 'attIps', JSON.stringify(ips.slice(0, 20))).run();
  return { ok: true, ips, mine: ipKey(req._ip || '') };
}
async function getAttendanceReport(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay();
  const { results } = await db.prepare('SELECT uid, name, role, day, inAt, outAt FROM att WHERE day>=? AND day<=? ORDER BY day, inAt').bind(from, to).all();
  return { ok: true, rows: results, from, to };
}
const ROLE_FA = { doctor: 'پزشک', consultant: 'مشاور', staff: 'پذیرش', surgery: 'دستیار جراحی', lab: 'لابراتوار', inventory: 'انبار', manager: 'مدیر' };
/* -- performance per person (from the change log) and per doctor (from plans) -- */
async function getStaffPerformance(db, req) {
  const from = isDay(req.from) ? req.from : addDays(-30), to = isDay(req.to) ? req.to : tehranDay(), a = tehStart(from), b = tehStart(addDays(1, to));
  const [au, pl, ap] = await db.batch([
    db.prepare(`SELECT user, role, action, info FROM audit WHERE at>=? AND at<?`).bind(a, b),
    db.prepare(`SELECT status, total, data, createdAt FROM plans WHERE createdAt>=? AND createdAt<?`).bind(a, b),
    db.prepare(`SELECT by, st FROM appts WHERE day>=? AND day<=? AND st IN ('done','noshow','set')`).bind(from, to)]);
  const P = {};
  for (const r of au.results) { const k = r.user || ('رمز مشترک ' + (ROLE_FA[r.role] || r.role)), x = P[k] = P[k] || { name: k, role: r.role, n: 0, acts: {}, pay: 0 }; x.n++; x.acts[r.action] = (x.acts[r.action] || 0) + 1; if (r.action === 'payAdd') { const s = parse(r.info, {}); x.pay += Number(s.pay && s.pay.amount) || 0; } }
  for (const r of ap.results) { const k = r.by || ''; if (!k || !P[k]) continue; const x = P[k]; x.ap = x.ap || { done: 0, noshow: 0 }; if (r.st === 'done') x.ap.done++; if (r.st === 'noshow') x.ap.noshow++; }
  const D = {};
  for (const o of pl.results) { const doc = ((parse(o.data, {}).h) || {}).doc || 'نامشخص', x = D[doc] = D[doc] || { doc, plans: 0, conf: 0, value: 0 }; x.plans++; if (o.status === 'confirmed' || o.status === 'modified') { x.conf++; x.value += Number(o.total) || 0; } }
  return { ok: true, from, to, people: Object.values(P).sort((x, y) => y.n - x.n), docs: Object.values(D).sort((x, y) => y.plans - x.plans) };
}