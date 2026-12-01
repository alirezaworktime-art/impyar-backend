/* ---- pk2 (owner request, 2026-11-09): accounting line of a re-implant = service «کاشت مجدد» at the tariff typed on the surgery day (first / second), doctor fee 0 ---- */
const PK2_SVC = 'کاشت مجدد', PK2_RI = { 1: 'کاشت مجدد اول', 2: 'کاشت مجدد دوم' };
const pk2Num = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[^\d.]/g, ''))); return Number.isFinite(n) && n > 0 && n <= 1e13 ? n : 0; };
async function pk2Svc(db) { let s = await db.prepare('SELECT id FROM fin_svc WHERE name=?').bind(PK2_SVC).first(); if (!s) { await db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,1)').bind('svpk2redo', PK2_SVC, 's', 0, 'doctor', 991).run(); s = { id: 'svpk2redo' }; } return s.id; }
const pk2Redo = (sg, day) => { const out = {}; (sg.sessions || []).forEach(ses => { if (tehranDay(ses.at) !== day) return; Object.entries(ses.imp || {}).forEach(([k, m]) => { if (m && m.rs === 'redo') out[k] = { ri: Number(m.ri) === 2 ? 2 : 1, rp: pk2Num(m.rp), m }; }); }); return out; };
{ const _f = finSuggest; finSuggest = async function (db, req) {
  const r = await _f.apply(this, arguments); if (!r || r.ok === false) return r;
  try { const o = await getRow(db, req.id); if (!o) return r; const sg = parse(o.surg, {}) || {}, day = isDay(req.day) ? req.day : tehranDay(), R = pk2Redo(sg, day), keys = Object.keys(R); if (!keys.length) return r;
    const id = await pk2Svc(db), base = (r.lines || []).filter(l => !(l && /^کاشت مجدد \|/.test(String(l.why || ''))));
    const sur = (r.lines || []).find(l => l && /^کاشت مجدد \|/.test(String(l.why || ''))), payee = sur ? sur.payee : ((r.lines || []).find(l => l && l.payee) || {}).payee || '';
    keys.forEach(k => { const x = R[k]; base.push({ svc: id, name: PK2_SVC, qty: 1, price: x.rp, payee, fee0: 1, why: PK2_RI[x.ri] + ' | ' + [x.m.b, x.m.sys].filter(Boolean).join(' ') + ' | ' + xlSize(x.m) + ' | دندان ' + k + ' | #pk2:' + k }); });
    r.lines = base;
  } catch (e) { console.error('pk2 finSuggest', e && e.message); }
  return r; }; }
/* the automatic invoice drops the price; put the typed tariff back by tooth */
{ const _s = finInvSave; finInvSave = async function (db, req, role) {
  try { const x = req && req.inv; if (req && req.by === 'خودکار' && x && x.plan && !String(x.plan).startsWith('x:') && Array.isArray(x.lines) && x.lines.some(l => l && /#pk2:/.test(String(l.why || '')))) {
    const o = await getRow(db, x.plan); const sg = o ? (parse(o.surg, {}) || {}) : {}, R = pk2Redo(sg, isDay(x.day) ? x.day : tehranDay());
    x.lines.forEach(l => { const m = /#pk2:([A-Z]{2}\d)/.exec(String(l.why || '')); if (m && R[m[1]] && (l.price === '' || l.price === undefined)) { l.price = R[m[1]].rp; l.qty = 1; l.fee0 = 1; } }); } } catch (e) { console.error('pk2 finInvSave', e && e.message); }
  return _s.apply(this, arguments); }; }
