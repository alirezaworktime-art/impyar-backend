/* -- win-back: patients who drifted away -- */
async function listWinbackPatients(db) {
  const td = tehranDay(), now = nowIso(), y1 = new Date(Date.now() - 365 * 864e5).toISOString(), d30 = new Date(Date.now() - 30 * 864e5).toISOString();
  const [pl, rc, sn] = await db.batch([
    db.prepare(`SELECT id, name, status, queue, data, lost, doneAt, updatedAt, surgN, pros FROM plans WHERE ? <> '' AND (queue IN ('undecided','lost') OR (status IN ('confirmed','modified') AND (queue IS NULL OR queue IN ('','done')) AND COALESCE(surgN,0)=0) OR (pros IS NOT NULL AND pros<>''))`).bind(y1),
    db.prepare(`SELECT t.plan, t.name, t.phone, t.due FROM tasks t WHERE t.kind='recall' AND t.done=0 AND t.due < ?`).bind(addDays(-14)),
    db.prepare(`SELECT plan, kind, until FROM wb WHERE until > ?`).bind(now)]);
  const skip = new Set(sn.results.map(x => x.plan + '|' + x.kind)), out = [], BUSY = await listPatientsWithOpenWork(db, td);
  const add = (kind, o, since, info, phone) => { if (!skip.has(o.id + '|' + kind)) out.push({ kind, id: o.id, name: o.name || '', phone: phone || '', since: since || '', info: info || '' }); };
  for (const o of pl.results) {
    const h = (parse(o.data, {}).h) || {};
    if (o.queue === 'undecided' || o.queue === 'lost') { const l = parse(o.lost, {}) || {}; add('lost', o, l.at || o.updatedAt, l.cr || l.r || '', h.phone); continue; }
    const pr = parse(o.pros, null);
    if (pr && pr.stage === 'pause') { if (pr.pause && pr.pause.stop) add('pros', o, pr.pause.stop, 'pause', h.phone); continue; }
    if (pr && pr.stage === 'fail') continue;
    if (pr && pr.stage && pr.stage !== 'done' && BUSY.has(o.id)) continue;
    if (pr && pr.stage && pr.stage !== 'done') { const at = pr.at || '', late = pr.stage === 'heal' ? (pr.ready && pr.ready < addDays(-30)) : (at && at < new Date(Date.now() - 45 * 864e5).toISOString()); if (late) add('pros', o, pr.stage === 'heal' ? pr.ready : at, pr.stage, h.phone); continue; }
    if ((o.status === 'confirmed' || o.status === 'modified') && !Number(o.surgN) && (o.doneAt || o.updatedAt) < d30) add('nosurg', o, o.doneAt || o.updatedAt, '', h.phone);
  }
  for (const t of rc.results) if (!skip.has(t.plan + '|recall')) out.push({ kind: 'recall', id: t.plan, name: t.name || '', phone: t.phone || '', since: t.due, info: '' });
  out.sort((a, b) => String(b.since).localeCompare(String(a.since)));
  const r = { ok: true, items: out.slice(0, 5000), total: out.length, today: td };
  /* m18 (3): patients whose booking task was closed with «بیمار نمی‌آید» and who got no task or appointment since */
  try { if (r && r.ok && Array.isArray(r.items)) {
    const rows = (await db.prepare(`SELECT t.plan, t.name, t.phone, t.kind, t.info, t.doneAt, t.note FROM tasks t JOIN plans p ON p.id=t.plan WHERE t.done=1 AND t.note LIKE ? AND COALESCE(p.queue,'')<>'lost' AND NOT EXISTS (SELECT 1 FROM tasks x WHERE x.plan=t.plan AND x.created>t.doneAt) AND NOT EXISTS (SELECT 1 FROM appts a WHERE a.plan=t.plan AND a.created>t.doneAt) ORDER BY t.doneAt DESC`).bind(M18_NO + '%').all()).results;
    const sn = (await db.prepare('SELECT plan, kind FROM wb WHERE until > ?').bind(nowIso()).all()).results, skip = new Set(sn.map(x => x.plan + '|' + x.kind)), have = new Set(r.items.map(x => x.id));
    for (const t of rows) { const kind = (t.kind === 'book' || t.kind === 'reno') && t.info !== 'reimp' && t.info !== 'cont' ? 'nosurg' : 'pros'; /* re-implant / unfinished surgery: the patient was operated, not «جراحی نکرده» */ if (have.has(t.plan) || skip.has(t.plan + '|' + kind)) continue; have.add(t.plan);
      r.items.push({ kind, id: t.plan, name: t.name || '', phone: t.phone || '', since: t.doneAt || '', info: String(t.note || '').slice(M18_NO.length) }); }
    r.items.sort((a, b) => String(b.since).localeCompare(String(a.since))); r.total = Math.max(Number(r.total) || 0, r.items.length); } } catch (e) { }
  /* m54a: closed files leave the list; prosthesis tasks 30+ days late are listed */
  try { if (r && r.ok && Array.isArray(r.items)) { const S = new Set(await loadClosedFileList(db)), have = new Set(r.items.map(x => x.id));
    const sn = new Set((await db.prepare('SELECT plan, kind FROM wb WHERE until > ?').bind(nowIso()).all()).results.map(x => x.plan + '|' + x.kind));
    const late = (await db.prepare(`SELECT t.plan, t.name, t.phone, MIN(t.due) due, t.kind FROM tasks t JOIN plans p ON p.id=t.plan WHERE t.done=0 AND t.kind IN ('impr','uncover') AND t.due<? AND COALESCE(p.queue,'') NOT IN ('lost','surgery','surgpart') GROUP BY t.plan`).bind(addDays(-30)).all()).results;
    for (const t of late) { if (have.has(t.plan) || sn.has(t.plan + '|pros')) continue; r.items.push({ kind: 'pros', id: t.plan, name: t.name || '', phone: t.phone || '', since: t.due, info: 'heal' }); }
    r.items = r.items.filter(x => !S.has(x.id)); r.items.sort((a, b) => String(b.since).localeCompare(String(a.since))); r.total = r.items.length; } } catch (e) { console.error('m54a winback', e && e.message); }
  return r;
}
async function snoozeWinbackPatient(db, req) {
  const kind = ['lost', 'nosurg', 'recall', 'pros'].includes(req.kind) ? req.kind : ''; if (!kind) return { ok: false, error: 'نوع نامعتبر' };
  const days = Math.max(1, Math.min(3650, Number(req.days) || 30)), until = new Date(Date.now() + days * 864e5).toISOString();
  await db.prepare('INSERT OR REPLACE INTO wb (id,plan,kind,until,note,by,at) VALUES (?,?,?,?,?,?,?)').bind(tcut(req.id, 60) + '|' + kind, tcut(req.id, 60), kind, until, tcut(req.note, 300), tcut(req.by, 60), nowIso()).run();
  return { ok: true };
}