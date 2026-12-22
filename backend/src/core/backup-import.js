async function backupAll(db) {
  const q = sql => db.prepare(sql).all().then(r => r.results);
  const [plans, kv, items, moves, tasks, pays, labs, appts] = await Promise.all([q('SELECT * FROM plans'), q("SELECT k, v, t FROM kv WHERE k NOT LIKE 'sid:%'"), q('SELECT * FROM inv_items'), q('SELECT * FROM inv_moves'), q('SELECT * FROM tasks'), q('SELECT * FROM pays'), q('SELECT * FROM labs'), q('SELECT * FROM appts')]);
  const [exp, cash, att, rxlog, wb, refunds, users, intake, events] = await Promise.all(['exp', 'cash', 'att', 'rxlog', 'wb', 'refunds', 'users', 'intake', 'events'].map(t => q('SELECT * FROM ' + t))); const FX5F = await loadBackupFilesPart(db, '', FX5_FILE_BUDGET), files = FX5F.rows; const audit = await q('SELECT * FROM audit').catch(() => []);
  const L2T = {}; for (const t of ['lab_dept', 'lab_proc', 'lab_wt', 'lab_step', 'lab_ret', 'lab_file']) { try { L2T[t] = await q('SELECT * FROM ' + t); } catch (e) { L2T[t] = []; } }
  await finInit(db); const FINT = {}; for (const t of Object.keys(FIN_TB)) FINT[t] = await q('SELECT * FROM ' + t);
  const INV2T = {}; for (const t of ['inv_sup', 'inv_cnt', 'inv_budget', 'inv_po', 'inv_po_line', 'lab_acct', 'lab_plist', 'lab_box', 'lab_inv', 'lab_pay', 'inv_asset', 'inv_asset_log', 'inv_kit', 'inv_kitlog', 'inv_loan', 'inv_cset', 'xl_work', 'fx_note', 'oc_clinic', 'oc_work', 'oc_pay', 'oc_pat', 'oc_ses', 'oc_pros', 'lab_ev']) { try { if (t.startsWith('oc_')) await initOtherClinicPatientTables(db); if (t === 'fx_note') await initPatientNotesTable(db); if (t.startsWith('oc_')) await initOtherClinicTables(db); if (t === 'lab_ev' || t === 'lab_acct') await initLabEventTables(db); INV2T[t] = await q('SELECT * FROM ' + t); } catch (e) { INV2T[t] = []; } } /* sec8 AR1 */
  let code = null;
  if (typeof CODE !== 'undefined') {
    const f = Object.assign({}, CODE.files), bin = {};
    if (typeof ASSETS !== 'undefined') {
      f['site/index.html'] = ASSETS['/'].d;
      for (const k of Object.keys(ASSETS)) if (ASSETS[k].b) bin['site' + k] = ASSETS[k].d; else if (k !== '/' && k !== '/index.html') f['site' + k + (k.includes('.') ? '' : '.html')] = ASSETS[k].d;
      // a ready-to-paste server file for a new Cloudflare account (site + API; import key empty; no backup key)
      f['worker_core.js'] = '/* implant-plan API + site — Cloudflare Worker (D1 binding: DB) */\n' + (CODE.files['src/hashes.js'] || '') + "const IMPORT_KEY='';\nconst SENDER='user@example.com';\n" + (CODE.files['src/defaults.js'] || '') + 'const ASSETS=' + JSON.stringify(ASSETS) + ';\n' + (CODE.files['src/main.js'] || '');
    }
    code = { files: f, bin };
  }
  const r = { ok: true, at: nowIso(), app: 'implant-plan', tables: Object.assign({ plans, kv, inv_items: items, inv_moves: moves, tasks, pays, labs, appts, exp, cash, att, rxlog, wb, refunds, users, files, intake, events, audit }, FINT, INV2T, L2T), filesNext: FX5F.next, code };
  /* oc3: the oc_plan table goes with the backup */
  try { await initOtherClinicPlanTable(db); r.tables.oc_plan = (await db.prepare('SELECT * FROM oc_plan').all()).results; } catch (e) { r.tables.oc_plan = []; }
  /* lf1: the lab-feedback tables lf_case / lf_img go with the backup */
  try { await initLabFeedbackTables(db); if (r && r.tables) { r.tables.lf_case = (await db.prepare('SELECT * FROM lf_case').all()).results; r.tables.lf_img = (await db.prepare('SELECT * FROM lf_img').all()).results; } } catch (e) { }
  return r;
}
/* lf1: the import (nightly copy to Cloudflare) stores lf_case / lf_img and passes the rest on */
async function importAll(db, req) {
  if (Array.isArray(req.count)) return importAllOcPlan(db, req);
  const T = req.tables || {}, W = Array.isArray(req.wipe) ? req.wipe : [], C = { lf_case: ['id', 'no', 'st', 'at', 'upd', 'data'], lf_img: ['id', 'cs', 'at', 'd'] };
  const mine = Object.keys(C).filter(t => Array.isArray(T[t]) || W.includes(t));
  if (mine.length) { await initLabFeedbackTables(db); const ops = [];
    for (const t of mine) { if (W.includes(t)) ops.push(db.prepare('DELETE FROM ' + t)); for (const o of (Array.isArray(T[t]) ? T[t] : [])) if (o && o.id) ops.push(db.prepare(`INSERT OR REPLACE INTO ${t} (${C[t].join(',')}) VALUES (${C[t].map(() => '?').join(',')})`).bind(...C[t].map(k => o[k] === undefined ? null : o[k]))); }
    for (let i = 0; i < ops.length; i += 50) await db.batch(ops.slice(i, i + 50)); }
  const rest = Object.assign({}, req, { tables: Object.fromEntries(Object.entries(T).filter(([t]) => !C[t])), wipe: W.filter(t => !C[t]) });
  if (mine.length && !Object.keys(rest.tables).length && !rest.wipe.length && !Array.isArray(req.items) && !req.settings) return { ok: true, n: 0 };
  return importAllOcPlan(db, rest);
}
/* ex1 d2: the nightly copy sends oc_plan (other clinics' treatment plans) — stored after the import (also after a row-count check); only called by importAll */
async function importAllOcPlan(db, req) {
  const T = req.tables || {}; const rows = Array.isArray(T.oc_plan) ? T.oc_plan : null; const wipe = Array.isArray(req.wipe) && req.wipe.includes('oc_plan');
  const r = await importAllCore(db, req);
  if (r && r.ok && (rows || wipe)) { try { const C = ['id', 'clinic', 'pat', 's', 'note', 'at', 'by', 'upd', 'st']; const ops = []; if (wipe) ops.push(db.prepare('DELETE FROM oc_plan'));
    (rows || []).filter(x => x && x.id).forEach(x => ops.push(db.prepare(`INSERT OR REPLACE INTO oc_plan (${C.join(',')}) VALUES (${C.map(() => '?').join(',')})`).bind(...C.map(c => x[c] === undefined ? null : x[c]))));
    if (ops.length) await db.batch(ops); } catch (e) { console.error('ex1 oc_plan import', e && e.message); } }
  return r;
}
/* ex1 d: backup copy check (row counts, nothing written), then the original importAll body; only called by importAllOcPlan */
async function importAllCore(db, req) {
  if (Array.isArray(req.count)) { const out = {}; for (const t of req.count.slice(0, 120)) { if (!/^[a-z_]{2,40}$/.test(String(t))) continue; try { const r = await db.prepare(`SELECT count(*) AS n FROM ${t}`).first(); out[t] = Number(r && r.n) || 0; } catch (e) { out[t] = null; } } return { ok: true, counts: out }; }
  PW_CACHE.clear(); Q_CACHE.clear(); S_CACHE.r = null;
  await initOtherClinicTables(db); const WIPE = { oc_pat: 1, oc_ses: 1, oc_pros: 1, lab_ev: 1, oc_clinic: 1, oc_work: 1, oc_pay: 1, audit: 1, plans: 1, tasks: 1, pays: 1, labs: 1, appts: 1, inv_items: 1, inv_moves: 1, inv_sup: 1, inv_cnt: 1, inv_budget: 1, inv_po: 1, inv_po_line: 1, exp: 1, cash: 1, att: 1, rxlog: 1, wb: 1, refunds: 1, users: 1, files: 1, intake: 1, events: 1, lab_dept: 1, lab_proc: 1, lab_wt: 1, lab_step: 1, lab_ret: 1, lab_file: 1, lab_acct: 1, lab_plist: 1, lab_box: 1, lab_inv: 1, lab_pay: 1, inv_asset: 1, inv_asset_log: 1, inv_kit: 1, inv_kitlog: 1, inv_loan: 1, inv_cset: 1, xl_work: 1, fx_note: 1, fin_acc: 1, fin_doc: 1, fin_line: 1, fin_svc: 1, fin_payee: 1, fin_fee: 1, fin_inv: 1, fin_bank: 1, fin_chqo: 1, fin_emp: 1, fin_payroll: 1, fin_budget: 1, fin_cost: 1 };
  await finInit(db); try { await initLabAccountTables(db); await initLabEventTables(db); await initConsignmentAssetTables(db); await initExcelTables(db); await initPatientNotesTable(db); } catch (e) { } /* sec8 AR1 + fx1 */
  const wipe = (Array.isArray(req.wipe) ? req.wipe : []).filter(t => typeof t === 'string' && Object.prototype.hasOwnProperty.call(WIPE, t));
  if (wipe.length) await db.batch(wipe.map(t => db.prepare(`DELETE FROM ${t}`)));
  const items = Array.isArray(req.items) ? req.items : (Array.isArray((req.tables || {}).plans) ? req.tables.plans : []);
  const ops = items.filter(o => o && o.id).map(o => putRow(db, o));
  if (req.settings) ops.push(kvSet(db, 'settings', JSON.stringify(req.settings)));
  // full restore from a daily backup: kv (settings, extra passwords) and the inventory tables
  const T = req.tables || {};
  (Array.isArray(T.kv) ? T.kv : []).filter(r => r && r.k && !String(r.k).startsWith('sid:')).forEach(r => ops.push(db.prepare('INSERT OR REPLACE INTO kv (k,v,t) VALUES (?,?,?)').bind(String(r.k), String(r.v ?? ''), Number(r.t) || Date.now())));
  const ICOL = ['id', 'k', 'kind', 'b', 'sys', 'd', 'l', 'name', 'unit', 'min', 'qty', 'upd', 'act', 'avg', 'val', 'cq', 'csup'], MCOL = ['id', 'item', 'delta', 'qty', 'type', 'at', 'by', 'note', 'ref', 'refName', 'sup', 'inv', 'price', 'cost', 'val', 'day', 'cid', 'po', 'cu', 'consign', 'who'];
  const ins = (tb, cols, r) => db.prepare(`INSERT OR REPLACE INTO ${tb} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).bind(...cols.map(c => r[c] === undefined ? null : r[c]));
  (Array.isArray(T.inv_items) ? T.inv_items : []).filter(r => r && r.id).forEach(r => ops.push(ins('inv_items', ICOL, r)));
  (Array.isArray(T.inv_moves) ? T.inv_moves : []).filter(r => r && r.id).forEach(r => ops.push(ins('inv_moves', MCOL, r)));
  (Array.isArray(T.tasks) ? T.tasks : []).filter(r => r && r.id).forEach(r => ops.push(ins('tasks', ['id', 'plan', 'name', 'phone', 'kind', 'due', 'done', 'doneAt', 'note', 'by', 'created', 'info'], r)));
  items.filter(o => o && o.id).forEach(o => { const ex = ['photo', 'pros', 'sign', 'tok', 'snap', 'lost', 'pref'].filter(c => o[c] !== undefined && o[c] !== null && o[c] !== '');
    if (ex.length) ops.push(db.prepare(`UPDATE plans SET ${ex.map(c => c + '=?').join(', ')} WHERE id=?`).bind(...ex.map(c => String(o[c])), o.id)); });
  const TB = { pays: ['id', 'plan', 'name', 'kind', 'part', 'amount', 'due', 'no', 'bank', 'st', 'at', 'by', 'note', 'upd', 'pos', 'meth'], labs: ['id', 'plan', 'name', 'st', 'data', 'due', 'created', 'upd', 'log', 'no'],
    appts: ['id', 'plan', 'name', 'phone', 'day', 'time', 'dur', 'kind', 'doc', 'note', 'st', 'sms', 'created', 'by', 'task', 'onl', 'ref', 'refBy'] };
  Object.assign(TB, { lab_acct: ['id', 'name', 'kind', 'clinic', 'phone', 'code', 'plist', 'note', 'active', 'created', 'parent', 'hid'], lab_plist: ['id', 'name', 'cur', 'items', 'active', 'upd'], lab_inv: ['id', 'no', 'lab', 'acct', 'at', 'day', 'lines', 'sum', 'disc', 'vat', 'total', 'st', 'note', 'by', 'upd'], lab_pay: ['id', 'acct', 'day', 'amount', 'method', 'note', 'by', 'created', 'del'],
    inv_asset: ['id', 'no', 'cls', 'name', 'model', 'serial', 'loc', 'buyDay', 'price', 'sup', 'st', 'note', 'at', 'by', 'upd', 'act'], inv_asset_log: ['id', 'asset', 'kind', 'day', 'note', 'cost', 'who', 'by', 'at'], inv_kit: ['id', 'name', 'parts', 'note', 'act', 'at'], inv_kitlog: ['id', 'kit', 'kind', 'plan', 'pname', 'asst', 'day', 'chk', 'missing', 'note', 'by', 'at', 'ref'],
    inv_loan: ['id', 'item', 'n', 'ret', 'who', 'day', 'note', 'by', 'at', 'st'], inv_cset: ['id', 'item', 'sup', 'n', 'price', 'day', 'note', 'by', 'at'], xl_work: ['id', 'plan', 'day', 'svc', 'qty', 'doc', 'init', 'note', 'by', 'at', 'del'], fx_note: ['id', 'plan', 'at', 'stage', 'role', 'by', 'kind', 'text', 'img', 'upd', 'updBy', 'del', 'author', 'tos'], oc_clinic: ['id', 'name', 'ord', 'active', 'svc', 'ob', 'obDay', 'upd', 'by'], oc_work: ['id', 'clinic', 'day', 'patient', 'items', 'amount', 'note', 'at', 'by', 'upd', 'st', 'src', 'ref'], oc_pay: ['id', 'clinic', 'day', 'kind', 'amount', 'due', 'no', 'bank', 'cst', 'note', 'at', 'by', 'upd', 'st'], oc_pat: ['id', 'clinic', 'name', 'note', 'at', 'by', 'upd', 'st'], oc_ses: ['id', 'clinic', 'pat', 'n', 'day', 'imp', 'items', 'amount', 'last', 'note', 'work', 'at', 'by', 'upd', 'st'], oc_pros: ['id', 'clinic', 'pat', 'stage', 'day', 'amount', 'note', 'work', 'at', 'by', 'st'], lab_ev: ['id', 'at', 'day', 'lab', 'no', 'pname', 'acct', 'acctName', 'doc', 'uid', 'uname', 'role', 'act', 'step', 'dept', 'detail'] }); /* sec8 AR1 + fx1 + oc1 + lab8 */
  (Array.isArray(T.lab_box) ? T.lab_box : []).filter(r => r && r.no != null).forEach(r => ops.push(ins('lab_box', ['no', 'note', 'active', 'sort'], r)));
  Object.assign(TB, { exp: ['id', 'day', 'cat', 'amount', 'pay', 'note', 'by', 'at', 'del'], att: ['id', 'uid', 'name', 'role', 'day', 'inAt', 'outAt', 'inIp', 'outIp'], rxlog: ['id', 'plan', 'at', 'by', 'items'], wb: ['id', 'plan', 'kind', 'until', 'note', 'by', 'at'],
    refunds: ['id', 'plan', 'name', 'amount', 'note', 'st', 'by', 'at', 'paidAt', 'paidBy', 'method', 'upd'], users: ['id', 'name', 'role', 'ph', 'pk', 'active', 'created', 'upd', 'by', 'lab'],
    files: ['id', 'plan', 'kind', 'name', 'mime', 'size', 'thumb', 'data', 'note', 'at', 'by', 'del'], events: ['id', 'plan', 'at', 'user', 'role', 'kind', 'cat', 'title', 'detail', 'undo', 'undone'] });
  Object.assign(TB, { lab_dept: ['id', 'name', 'flags', 'active', 'sort'], lab_proc: ['id', 'name', 'steps', 'active'], lab_wt: ['id', 'name', 'proc', 'active', 'sort'], lab_step: ['id', 'lab', 'idx', 'dept', 'dname', 'grp', 'st', 'asg', 'asg_name', 'acc_by', 'acc_name', 'acc_at', 'done_by', 'done_name', 'done_at', 'note'], lab_ret: ['id', 'lab', 'plan', 'at', 'day', 'kind', 'dept', 'dname', 'suser', 'designer', 'reason', 'by', 'wt', 'no', 'name'], lab_file: ['id', 'lab', 'plan', 'kind', 'name', 'size', 'gz', 'n', 'done', 'by', 'uid', 'role', 'at', 'del'] });
  Object.assign(TB, { inv_sup: ['id', 'name', 'phone', 'note', 'act', 'at'], inv_cnt: ['id', 'at', 'day', 'by', 'note', 'lines'], inv_po: ['id', 'no', 'sup', 'day', 'due', 'st', 'note', 'by', 'at'], inv_po_line: ['id', 'po', 'item', 'qty', 'price'] });
  (Array.isArray(T.inv_budget) ? T.inv_budget : []).filter(r => r && r.month && r.grp).forEach(r => ops.push(ins('inv_budget', ['month', 'grp', 'amount'], r)));
  (Array.isArray(T.intake) ? T.intake : []).filter(r => r && r.tok).forEach(r => ops.push(ins('intake', ['tok', 'created', 'exp', 'st', 'name', 'phone', 'data', 'sign', 'plan', 'by', 'filledAt'], r)));
  Object.keys(TB).forEach(tb => (Array.isArray(T[tb]) ? T[tb] : []).filter(r => r && r.id).forEach(r => ops.push(ins(tb, TB[tb], r))));
  Object.keys(FIN_TB).forEach(tb => (Array.isArray(T[tb]) ? T[tb] : []).filter(r => r && r[FIN_TB[tb][0]] != null).forEach(r => ops.push(ins(tb, FIN_TB[tb], r))));
  (Array.isArray(T.audit) ? T.audit : []).filter(r => r && r.n != null).forEach(r => ops.push(ins('audit', ['n', 'at', 'user', 'role', 'action', 'target', 'info', 'ip'], r)));
  (Array.isArray(T.cash) ? T.cash : []).filter(r => r && r.day).forEach(r => ops.push(ins('cash', ['day', 'cashIn', 'cardIn', 'chqN', 'chqSum', 'cashOut', 'counted', 'diff', 'note', 'by', 'at'], r)));
  ops.push(bump(db));
  for (let i = 0; i < ops.length; i += 50) await db.batch(ops.slice(i, i + 50));
  await fillStockMoveDays(db);
  const c = await db.prepare('SELECT COUNT(*) AS n FROM plans').first();
  return { ok: true, count: c.n };
}
