async function listLabOrders(db, req) {
  await backfillLabAccounts(db);
  const v = String(req.view || 'all'), W = ['1=1'], B = [];
  const V = { all: '', active: "l.st IN ('recv','making')", renewed: "(l.st='redo' OR COALESCE(json_extract(l.data,'$.redo'),0)>0 OR COALESCE(json_extract(l.data,'$.renew'),0)>0 OR EXISTS (SELECT 1 FROM lab_ret r WHERE r.lab=l.id))", done: "l.st IN ('ready','done')", edited: "COALESCE(json_extract(l.data,'$.edits'),0)>0", fresh: "l.st IN ('new','redo')", cancel: "l.st='cancel'" };
  if (V[v]) W.push(V[v]);
  const q = tcut(String(req.q || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/^#/, '').trim(), 60);
  if (q) { if (/^\d+$/.test(q)) { W.push('(l.no=? OR l.name LIKE ?)'); B.push(Number(q), '%' + q + '%'); } else { W.push("(l.name LIKE ? OR json_extract(l.data,'$.doc') LIKE ? OR json_extract(l.data,'$.clinic') LIKE ?)"); B.push('%' + q + '%', '%' + q + '%', '%' + q + '%'); } }
  if (isDay(req.from)) { W.push('l.created>=?'); B.push(req.from + 'T00:00:00'); }
  if (isDay(req.to)) { W.push('l.created<?'); B.push(addDaysTo(req.to, 1) + 'T00:00:00'); }
  if (req.acct) { W.push("json_extract(l.data,'$.acct')=?"); B.push(String(req.acct)); }
  if (req.wt) { W.push("CAST(json_extract(l.data,'$.wtid') AS INTEGER)=?"); B.push(Number(req.wt)); }
  if (req.st && LAB_ST.includes(req.st)) { W.push('l.st=?'); B.push(req.st); }
  const lim = Math.min(200, Number(req.limit) || 100), off = Math.max(0, Number(req.page || 0)) * lim;
  const base = `FROM labs l LEFT JOIN plans p ON p.id=l.plan LEFT JOIN lab_inv i ON i.lab=l.id AND i.st<>'void' LEFT JOIN lab_acct a ON a.id=COALESCE(json_extract(l.data,'$.acct'),i.acct) WHERE ${W.join(' AND ')}`;
  let rows = (await db.prepare(`SELECT l.*, p.data AS pdata, i.id AS inv_id, i.no AS inv_no, i.total AS inv_total, a.id AS acct_id, a.name AS acct_name, (SELECT COUNT(*) FROM lab_file f WHERE f.lab=l.id AND f.del=0 AND f.done=1) AS nf ${base} ORDER BY l.created DESC LIMIT ? OFFSET ?`).bind(...B, lim, off).all()).results;
  const total = (await db.prepare(`SELECT COUNT(*) n ${base}`).bind(...B).first()).n;
  const ids = rows.map(r => r.id), st = {};
  if (ids.length) for (const s of (await db.prepare(`SELECT * FROM lab_step WHERE lab IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results) (st[s.lab] = st[s.lab] || []).push(s);
  let items = rows.map(r => buildLabOrderRow(r, st[r.id]));
  const r = { ok: true, items, total, page: Number(req.page || 0), lim };
  /* pk3: the notes addressed to the lab on the order cards */
  try { if (r && r.ok && Array.isArray(r.items) && r.items.length) await attachLabNotes(db, r.items); } catch (e) { console.error('pk3 l5List', e && e.message); }
  return r;
}
const addDaysTo = (day, n) => { const t = new Date(day + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
async function editLabOrder(db, req, me) {
  const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(req.lid || '')).first(); if (!l) return { ok: false, error: 'این سفارش پیدا نشد.' };
  const d = parse(l.data, {}) || {}, x = req.x || {}, ch = [], now = nowIso();
  const TK = v => /^([UL][RL][1-8]|[1-4][1-8])$/.test(v);
  const set = (k, v, lbl) => { if (v === undefined) return; const o = d[k] === undefined ? '' : d[k]; if (JSON.stringify(o) === JSON.stringify(v)) return; ch.push({ k, l: lbl, o: Array.isArray(o) ? o.join(' ') : String(o), n: Array.isArray(v) ? v.join(' ') : String(v) }); d[k] = v; };
  let name = l.name, due = l.due;
  if (x.name !== undefined) { const n = tcut(x.name, 80); if (n.length < 2) return { ok: false, error: 'نام بیمار را بنویسید.' }; if (n !== l.name) { ch.push({ k: 'name', l: 'نام بیمار', o: l.name, n }); name = n; } }
  if (x.due !== undefined) { if (!isDay(x.due)) return { ok: false, error: 'تاریخ تحویل را درست بنویسید.' }; if (x.due !== l.due) { ch.push({ k: 'due', l: 'تحویل', o: l.due, n: x.due }); due = x.due; } }
  if (x.acct !== undefined) { const a = x.acct ? await db.prepare('SELECT id,name FROM lab_acct WHERE id=?').bind(String(x.acct)).first() : null; if (x.acct && !a) return { ok: false, error: 'طرف حساب پیدا نشد.' }; set('acct', a ? a.id : '', 'طرف حساب'); if (a) d.acctName = a.name; }
  if (x.teeth !== undefined) { let t = (Array.isArray(x.teeth) ? x.teeth : []).map(v => tcut(v, 4)).filter(TK).slice(0, 32); const o = (d.teeth || []).length; if (t.slice().sort().join() === (d.teeth || []).slice().sort().join()) t = (d.teeth || []).slice(); set('teeth', t, 'دندان‌ها'); if (t.length !== o) d.cntChange = { from: o, to: t.length, at: now, by: tcut(me.name, 60), seen: 0 }; if (Array.isArray(d.pon)) d.pon = d.pon.filter(k => t.includes(k)); if (Array.isArray(d.parts) && d.parts.length) { d.parts.forEach(p => { p.teeth = (p.teeth || []).filter(k => t.includes(k)); }); t.filter(k => !d.parts.some(p => p.teeth.includes(k))).forEach(k => { const p = d.parts.find(q => q.teeth.some(z => z[0] === k[0])) || d.parts[d.parts.length - 1]; p.teeth.push(k); }); } }
  if (x.shade !== undefined) set('shade', tcut(x.shade, 20), 'رنگ');
  if (x.box !== undefined) set('box', tcut(parseLabAmount(x.box) ? String(parseLabAmount(x.box)) : '', 20), 'جعبه');
  if (x.note !== undefined) set('note', tcut(x.note, 1000), 'توضیح');
  if (x.doc !== undefined) set('doc', tcut(x.doc, 80), 'پزشک');
  if (x.prio !== undefined) set('prio', x.prio === 'urgent' ? 'urgent' : '', 'اولویت');
  if (x.wtid !== undefined && Number(x.wtid)) { const w = (await loadLabDefinitions(db)).wts.find(w => w.id === Number(x.wtid)); if (w && w.id !== Number(d.wtid)) { ch.push({ k: 'wt', l: 'نوع کار', o: d.wt || '', n: w.name }); d.wtid = w.id; d.wt = w.name; } }
  if (!ch.length) return { ok: true, same: true };
  d.edits = (Number(d.edits) || 0) + 1; d.editLog = (d.editLog || []).concat([{ at: now, by: tcut(me.name, 60), ch }]).slice(-30);
  const log = parse(l.log, []) || []; log.push({ st: '', at: now, by: tcut(me.name, 60), note: 'ویرایش سفارش: ' + ch.map(c => c.l + ' «' + (c.o || '—') + '» ← «' + (c.n || '—') + '»').join('، '), lab: 1 });
  await db.batch([db.prepare('UPDATE labs SET name=?, due=?, data=?, log=?, upd=? WHERE id=?').bind(name, due, JSON.stringify(d), JSON.stringify(log.slice(-80)), now, l.id), lbump(db), bump(db)]);
  const inv = await db.prepare(`SELECT id FROM lab_inv WHERE lab=? AND st='open'`).bind(l.id).first(); if (inv && ch.some(c => ['acct', 'teeth', 'wt'].includes(c.k))) await makeLabInvoice(db, l.id, me.name, (me.sup && ch.some(c => ['acct', 'wt'].includes(c.k))) ? true : 'keep');
  return { ok: true, ch };
}