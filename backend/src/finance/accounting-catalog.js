/* ---- catalog: services, payees, fees, banks, employees, costs, settings ---- */
async function finCatalog(db) {
  const [sv, pe, fe, bk, em, ac, co, it] = await db.batch([db.prepare('SELECT * FROM fin_svc ORDER BY ord, name'), db.prepare('SELECT * FROM fin_payee ORDER BY ord, name'), db.prepare('SELECT * FROM fin_fee'),
    db.prepare('SELECT * FROM fin_bank ORDER BY kind, name'), db.prepare('SELECT * FROM fin_emp ORDER BY name'), db.prepare('SELECT * FROM fin_acc ORDER BY code'), db.prepare('SELECT * FROM fin_cost'),
    db.prepare(`SELECT DISTINCT kind, b FROM inv_items WHERE kind IN ('fix','heal','cover','abut','other') ORDER BY kind, b`)]);
  const users = await db.prepare(`SELECT id, name, role FROM users WHERE active=1 ORDER BY name`).all();
  return { ok: true, svc: sv.results, payees: pe.results, fees: fe.results, banks: bk.results, emps: em.results, accs: ac.results, costs: co.results, invKinds: it.results, users: users.results, set: await loadFinanceSettings(db) };
}
async function saveFinanceCatalogItem(db, req) {
  const t = String(req.t || ''), x = req.x || {}, ops = [];
  if (t === 'svc') { const id = (await checkCatalogId(db, 'fin_svc', x.id)) || 'sv' + hex(5); if (!tcut(x.name, 120)) return { ok: false, error: 'نام خدمت را بنویسید.' };
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,?)').bind(id, tcut(x.name, 120), ['s', 'p', 'o'].includes(x.cat) ? x.cat : 'o', pAmt(x.price), x.rule === 'clinic' ? 'clinic' : 'doctor', Number(x.ord) || 0, x.active === false ? 0 : 1)); }
  else if (t === 'payee') { const id = (await checkCatalogId(db, 'fin_payee', x.id)) || 'py' + hex(5); if (!tcut(x.name, 80)) return { ok: false, error: 'نام را بنویسید.' };
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_payee (id,name,kind,ord,active) VALUES (?,?,?,?,?)').bind(id, tcut(x.name, 80), ['doctor', 'staff', 'clinic'].includes(x.kind) ? x.kind : 'doctor', Number(x.ord) || 0, x.active === false ? 0 : 1)); }
  else if (t === 'fees') { (Array.isArray(x.rows) ? x.rows : []).slice(0, 3000).forEach(r => { const a = pAmt(r.amount); ops.push(a ? db.prepare('INSERT OR REPLACE INTO fin_fee (svc,payee,amount) VALUES (?,?,?)').bind(tcut(r.svc, 40), tcut(r.payee, 40), a) : db.prepare('DELETE FROM fin_fee WHERE svc=? AND payee=?').bind(tcut(r.svc, 40), tcut(r.payee, 40))); }); }
  else if (t === 'bank') { let id = tcut(x.id, 40), acc = '';
    if (!tcut(x.name, 80)) return { ok: false, error: 'نام حساب را بنویسید.' };
    const kind = ['bank', 'pos', 'cash', 'petty'].includes(x.kind) ? x.kind : 'bank';
    if (id) { const o = await db.prepare('SELECT * FROM fin_bank WHERE id=?').bind(id).first(); if (!o) return { ok: false, error: 'پیدا نشد.' }; acc = o.acc; }
    else { id = 'bk' + hex(5); const par = kind === 'pos' ? '1104' : kind === 'petty' ? '1102' : kind === 'cash' ? '1101' : '1103';
      const last = await db.prepare(`SELECT MAX(code) m FROM fin_acc WHERE parent=?`).bind(par).first(); acc = last && last.m ? String(Number(last.m) + 1) : par + '01';
      ops.push(db.prepare('INSERT INTO fin_acc (code,name,type,parent,sys,active) VALUES (?,?,?,?,0,1)').bind(acc, tcut(x.name, 80), 'A', par)); }
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_bank (id,name,kind,accno,acc,active) VALUES (?,?,?,?,?,?)').bind(id, tcut(x.name, 80), kind, tcut(x.accno, 60), acc, x.active === false ? 0 : 1), db.prepare('UPDATE fin_acc SET name=? WHERE code=? AND sys=0').bind(tcut(x.name, 80), acc)); }
  else if (t === 'emp') { const id = (await checkCatalogId(db, 'fin_emp', x.id)) || 'em' + hex(5); if (!tcut(x.name, 80)) return { ok: false, error: 'نام را بنویسید.' };
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_emp (id,name,uid,base,hourly,allow,insured,active,note) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, tcut(x.name, 80), tcut(x.uid, 60), pAmt(x.base), pAmt(x.hourly), pAmt(x.allow), x.insured === false ? 0 : 1, x.active === false ? 0 : 1, tcut(x.note, 200))); }
  else if (t === 'acc') { const code = String(x.code || '').replace(/[^\d]/g, ''), par = String(x.parent || ''); if (code.length < 4 || code.length > 8) return { ok: false, error: 'کد حساب ۴ تا ۸ رقم باشد.' };
    const p = await db.prepare('SELECT * FROM fin_acc WHERE code=?').bind(par).first(); if (!p) return { ok: false, error: 'حساب کل (والد) را انتخاب کنید.' };
    if (!code.startsWith(par.slice(0, 1))) return { ok: false, error: 'کد حساب باید با کد گروه والد شروع شود.' };
    const old = await db.prepare('SELECT * FROM fin_acc WHERE code=?').bind(code).first();
    if (old && old.sys && x.active === false) return { ok: false, error: 'حساب‌های اصلی سیستم غیرفعال نمی‌شوند.' };
    ops.push(db.prepare('INSERT OR REPLACE INTO fin_acc (code,name,type,parent,sys,active) VALUES (?,?,?,?,?,?)').bind(code, tcut(x.name, 100) || (old && old.name) || code, p.type, par, old ? old.sys : 0, x.active === false ? 0 : 1)); }
  else if (t === 'cost') { (Array.isArray(x.rows) ? x.rows : []).slice(0, 500).forEach(r => ops.push(db.prepare('INSERT OR REPLACE INTO fin_cost (k,cost) VALUES (?,?)').bind(tcut(r.k, 80), pAmt(r.cost)))); }
  else if (t === 'set') { const s = await loadFinanceSettings(db), n = Object.assign({}, s);
    ['vatRate', 'insEmp', 'insEr', 'taxRate', 'otRate'].forEach(k => { if (x[k] !== undefined) n[k] = Math.max(0, Math.min(100, Number(String(x[k]).replace(/[^\d.]/g, '')) || 0)); });
    ['taxFree', 'stdHours', 'labUnit'].forEach(k => { if (x[k] !== undefined) n[k] = pAmt(x[k]); });
    ['posAcc', 'bankAcc', 'cashAcc'].forEach(k => { if (x[k] !== undefined) n[k] = String(x[k]).replace(/[^\d]/g, ''); });
    if (x.vatCats !== undefined) n.vatCats = (Array.isArray(x.vatCats) ? x.vatCats : []).filter(c => ['parts', 's', 'p', 'o'].includes(c));
    if (x.lockDay !== undefined) { if (x.lockDay && !isDay(x.lockDay)) return { ok: false, error: 'تاریخ بستن دوره نامعتبر است.' }; n.lockDay = x.lockDay || ''; }
    ops.push(kvSet(db, 'finSet', JSON.stringify(n))); }
  else return { ok: false, error: 'نوع نامعتبر' };
  for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
  const r = { ok: true };
  /* m43c: a changed service or payee writes the share rules into fin_fee again */
  try { if (r && r.ok !== false && req && (req.t === 'svc' || req.t === 'payee')) await applyDoctorShareRules(db); } catch (e) { console.error('m43 cat', e && e.message); } return r;
}