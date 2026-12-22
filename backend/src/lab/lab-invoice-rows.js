/* ---------- lab6 (owner, 2026-11-03): Hani parity — orders list (filters, columns, row menu), workbench, دفتر معین with grouped invoices,
   delete / restore orders, multi-part orders (per jaw / tooth group) and changing a process midway ---------- */
let L6_OK = false;
async function initLabInvoiceTables(db) {
  if (L6_OK) return; await initLabWorkflowTables(db); await initLabAccountTables(db);
  for (const [t, c] of [['lab_step', 'part TEXT'], ['lab_step', 'dc INTEGER'], ['lab_inv', 'part TEXT'], ['lab_inv', 'fac TEXT'], ['lab_inv', 'mat INTEGER'], ['lab_inv', 'matinfo TEXT'], ['lab_inv', 'dpct REAL'], ['lab_inv', 'kind TEXT'], ['lab_pay', 'type TEXT'], ['lab_pay', 'chq TEXT'], ['lab_pay', 'chqday TEXT'], ['lab_pay', 'fac TEXT']]) { try { await db.prepare(`ALTER TABLE ${t} ADD COLUMN ${c}`).run(); } catch (e) { } }
  await db.batch([db.prepare('CREATE TABLE IF NOT EXISTS lab_fac (id TEXT PRIMARY KEY, no INTEGER, acct TEXT, title TEXT, day TEXT, at TEXT, sum INTEGER, disc INTEGER, total INTEGER, st TEXT, note TEXT, by TEXT, del INTEGER DEFAULT 0)'),
    db.prepare('CREATE INDEX IF NOT EXISTS lab_inv_fac ON lab_inv (fac)'), db.prepare('CREATE INDEX IF NOT EXISTS lab_fac_acct ON lab_fac (acct)')]);
  L6_OK = true;
}
const toShortTextList = (x, n) => (Array.isArray(x) ? x : (x === undefined || x === null || x === '' ? [] : [x])).map(v => tcut(String(v), 80)).filter(Boolean).slice(0, n || 60);
const normalizeLabQuery = s => tcut(String(s || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/^#/, '').trim(), 60);
const cleanToothTextMap = x => { const o = {}; if (x && typeof x === 'object') for (const k of Object.keys(x).slice(0, 32)) { if (/^([UL][RL][1-8])$/.test(k) && tcut(x[k], 60)) o[k] = tcut(x[k], 60); } return o; };
const isToothCode = v => /^([UL][RL][1-8])$/.test(v);
const appendLabLogEntry = (l, e) => { const g = parse(l.log, []) || []; g.push(Object.assign({ st: '', at: nowIso(), lab: 1 }, e)); return JSON.stringify(g.slice(-80)); };
/* moein rows (lab_inv): one per order, or one per part */
/* M1 / O2 / A1 / M3: moein rows follow the order's shape; a shape change never bills the same teeth twice; 'keep' re-price keeps the agreed unit price */
async function makeLabInvoiceRows(db, l, d, by, force) {
  const S = await loadLabSettings(db), A = await listLabAccounts(db), acct = await resolveLabAccount(db, l, d, S, A);
  if (!acct) return { ok: false, error: 'اول «طرف حساب» این سفارش را در «ویرایش سفارش» تعیین کنید.' };
  const isP = Array.isArray(d.parts) && d.parts.length > 0, parts = isP ? d.parts : [{ p: '', teeth: d.teeth || [], wtid: d.wtid, label: '' }];
  const rows = (await db.prepare(`SELECT * FROM lab_inv WHERE lab=? AND st<>'void' AND COALESCE(kind,'')=''`).bind(l.id).all()).results, ops = [], now = nowIso(); let first = null;
  const other = rows.filter(r => isP ? !r.part : !!r.part), allP = (d.partsOld || []).concat(d.parts || []), billed = new Set();
  for (const r of other) { if (!r.fac) { ops.push(db.prepare(`UPDATE lab_inv SET st='void', upd=? WHERE id=?`).bind(now, r.id)); continue; }
    (r.part ? ((allP.filter(p => p.p === r.part).pop() || {}).teeth || []) : (d.teeth || [])).forEach(k => billed.add(k)); }
  for (const p of parts) {
    const ex = rows.find(r => !other.includes(r) && (r.part || '') === (p.p || '')); if (ex && (!force || ex.fac)) { first = first || ex.id; continue; }
    const tt = (p.teeth || []).filter(k => !billed.has(k)); if (!ex && billed.size && !tt.length) continue;
    const pr = await priceLabOrder(db, l, Object.assign({}, d, { teeth: tt, wtid: p.wtid || d.wtid }), acct, A); if (p.label) pr.lines.forEach(x => { x.t += ' — ' + p.label; });
    if (ex && force === 'keep') { const ln = parse(ex.lines, []) || []; if (ln[0] && pr.lines[0]) { pr.lines[0].p = Number(ln[0].p) || 0; pr.lines[0].amt = Math.round(pr.lines[0].p * pr.lines[0].q + Number(pr.lines[0].b || 0)); } else if (ln.length && !pr.lines.length) pr.lines = ln; }
    const mat = ex ? Number(ex.mat) || 0 : 0, dpct = ex ? Number(ex.dpct) || 0 : 0, sum = pr.lines.reduce((s, x) => s + x.amt, 0) + mat, disc = Math.round(sum * dpct / 100), vat = Math.round((sum - disc) * (Number(S.vat) || 0) / 100);
    if (ex) { ops.push(db.prepare('UPDATE lab_inv SET acct=?, lines=?, sum=?, disc=?, vat=?, total=?, note=?, upd=? WHERE id=?').bind(acct, JSON.stringify(pr.lines), sum, disc, vat, sum - disc + vat, pr.note || ex.note || '', now, ex.id)); first = first || ex.id; }
    else { const id = uuid(); first = first || id; ops.push(db.prepare(`INSERT INTO lab_inv (id,no,lab,acct,at,day,lines,sum,disc,vat,total,st,note,by,upd,part,mat,dpct) VALUES (?,(SELECT COALESCE(MAX(no),0)+1 FROM lab_inv),?,?,?,?,?,?,0,?,?,'open',?,?,?,?,0,0)`).bind(id, l.id, acct, now, tehranDay(), JSON.stringify(pr.lines), sum, vat, sum + vat, pr.note || '', tcut(by, 60) || 'لابراتوار', now, p.p || null)); }
  }
  if (ops.length) await db.batch(ops);
  return { ok: true, id: first };
}