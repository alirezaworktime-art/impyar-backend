async function list(db, role) {
  /* perf2 */ const k0 = ((await kvGet(db, 'qver')) || '') + '|' + JSON.stringify(await db.prepare('SELECT COUNT(*) n, MAX(updatedAt) u FROM plans').first());
  if (!(PERF2_LIST.r && PERF2_LIST.k === k0 && Date.now() - PERF2_LIST.t < 30000)) PERF2_LIST = { k: k0, t: Date.now(), r: (await db.prepare(`SELECT ${COLS.filter(c => c !== 'data' && c !== 'surg').join(',')}, CASE WHEN json_valid(data) THEN COALESCE(json_extract(data,'$.h.file'), json_extract(data,'$.h.pfile')) END fno, CASE WHEN json_valid(data) THEN json_extract(data,'$.h.arc') END arc, CASE WHEN json_valid(pros) THEN json_extract(pros,'$.stage') END pst FROM plans ORDER BY updatedAt DESC`).all()).results };
  const results = PERF2_LIST.r.map(r => Object.assign({}, r)); /* fx1 */
  if (role === 'surgery') results.forEach(r => { r.total = 0; });
  if (role === 'manager') results.forEach(r => { r.nid = ''; });
  return { ok: true, items: results };
}
const PDF_ROLES = { staff: 1, doctor: 1, consultant: 1, surgery: 1, manager: 1, accountant: 1 };
async function pdfFull(db, id, role) {
  if (!PDF_ROLES[role]) return { ok: false, error: 'این کار با این ورود ممکن نیست.' };
  const r = await get(db, id, role);
  if (r.ok && r.data && (role === 'surgery' || role === 'doctor')) r.data = hideMoney(r.data, role, true);
  if (r.ok) { r.tok = ''; r.link = false; r.sign = ''; if (role === 'surgery' || role === 'doctor') { r.pays = []; r.total = 0; r.refunds = []; r.nofin = 1; } }
  return r;
}
async function get(db, id, role) {
  const r = await readPlanDetails(db, id);
  if (r.ok && role === 'surgery') { r.pays = []; r.refunds = []; r.tok = ''; r.sign = ''; r.link = false; r.total = 0; }
  if (r.ok && role === 'doctor') { r.pays = []; r.refunds = []; r.tok = ''; r.link = false; }
  if (r.ok && (role === 'surgery' || role === 'doctor') && r.data) r.data = hideMoney(r.data, role);
  if (r.ok && (role === 'surgery' || role === 'doctor') && r.data && r.data.arc && Array.isArray(r.data.arc.visits)) r.data.arc.visits = r.data.arc.visits.map(v => Object.assign({}, v, { cost: 0, paid: 0 })); /* fx2 */
  if (r.ok && role === 'manager') { if (r.data && r.data.h) { r.data.h.phone = ''; r.data.h.nid = ''; } (r.appts || []).forEach(a => { a.phone = ''; }); r.tok = ''; r.link = false; }
  return r;
}
async function readPlanDetails(db, id) {
  const o = await getRow(db, id);
  if (!o) return { ok: false, error: 'این فرم پیدا نشد.' };
  const [t, py, lb, ap] = await db.batch([db.prepare('SELECT id, kind, due, done, doneAt, note, info FROM tasks WHERE plan=? ORDER BY due').bind(o.id),
    db.prepare('SELECT * FROM pays WHERE plan=? ORDER BY at').bind(o.id), db.prepare('SELECT * FROM labs WHERE plan=? ORDER BY created').bind(o.id),
    db.prepare('SELECT * FROM appts WHERE plan=? ORDER BY day, time').bind(o.id)]);
  const fl = await db.prepare('SELECT id, kind, name, mime, size, thumb, note, at, by FROM files WHERE plan=? AND del=0 ORDER BY at').bind(o.id).all();
  const rf = await db.prepare('SELECT * FROM refunds WHERE plan=? ORDER BY at').bind(o.id).all();
  await initPatientNotesTable(db); const fxn = await listPatientNotes(db, o.id), fxs = currentNoteStage(o, t.results); /* fx1 */
  return { ok: true, id: o.id, notes: fxn, ntStage: fxs, refunds: rf.results, data: parse(o.data, {}), status: o.status, jalali: o.jalali, emailStatus: o.emailStatus, emailError: o.emailError, pdfName: o.fileName, edits: Number(o.edits) || 0,
    surg: parse(o.surg, null), surgN: Number(o.surgN) || 0, settle: o.settle || '', queue: o.queue || '', photo: o.photo || '',
    createdAt: o.createdAt || '', updatedAt: o.updatedAt || '', queuedAt: o.queuedAt || '', surgAt: o.surgAt || '', doneAt: o.doneAt || '', total: Number(o.total) || 0, files: fl.results, tasks: t.results,
    pays: py.results, labs: lb.results.map(l => Object.assign({}, l, { data: parse(l.data, {}), log: parse(l.log, []) })), appts: ap.results,
    pros: parse(o.pros, null), lost: parse(o.lost, null), link: !!o.tok, tok: o.tok || '', sign: o.sign || '' };
}