/* ---- m33 (owner, 2026-11-16): (1) paper files: the «بیمار مشابه» answer names who was found (file no., last digits of mobile, entry date, what matched)
   so a namesake can be told apart; (2) manager: «حذف کامل پرونده» from the archive — the patient and every row tied to it go to a 30-day trash
   (m33_trash) and can be put back; implants taken from stock for that patient go back to stock (and out again on restore). Reached through m1Rep ops
   ptInfo / ptDel / ptTrash / ptRest (manager only). ---- */
{ const _s = arc6Save; arc6Save = async function (db, req, role) {
  const r = await _s.apply(this, arguments);
  try { if (r && r.ok === false && r.ack === 'dup' && Array.isArray(r.dup) && r.dup.length) {
    const a = (req && req.arc) || {}, nn = normN(a.name), ph = a6Ph(a.phone), ni = String(a.nid || '').replace(/[^\d]/g, '');
    const parts = [];
    for (const d of r.dup.slice(0, 5)) { const o = await getRow(db, d.id); if (!o) continue; const x = parse(o.data, {}) || {}, h = x.h || {};
      const p = a6Ph(h.phone), n2 = String(o.nid || h.nid || '').replace(/[^\d]/g, ''), why = [];
      if (nn && normN(o.name) === nn) why.push('نام'); if (ph.length === 10 && p === ph) why.push('موبایل'); if (ni.length >= 8 && n2 === ni) why.push('کد ملی');
      const f = d.f || h.file || h.pfile || '', day = String(o.createdAt || '').slice(0, 10);
      parts.push([o.name || d.name || '', f ? 'پرونده ' + f : 'بدون شماره پرونده', p ? 'موبایل …' + p.slice(-4) : 'بدون موبایل', n2 ? 'کد ملی …' + n2.slice(-3) : '', day ? 'ثبت ' + day : '', why.length ? 'یکسان: ' + why.join(' و ') : ''].filter(Boolean).join('، ')); }
    if (parts.length) r.error = 'A6DUP|' + parts.join(' ؛ '); } } catch (e) { console.error('m33 dup', e && e.message); }
  return r; }; }

let M33_READY = false;
async function m33Init(db) { if (M33_READY) return; await db.prepare('CREATE TABLE IF NOT EXISTS m33_trash (id TEXT PRIMARY KEY, plan TEXT, name TEXT, file TEXT, at TEXT, by TEXT, info TEXT, data TEXT)').run(); M33_READY = true; }
const M33_DAYS = 30;
const M33_SKIP = { m33_trash: 1, inv_moves: 1, audit: 1, kv: 1, plans: 1 };
/* every table with a «plan» column; lab rows by lab id; file chunks by file id; accounting documents of the patient's invoices */
function m33Cols(sql) { const a = String(sql || ''), i = a.indexOf('('), j = a.lastIndexOf(')'); if (i < 0 || j < i) return []; const body = a.slice(i + 1, j), out = []; let d = 0, cur = '';
  for (const ch of body) { if (ch === '(') d++; else if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = '' } else cur += ch } out.push(cur);
  return out.map(x => x.trim().replace(/^[`"\[]|[`"\]]$/g, '')).map(x => x.split(/[\s`"\]]+/)[0]).filter(n => n && !/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)$/i.test(n)); }
async function m33Tables(db, all) { const { results } = await db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all(); const T = {};
  for (const r of results || []) { if (!all && M33_SKIP[r.name]) continue; let cols = [];
    try { const c = await db.prepare('SELECT name FROM pragma_table_info(?)').bind(r.name).all(); cols = (c.results || []).map(x => x.name) } catch (e) { cols = [] }
    if (!cols.length) cols = m33Cols(r.sql); T[r.name] = cols; }
  return T; }
async function m33Collect(db, id) {
  const T = await m33Tables(db), out = { plans: [] }, q = async (t, w, v) => { if (!T[t] && t !== 'plans') return []; if (!v.length) return []; const R = [];
    for (let i = 0; i < v.length; i += 80) { const s = v.slice(i, i + 80); const { results } = await db.prepare(`SELECT * FROM ${t} WHERE ${w} IN (${s.map(() => '?').join(',')})`).bind(...s).all(); R.push(...(results || [])); } return R; };
  out.plans = await q('plans', 'id', [id]);
  for (const t of Object.keys(T)) if (T[t].includes('plan')) { const r = await q(t, 'plan', [id]); if (r.length) out[t] = r; }
  const labs = (out.labs || []).map(r => r.id);
  for (const t of Object.keys(T)) if (T[t].includes('lab') && !T[t].includes('plan') && t !== 'labs') { const r = await q(t, 'lab', labs); if (r.length) out[t] = r; }
  else if (T[t].includes('lab') && T[t].includes('plan') && labs.length) { const have = new Set((out[t] || []).map(x => x.id)); const r = (await q(t, 'lab', labs)).filter(x => !have.has(x.id)); if (r.length) out[t] = (out[t] || []).concat(r); }
  const fids = (out.lab_file || []).map(r => r.id); if (fids.length && T.lab_fchunk) { const r = await q('lab_fchunk', 'fid', fids); if (r.length) out.lab_fchunk = r; }
  const invs = (out.fin_inv || []).map(r => r.id); if (invs.length && T.fin_doc) { const { results } = await db.prepare(`SELECT * FROM fin_doc WHERE src='inv' AND ref IN (${invs.map(() => '?').join(',')})`).bind(...invs).all(); const docs = results || [];
    if (docs.length) { out.fin_doc = docs; const L = await q('fin_line', 'doc', docs.map(d => d.id)); if (L.length) out.fin_line = L; } }
  const kv = []; for (const k of ['a17:' + id]) { const v = await kvGet(db, k); if (v != null) kv.push({ k, v }); } if (kv.length) out._kv = kv;
  const { results: mv } = await db.prepare('SELECT item, SUM(delta) s FROM inv_moves WHERE ref=? GROUP BY item').bind(id).all();
  out._stock = (mv || []).filter(m => Number(m.s) < 0).map(m => ({ item: m.item, n: -Number(m.s) }));
  return out;
}
const M33_LB = { appts: 'نوبت', pays: 'پرداخت', refunds: 'بازپرداخت', tasks: 'کار منشی', labs: 'کار لابراتوار', files: 'فایل/تصویر', lab_file: 'فایل لابراتوار', fx_note: 'یادداشت', fin_inv: 'صورتحساب', rxlog: 'نسخه', xl_work: 'کار ثبت‌شده' };
function m33Info(S) { const n = {}; for (const t of Object.keys(S)) if (!t.startsWith('_') && t !== 'plans' && Array.isArray(S[t]) && S[t].length) n[t] = S[t].length;
  const pays = (S.pays || []).filter(p => p.st !== 'del').reduce((a, p) => a + (Number(p.amount) || 0), 0), stock = (S._stock || []).reduce((a, x) => a + x.n, 0);
  const txt = Object.keys(M33_LB).filter(t => n[t]).map(t => M33_LB[t] + ': ' + n[t]); if (stock) txt.push('فیکسچر برگشتی به انبار: ' + stock);
  return { n, pays, stock, txt }; }
async function m33Purge(db) { const cut = new Date(Date.now() - M33_DAYS * 864e5).toISOString(); await db.prepare('DELETE FROM m33_trash WHERE at < ?').bind(cut).run(); }
async function m33Op(db, req, role) {
  if (role !== 'manager') return { ok: false, error: 'حذف کامل پرونده فقط با مدیر است.' };
  await m33Init(db); const op = req.op, by = tcut(req.by, 60) || 'مدیر';
  if (op === 'ptTrash') { await m33Purge(db); const { results } = await db.prepare('SELECT id, plan, name, file, at, by, info FROM m33_trash ORDER BY at DESC LIMIT 300').all();
    return { ok: true, days: M33_DAYS, items: (results || []).map(r => Object.assign({ id: r.id, plan: r.plan, name: r.name, file: r.file, at: r.at, by: r.by }, { info: parse(r.info, {}) || {} })) }; }
  if (op === 'ptInfo' || op === 'ptDel') {
    const id = tcut(req.id, 80), o = id ? await getRow(db, id) : null; if (!o) return { ok: false, error: 'این پرونده پیدا نشد (شاید همین حالا حذف شده).' };
    const S = await m33Collect(db, id), I = m33Info(S), x = parse(o.data, {}) || {}, h = x.h || {}, file = tcut(h.file || h.pfile || '', 20);
    if (op === 'ptInfo') return { ok: true, name: o.name || '', file, info: I };
    const tid = 't' + uuid().slice(0, 12), now = nowIso(), ops = [db.prepare('INSERT INTO m33_trash (id, plan, name, file, at, by, info, data) VALUES (?,?,?,?,?,?,?,?)').bind(tid, id, o.name || '', file, now, by, JSON.stringify(I), JSON.stringify(S))];
    const del = (t, col, v) => { for (let i = 0; i < v.length; i += 80) { const s = v.slice(i, i + 80); ops.push(db.prepare(`DELETE FROM ${t} WHERE ${col} IN (${s.map(() => '?').join(',')})`).bind(...s)); } };
    for (const t of Object.keys(S)) { if (t.startsWith('_') || !Array.isArray(S[t]) || !S[t].length) continue;
      if (t === 'lab_fchunk') { del(t, 'fid', [...new Set(S[t].map(r => r.fid))]); continue }
      del(t, 'id', S[t].map(r => r.id)); }
    for (const k of (S._kv || [])) ops.push(db.prepare('DELETE FROM kv WHERE k=?').bind(k.k));
    for (const m of (S._stock || [])) ops.push(...invMoveOps(db, m.item, m.n, 'ret', by, 'حذف کامل پرونده — برگشت به انبار', id, o.name || '', {}));
    if ((S._stock || []).length) ops.push(invBump(db));
    ops.push(bump(db)); await db.batch(ops); await m33Purge(db);
    return { ok: true, trash: tid, name: o.name || '', info: I }; }
  if (op === 'ptRest') {
    const tid = tcut(req.tid, 40), t = await db.prepare('SELECT * FROM m33_trash WHERE id=?').bind(tid).first(); if (!t) return { ok: false, error: 'این مورد در پرونده‌های حذف‌شده نیست (شاید بیش از ' + M33_DAYS + ' روز گذشته).' };
    if (await getRow(db, t.plan)) return { ok: false, error: 'پرونده‌ای با همین شناسه هم‌اکنون در بایگانی هست.' };
    const S = parse(t.data, {}) || {}, T0 = await m33Tables(db, true), T = {}; for (const k of Object.keys(T0)) if (!M33_SKIP[k] || k === 'plans') T[k] = T0[k];
    const ops = [], skipped = [];
    for (const tb of Object.keys(S)) { if (tb.startsWith('_') || !Array.isArray(S[tb])) continue; const cols0 = T[tb]; if (!cols0) { if (S[tb].length) skipped.push(tb); continue }
      for (const r of S[tb]) { const cols = Object.keys(r).filter(c => cols0.includes(c)); if (!cols.length) continue;
        ops.push(db.prepare(`INSERT OR IGNORE INTO ${tb} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).bind(...cols.map(c => r[c]))); } }
    for (const k of (S._kv || [])) ops.push(kvSet(db, k.k, k.v));
    for (const m of (S._stock || [])) ops.push(...invMoveOps(db, m.item, -m.n, 'use', by, 'بازگردانی پرونده‌ی حذف‌شده', t.plan, t.name || '', {}));
    if ((S._stock || []).length) ops.push(invBump(db));
    ops.push(db.prepare('DELETE FROM m33_trash WHERE id=?').bind(tid), bump(db));
    for (let i = 0; i < ops.length; i += 400) await db.batch(ops.slice(i, i + 400));
    return { ok: true, id: t.plan, name: t.name || '', skipped }; }
  return { ok: false, error: 'عملیات نامعتبر.' };
}
{ const _m = m1Rep; m1Rep = async function (db, req, role) { if (req && /^pt(Info|Del|Trash|Rest)$/.test(String(req.op || ''))) return m33Op(db, req, role); return _m.apply(this, arguments); }; }
