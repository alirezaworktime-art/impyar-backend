/* ---------- inv3: consignment (امانی), loans out, fixed assets (اموال ثابت), kits, general consumables, brand×size chart ---------- */
let INV3_INIT = false;
async function initConsignmentAssetTables(db) {
  if (INV3_INIT) return; INV3_INIT = true;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_asset (id TEXT PRIMARY KEY, no TEXT UNIQUE, cls TEXT, name TEXT, model TEXT, serial TEXT, loc TEXT, buyDay TEXT, price INTEGER, sup TEXT, st TEXT, note TEXT, at TEXT, by TEXT, upd TEXT, act INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_asset_log (id TEXT PRIMARY KEY, asset TEXT, kind TEXT, day TEXT, note TEXT, cost INTEGER, who TEXT, by TEXT, at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_kit (id TEXT PRIMARY KEY, name TEXT, parts TEXT, note TEXT, act INTEGER DEFAULT 1, at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_kitlog (id TEXT PRIMARY KEY, kit TEXT, kind TEXT, plan TEXT, pname TEXT, asst TEXT, day TEXT, chk TEXT, missing TEXT, note TEXT, by TEXT, at TEXT, ref TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_loan (id TEXT PRIMARY KEY, item TEXT, n INTEGER, ret INTEGER DEFAULT 0, who TEXT, day TEXT, note TEXT, by TEXT, at TEXT, st TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS inv_cset (id TEXT PRIMARY KEY, item TEXT, sup TEXT, n INTEGER, price INTEGER, day TEXT, note TEXT, by TEXT, at TEXT)`)]);
  for (const c of ['cq INTEGER DEFAULT 0', 'csup TEXT']) { try { await db.prepare('ALTER TABLE inv_items ADD COLUMN ' + c).run(); } catch (e) { } }
  for (const c of ['cu INTEGER DEFAULT 0', 'consign INTEGER DEFAULT 0', 'who TEXT']) { try { await db.prepare('ALTER TABLE inv_moves ADD COLUMN ' + c).run(); } catch (e) { } }
}
const INV3_READ = { list: 1, consign: 1, assets: 1, assetLog: 1, kits: 1, kitlog: 1, gen: 1, chart: 1, loans: 1 };
const I3_ASSET_ST = { ok: 'سالم / در حال استفاده', repair: 'در تعمیر', broken: 'خراب', retired: 'از رده خارج', sold: 'فروخته شده' };
const I3_CLS = { g: 'عمومی', s: 'تخصصی' };
const getDayOrToday = d => isDay(d) ? d : tehranDay();
const parseIntOrZero = v => { const n = parseInt(toEnD(v), 10); return Number.isFinite(n) ? n : 0; };
async function handleConsignmentAssetsKits(db, req, role) {
  await initStockTables(db); await initConsignmentAssetTables(db);
  const op = String(req.op || 'list'), write = role === 'inventory';
  if (!INV3_READ[op] && !write) return { ok: false, error: 'این کار فقط با ورود انباردار ممکن است.' };
  const by = tcut(req.by, 60), now = nowIso();
  const item = async id => db.prepare('SELECT * FROM inv_items WHERE id=?').bind(String(id || '')).first();
  switch (op) {
    /* ---- consignment (کالای امانی تأمین‌کننده) ---- */
    case 'cin': { // consignment receipt: stock in, owned by the supplier until used (no purchase value)
      const it = await item(req.item); if (!it) return { ok: false, error: 'قلم پیدا نشد.' };
      const n = parseIntOrZero(req.n); if (n <= 0 || n > 100000) return { ok: false, error: 'تعداد را درست وارد کنید.' };
      const sup = req.sup ? await getStockSupplier(db, req.sup) : null; if (!sup) return { ok: false, error: 'تأمین‌کننده‌ی امانی را انتخاب کنید.' };
      const price = parseIntOrZero(req.price), day = getDayOrToday(req.day), id = uuid();
      await db.batch([db.prepare(`INSERT INTO inv_moves (id,item,delta,qty,type,at,by,note,ref,refName,sup,inv,price,cost,val,day,consign) SELECT ?, id, ?, COALESCE(qty,0)+?, 'in', ?, ?, ?, '', '', ?, ?, ?, 0, 0, ?, 1 FROM inv_items WHERE id=?`).bind(id, n, n, now, by, 'امانی · ' + (tcut(req.note, 200) || ''), sup.id, tcut(req.inv, 40) || null, price || null, day, it.id),
        db.prepare('UPDATE inv_items SET qty=COALESCE(qty,0)+?, cq=COALESCE(cq,0)+?, csup=?, upd=?, act=1 WHERE id=?').bind(n, n, sup.id, now, it.id), invBump(db)]);
      return { ok: true, id };
    }
    case 'cset': { // settle used consigned units with the supplier (the purchase invoice itself is recorded by accounting)
      const it = await item(req.item); if (!it) return { ok: false, error: 'قلم پیدا نشد.' };
      const n = parseIntOrZero(req.n); if (n <= 0) return { ok: false, error: 'تعداد را درست وارد کنید.' };
      const sup = req.sup ? await getStockSupplier(db, req.sup) : (it.csup ? await getStockSupplier(db, it.csup) : null); if (!sup) return { ok: false, error: 'تأمین‌کننده را انتخاب کنید.' };
      await db.prepare('INSERT INTO inv_cset (id,item,sup,n,price,day,note,by,at) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(), it.id, sup.id, n, parseIntOrZero(req.price) || null, getDayOrToday(req.day), tcut(req.note, 200), by, now).run();
      return { ok: true };
    }
    case 'consign': {
      const from = isDay(req.from) ? req.from : addDays(-365), to = isDay(req.to) ? req.to : tehranDay();
      const [it, used, setl, usedAll, setAll, sups] = await db.batch([db.prepare('SELECT * FROM inv_items WHERE COALESCE(cq,0)>0 OR csup IS NOT NULL'),
        db.prepare(`SELECT item, SUM(cu) n FROM inv_moves WHERE cu>0 AND day>=? AND day<=? GROUP BY item`).bind(from, to), db.prepare('SELECT item, SUM(n) n FROM inv_cset WHERE day>=? AND day<=? GROUP BY item').bind(from, to),
        db.prepare('SELECT item, SUM(cu) n FROM inv_moves WHERE cu>0 GROUP BY item'), db.prepare('SELECT item, SUM(n) n, MAX(price) price FROM inv_cset GROUP BY item'), db.prepare('SELECT id, name FROM inv_sup')]);
      const M = o => { const r = {}; o.results.forEach(x => r[x.item] = x); return r; }; const U = M(used), S = M(setl), UA = M(usedAll), SA = M(setAll), SN = {}; sups.results.forEach(s => SN[s.id] = s.name);
      const lastP = {}; (await db.prepare(`SELECT item, price FROM inv_moves WHERE consign=1 AND price IS NOT NULL ORDER BY at`).all()).results.forEach(m => lastP[m.item] = m.price);
      const rows = it.results.map(x => { const owed = ((UA[x.id] || {}).n || 0) - ((SA[x.id] || {}).n || 0), price = lastP[x.id] || (SA[x.id] || {}).price || 0;
        return { item: x.id, label: invLabel(x), sup: SN[x.csup] || '', cq: Number(x.cq) || 0, used: (U[x.id] || {}).n || 0, settled: (S[x.id] || {}).n || 0, owed, price, val: owed * price }; }).filter(r => r.cq || r.used || r.owed);
      const loans = (await db.prepare(`SELECT l.*, i.kind, i.b, i.sys, i.d, i.l, i.name FROM inv_loan l JOIN inv_items i ON i.id=l.item WHERE l.day>=? AND l.day<=? OR l.st='open' ORDER BY l.at DESC`).bind(from, to).all()).results.map(l => Object.assign(l, { label: invLabel(l) }));
      const hist = (await db.prepare(`SELECT c.*, i.kind, i.b, i.sys, i.d, i.l, i.name FROM inv_cset c JOIN inv_items i ON i.id=c.item WHERE c.day>=? AND c.day<=? ORDER BY c.at DESC`).bind(from, to).all()).results.map(c => Object.assign(c, { label: invLabel(c), supName: SN[c.sup] || '' }));
      return { ok: true, from, to, rows, loans, hist, sups: sups.results };
    }
    /* ---- loans to others (امانت به پزشک / کلینیک دیگر) ---- */
    case 'loan': {
      const it = await item(req.item); if (!it) return { ok: false, error: 'قلم پیدا نشد.' };
      const n = parseIntOrZero(req.n); if (n <= 0) return { ok: false, error: 'تعداد را درست وارد کنید.' }; if (n > (Number(it.qty) || 0)) return { ok: false, error: 'بیش از موجودی است.' };
      const who = tcut(req.who, 120); if (!who) return { ok: false, error: 'گیرنده‌ی امانت را بنویسید.' };
      const id = uuid();
      await db.batch([...invMoveOps(db, it.id, -n, 'out', by, 'امانت به ' + who + (req.note ? ' · ' + tcut(req.note, 200) : ''), 'loan:' + id, who, {}), db.prepare('INSERT INTO inv_loan (id,item,n,ret,who,day,note,by,at,st) VALUES (?,?,?,0,?,?,?,?,?,?)').bind(id, it.id, n, who, getDayOrToday(req.day), tcut(req.note, 200), by, now, 'open'), invBump(db)]);
      return { ok: true, id };
    }
    case 'loanret': {
      const l = await db.prepare('SELECT * FROM inv_loan WHERE id=?').bind(String(req.id || '')).first(); if (!l) return { ok: false, error: 'امانت پیدا نشد.' };
      const n = parseIntOrZero(req.n) || (l.n - l.ret); if (n <= 0 || n > l.n - l.ret) return { ok: false, error: 'تعداد برگشتی درست نیست.' };
      const ret = l.ret + n, st = ret >= l.n ? 'closed' : 'open', id = uuid();
      await db.batch([db.prepare(`INSERT INTO inv_moves (id,item,delta,qty,type,at,by,note,ref,refName,price,cost,val,day) SELECT ?, id, ?, COALESCE(qty,0)+?, 'in', ?, ?, ?, ?, ?, NULL, avg, CAST(ROUND(?*COALESCE(avg,0)) AS INTEGER), ? FROM inv_items WHERE id=?`).bind(id, n, n, now, by, 'برگشت امانت از ' + l.who, 'loan:' + l.id, l.who, n, getDayOrToday(req.day), l.item),
        db.prepare('UPDATE inv_items SET qty=COALESCE(qty,0)+?, val=COALESCE(val,0)+COALESCE((SELECT val FROM inv_moves WHERE id=?),0), upd=? WHERE id=?').bind(n, id, now, l.item),
        db.prepare('UPDATE inv_loan SET ret=?, st=? WHERE id=?').bind(ret, st, l.id), invBump(db)]);
      return { ok: true, st };
    }
    /* ---- fixed assets ---- */
    case 'assets': {
      const { results } = await db.prepare('SELECT * FROM inv_asset WHERE act=1 ORDER BY cls, no').all();
      const logs = (await db.prepare('SELECT asset, COUNT(*) n, SUM(CASE WHEN kind=\'repair_out\' THEN 1 ELSE 0 END) rep, SUM(COALESCE(cost,0)) cost FROM inv_asset_log GROUP BY asset').all()).results; const L = {}; logs.forEach(l => L[l.asset] = l);
      return { ok: true, rows: results.map(a => Object.assign(a, { repairs: (L[a.id] || {}).rep || 0, repairCost: (L[a.id] || {}).cost || 0, stName: I3_ASSET_ST[a.st] || a.st, clsName: I3_CLS[a.cls] || '' })), st: I3_ASSET_ST, cls: I3_CLS };
    }
    case 'assetSave': {
      const x = req.a || {}, cls = x.cls === 'g' ? 'g' : 's', name = tcut(x.name, 120); if (!name) return { ok: false, error: 'نام دارایی را بنویسید.' };
      let a = x.id ? await db.prepare('SELECT * FROM inv_asset WHERE id=?').bind(String(x.id)).first() : null;
      let no = tcut(x.no, 30);
      if (!no) { const k = 'inv3:asset:' + cls; let c = parseIntOrZero(await kvGet(db, k)); if (!c) { const m = await db.prepare(`SELECT MAX(CAST(substr(no, 3) AS INTEGER)) m FROM inv_asset WHERE cls=? AND no LIKE ?`).bind(cls, (cls === 'g' ? 'ع-' : 'ت-') + '%').first(); c = (m && m.m) || 0; } c++; await kvSet(db, k, String(c)).run(); no = (cls === 'g' ? 'ع-' : 'ت-') + String(c).padStart(4, '0'); }
      const dup = await db.prepare('SELECT id FROM inv_asset WHERE no=? AND id<>?').bind(no, a ? a.id : '').first(); if (dup) return { ok: false, error: 'این شماره اموال قبلاً ثبت شده.' };
      const st = I3_ASSET_ST[x.st] ? x.st : (a ? a.st : 'ok'), vals = [no, cls, name, tcut(x.model, 120), tcut(x.serial, 80), tcut(x.loc, 120), isDay(x.buyDay) ? x.buyDay : (a ? a.buyDay : ''), parseIntOrZero(x.price), tcut(x.sup, 120), st, tcut(x.note, 1000), now];
      if (a) { await db.prepare('UPDATE inv_asset SET no=?, cls=?, name=?, model=?, serial=?, loc=?, buyDay=?, price=?, sup=?, st=?, note=?, upd=?, act=? WHERE id=?').bind(...vals, x.act === false ? 0 : 1, a.id).run(); if (st !== a.st) await db.prepare('INSERT INTO inv_asset_log (id,asset,kind,day,note,cost,who,by,at) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(), a.id, 'status', tehranDay(), 'وضعیت: ' + I3_ASSET_ST[st], 0, '', by, now).run(); return { ok: true, id: a.id, no }; }
      const id = uuid(); await db.prepare('INSERT INTO inv_asset (id,no,cls,name,model,serial,loc,buyDay,price,sup,st,note,upd,at,by,act) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)').bind(id, ...vals, now, by).run();
      return { ok: true, id, no };
    }
    case 'assetLog': { const { results } = await db.prepare('SELECT * FROM inv_asset_log WHERE asset=? ORDER BY at DESC').bind(String(req.id || '')).all(); return { ok: true, rows: results }; }
    case 'assetEvent': { // repair_out (to a repairer), repair_in (back, with cost), note, move (new location)
      const a = await db.prepare('SELECT * FROM inv_asset WHERE id=?').bind(String(req.id || '')).first(); if (!a) return { ok: false, error: 'دارایی پیدا نشد.' };
      const kind = ['repair_out', 'repair_in', 'note', 'move'].includes(req.kind) ? req.kind : 'note', note = tcut(req.note, 1000);
      if (kind === 'note' && !note) return { ok: false, error: 'یادداشت را بنویسید.' };
      const ops = [db.prepare('INSERT INTO inv_asset_log (id,asset,kind,day,note,cost,who,by,at) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(), a.id, kind, getDayOrToday(req.day), note, parseIntOrZero(req.cost), tcut(req.who, 120), by, now)];
      if (kind === 'repair_out') ops.push(db.prepare(`UPDATE inv_asset SET st='repair', upd=? WHERE id=?`).bind(now, a.id));
      if (kind === 'repair_in') ops.push(db.prepare(`UPDATE inv_asset SET st='ok', upd=? WHERE id=?`).bind(now, a.id));
      if (kind === 'move' && tcut(req.who, 120)) ops.push(db.prepare('UPDATE inv_asset SET loc=?, upd=? WHERE id=?').bind(tcut(req.who, 120), now, a.id));
      await db.batch(ops); return { ok: true };
    }
    /* ---- kits ---- */
    case 'kits': {
      const kits = (await db.prepare('SELECT * FROM inv_kit WHERE act=1 ORDER BY name').all()).results.map(k => Object.assign(k, { parts: parse(k.parts, []) }));
      const open = (await db.prepare(`SELECT * FROM inv_kitlog WHERE kind='out' AND ref='' ORDER BY at DESC`).all()).results.map(l => Object.assign(l, { chk: parse(l.chk, {}) }));
      const miss = (await db.prepare(`SELECT * FROM inv_kitlog WHERE kind='in' AND missing<>'' AND missing<>'{}' ORDER BY at DESC LIMIT 200`).all()).results.map(l => Object.assign(l, { missing: parse(l.missing, {}) }));
      return { ok: true, kits, open, miss };
    }
    case 'kitSave': {
      const x = req.k || {}, name = tcut(x.name, 120); if (!name) return { ok: false, error: 'نام کیت را بنویسید.' };
      const parts = (Array.isArray(x.parts) ? x.parts : []).map(p => ({ name: tcut(p.name, 120), n: Math.max(1, Math.min(999, parseIntOrZero(p.n) || 1)) })).filter(p => p.name).slice(0, 60);
      if (!parts.length) return { ok: false, error: 'اجزای کیت را بنویسید.' };
      if (x.id) { await db.prepare('UPDATE inv_kit SET name=?, parts=?, note=?, act=? WHERE id=?').bind(name, JSON.stringify(parts), tcut(x.note, 500), x.act === false ? 0 : 1, String(x.id)).run(); return { ok: true, id: x.id }; }
      const id = uuid(); await db.prepare('INSERT INTO inv_kit (id,name,parts,note,act,at) VALUES (?,?,?,?,1,?)').bind(id, name, JSON.stringify(parts), tcut(x.note, 500), now).run(); return { ok: true, id };
    }
    case 'kitOut': { // handed to an assistant for a surgery; the storekeeper names the assistant
      const k = await db.prepare('SELECT * FROM inv_kit WHERE id=? AND act=1').bind(String(req.kit || '')).first(); if (!k) return { ok: false, error: 'کیت پیدا نشد.' };
      const asst = tcut(req.asst, 120); if (!asst) return { ok: false, error: 'نام دستیار تحویل‌گیرنده را بنویسید.' };
      const open = await db.prepare(`SELECT id FROM inv_kitlog WHERE kit=? AND kind='out' AND ref=''`).bind(k.id).first(); if (open) return { ok: false, error: 'این کیت هنوز برنگشته؛ اول «برگشت کیت» را ثبت کنید.' };
      const parts = parse(k.parts, []), chk = {}; parts.forEach(p => chk[p.name] = req.chk && req.chk[p.name] !== undefined ? Math.max(0, Math.min(p.n, parseIntOrZero(req.chk[p.name]))) : p.n);
      const missing = {}; parts.forEach(p => { if (chk[p.name] < p.n) missing[p.name] = p.n - chk[p.name]; });
      let pname = tcut(req.pname, 120); const plan = tcut(req.plan, 60); if (plan && !pname) { const o = await getRow(db, plan); if (o) pname = o.name || ''; }
      const id = uuid(); await db.prepare('INSERT INTO inv_kitlog (id,kit,kind,plan,pname,asst,day,chk,missing,note,by,at,ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, k.id, 'out', plan, pname, asst, getDayOrToday(req.day), JSON.stringify(chk), JSON.stringify(missing), tcut(req.note, 300), by, now, '').run();
      return { ok: true, id, missing };
    }
    case 'kitIn': { // back from the assistant: checklist; short parts are recorded as missing with the responsible assistant
      const o = await db.prepare(`SELECT * FROM inv_kitlog WHERE id=? AND kind='out' AND ref=''`).bind(String(req.id || '')).first(); if (!o) return { ok: false, error: 'تحویل باز پیدا نشد.' };
      const k = await db.prepare('SELECT * FROM inv_kit WHERE id=?').bind(o.kit).first(); const parts = parse(k.parts, []), out = parse(o.chk, {}), chk = {}, missing = {};
      parts.forEach(p => { const had = out[p.name] === undefined ? p.n : out[p.name]; const got = req.chk && req.chk[p.name] !== undefined ? Math.max(0, Math.min(999, parseIntOrZero(req.chk[p.name]))) : had; chk[p.name] = got; if (got < had) missing[p.name] = had - got; });
      const id = uuid();
      await db.batch([db.prepare('INSERT INTO inv_kitlog (id,kit,kind,plan,pname,asst,day,chk,missing,note,by,at,ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, k.id, 'in', o.plan, o.pname, o.asst, getDayOrToday(req.day), JSON.stringify(chk), JSON.stringify(missing), tcut(req.note, 300), by, now, o.id),
        db.prepare('UPDATE inv_kitlog SET ref=? WHERE id=?').bind(id, o.id)]);
      return { ok: true, id, missing, lost: Object.keys(missing).length };
    }
    case 'kitlog': { const from = isDay(req.from) ? req.from : addDays(-90), to = isDay(req.to) ? req.to : tehranDay(); const { results } = await db.prepare('SELECT l.*, k.name kname FROM inv_kitlog l JOIN inv_kit k ON k.id=l.kit WHERE l.day>=? AND l.day<=? ORDER BY l.at DESC LIMIT 500').bind(from, to).all(); return { ok: true, from, to, rows: results.map(l => Object.assign(l, { chk: parse(l.chk, {}), missing: parse(l.missing, {}) })) }; }
    /* ---- general consumables (غیرتخصصی) ---- */
    case 'genNew': {
      const name = tcut(req.name, 120); if (!name) return { ok: false, error: 'نام قلم را بنویسید.' };
      const k = 'gen|' + normN(name); const ex = await db.prepare('SELECT id FROM inv_items WHERE k=?').bind(k).first(); if (ex) return { ok: false, error: 'این قلم قبلاً ثبت شده.' };
      const id = uuid(); await db.batch([db.prepare('INSERT INTO inv_items (id,k,kind,b,sys,d,l,name,unit,min,qty,upd,act) VALUES (?,?,?,?,?,?,?,?,?,?,0,?,1)').bind(id, k, 'gen', '', '', '', '', name, tcut(req.unit, 20) || 'عدد', Math.max(0, Math.min(9999, parseIntOrZero(req.min))), now), invBump(db)]);
      return { ok: true, id };
    }
    case 'gen': { const { results } = await db.prepare(`SELECT * FROM inv_items WHERE kind='gen' AND (act=1 OR qty<>0) ORDER BY name`).all(); return { ok: true, rows: results.map(x => ({ id: x.id, name: x.name, unit: x.unit, min: x.min, qty: x.qty, avg: x.avg, cq: x.cq })) }; }
    /* ---- brand × size chart: stock, used in the period, need ---- */
    case 'chart': {
      const days = Math.max(7, Math.min(365, parseIntOrZero(req.days) || 90)), cover = Math.max(7, Math.min(365, parseIntOrZero(req.cover) || 60)), since = addDays(-days);
      const [it, us] = await db.batch([db.prepare(`SELECT id, kind, b, sys, d, l, name, qty, min, cq FROM inv_items WHERE kind='fix' AND (act=1 OR qty<>0)`), db.prepare(`SELECT item, -SUM(delta) n FROM inv_moves WHERE type IN ('use','out') AND day>=? GROUP BY item`).bind(since)]);
      const U = {}; us.results.forEach(x => U[x.item] = x.n);
      const rows = it.results.map(x => { const used = U[x.id] || 0, qty = Math.max(0, Number(x.qty) || 0), target = Math.max(Number(x.min) || 0, Math.ceil(used / days * cover)); return { item: x.id, b: [x.b, x.sys].filter(Boolean).join(' '), size: [x.d, x.l].filter(Boolean).join('×'), d: x.d, l: x.l, qty, cq: Number(x.cq) || 0, used, need: Math.max(0, target - qty), min: Number(x.min) || 0 }; });
      return { ok: true, days, cover, rows };
    }
    default: return { ok: false, error: 'عملیات ناشناخته' };
  }
}