/* ---- pk4 (owner request, 2026-11-09): prosthesis session = the 12 step types of the paper file; teeth (abutment / pontic), «مجدد» free, cement brand, amount for accounting ---- */
const PK4_TY = { impr: 'قالب‌گیری ایمپلنت', crimpr: 'قالب‌گیری روکش دندانی', rscr: 'امتحان رزین پیچ‌شونده', rabt: 'امتحان رزین اباتمنت', deliv: 'تحویل روکش', cem: 'چسب مجدد', fix: 'اصلاح روکش', ng: 'قالب‌گیری نایت‌گارد', essix: 'قالب‌گیری Essix', pmma: 'قالب‌گیری PMMA', sgd: 'قالب‌گیری سرجیکال گاید', pmmail: 'قالب‌گیری PMMA ایمدیت لود' };
const PK4_TEETH = { impr: 1, crimpr: 1, rscr: 1, rabt: 1, deliv: 1 }, PK4_CEM = { kerr: 'Kerr', gc: 'GC', pc: 'PC' };
Object.keys(PK4_TY).forEach(k => { L5_W[k] = PK4_TY[k]; }); delete L5_W.other;
const pk4Num = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[^\d.]/g, ''))); return Number.isFinite(n) && n > 0 && n <= 1e13 ? n : 0; };
const pk4Pt = pt => { const o = {}; if (pt && typeof pt === 'object') Object.keys(pt).slice(0, 40).forEach(k => { if (/^[UL][RL][1-8]$/.test(k) && (pt[k] === 'a' || pt[k] === 'p')) o[k] = pt[k]; }); return o; };
const pk4Roles = pt => { const a = Object.keys(pt).filter(t => pt[t] === 'a'), p = Object.keys(pt).filter(t => pt[t] === 'p'); return (a.length ? 'پایه ' + a.join('، ') : '') + (a.length && p.length ? ' · ' : '') + (p.length ? 'پونتیک ' + p.join('، ') : ''); };
{ const _p = prosSess; prosSess = async function (db, req) {
  const ty = PK4_TY[req && req.work] ? req.work : ''; if (!ty) return _p.apply(this, arguments);
  const x = { ty, pt: PK4_TEETH[ty] ? pk4Pt(req.pt) : {}, redo: !!PK4_TEETH[ty] && !!req.redo, cem: ty === 'cem' ? (PK4_CEM[req.cem] ? req.cem : '') : '', amt: pk4Num(req.amt) };
  if (PK4_TEETH[ty] && !Object.keys(x.pt).length) { try { const o0 = await getRow(db, req.id); const pr0 = parse(o0 && o0.pros, null); if (pr0 && pr0.map) x.pt = pk4Pt(pr0.map); } catch (e) { } if (!Object.keys(x.pt).length) return { ok: false, error: 'دندان‌های پایه / پونتیک این جلسه را بزنید.' }; }
  if (ty === 'cem' && !x.cem) return { ok: false, error: 'نوع چسب را انتخاب کنید (Kerr / GC / PC).' };
  if (x.redo) x.amt = 0;
  if (Object.keys(x.pt).length) { try { const o0 = await getRow(db, req.id); const pr0 = parse(o0 && o0.pros, null); if (pr0 && pr0.stage && !(pr0.map && Object.keys(pr0.map).length)) await prosMap(db, { id: o0.id, map: Object.assign({}, x.pt), by: tcut(req.by, 60) || 'پزشک' }); } catch (e) { console.error('pk4 map', e && e.message); } }
  const r = await _p.call(this, db, Object.assign({}, req, { work: ty === 'crimpr' ? 'impr' : ty }));
  if (!(r && r.ok)) return r;
  try { const o = await getRow(db, req.id); const pr = parse(o && o.pros, null); if (!pr || !Array.isArray(pr.sess) || !pr.sess.length) return r;
    const last = pr.sess[pr.sess.length - 1]; Object.assign(last, { work: ty, ty, pt: x.pt, redo: x.redo ? 1 : 0, cem: x.cem, amt: x.amt }); pr.lastSess = last;
    if (Object.keys(x.pt).length && !(pr.map && Object.keys(pr.map).length)) pr.map = Object.assign({}, x.pt);
    const ex = [Object.keys(x.pt).length ? pk4Roles(x.pt) : '', x.redo ? 'مجدد (رایگان)' : '', x.cem ? 'چسب ' + PK4_CEM[x.cem] : '', x.amt ? 'مبلغ ' + x.amt : ''].filter(Boolean).join(' · ');
    const lg = pr.log && pr.log[pr.log.length - 1]; if (lg && /^جلسه‌ی پروتز: /.test(String(lg.note || ''))) lg.note = 'جلسه‌ی پروتز: ' + PK4_TY[ty] + String(lg.note).slice(('جلسه‌ی پروتز: ' + L5_W[ty === 'crimpr' ? 'impr' : ty]).length) + (ex ? ' · ' + ex : '');
    await db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), o.id).run();
  } catch (e) { console.error('pk4 prosSess', e && e.message); }
  return r; }; }
/* accounting: one line per typed session of the day (replaces the old impression / delivery / try-in lines of that day) */
const PK4_SVC = { impr: ['قالبگیری پایه', 'قالبگیری پوینتیک', 'قالبگیری مجدد پایه', 'قالبگیری مجدد پوینتیک'], deliv: ['تحویل پایه', 'تحویل پوینتیک', 'تحویل مجدد پایه', 'تحویل مجدد پوینتیک'], crimpr: ['قالبگیری روکش دندانی'], rscr: ['امتحان رزین'], rabt: ['امتحان رزین اباتمنت'], cem: ['چسب مجدد'], fix: ['اصلاحیه'], ng: ['قالبگیری نایت‌گارد'], essix: ['قالبگیری پایه ESSIX- PMMA'], pmma: ['قالبگیری پایه ESSIX- PMMA'], sgd: ['قالبگیری سرجیکال گاید'], pmmail: ['قالبگیری PMMA ایمدیت لود'] };
async function pk4Svc(db, name, cat, rule) { let s = await db.prepare('SELECT id, name FROM fin_svc WHERE name=?').bind(name).first(); if (s) return s;
  const id = 'svpk4' + Buffer.from(name).toString('hex').slice(0, 24); await db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,1)').bind(id, name, cat || 'p', 0, rule || 'doctor', 995).run(); return { id, name }; }
{ const _f = finSuggest; finSuggest = async function (db, req) {
  const r = await _f.apply(this, arguments); if (!r || r.ok === false) return r;
  try { const o = await getRow(db, req.id); if (!o) return r; const pr = parse(o.pros, null); const day = isDay(req.day) ? req.day : tehranDay();
    const S = (pr && Array.isArray(pr.sess) ? pr.sess : []).filter(s => s && s.ty && PK4_TY[s.ty] && tehranDay(s.at) === day); if (!S.length) return r;
    const old = new Set(['قالبگیری پایه', 'قالبگیری پوینتیک', 'قالبگیری مجدد پایه', 'قالبگیری مجدد پوینتیک', 'تحویل پایه', 'تحویل پوینتیک', 'تحویل مجدد پایه', 'تحویل مجدد پوینتیک', 'امتحان رزین', 'امتحان رزین اباتمنت']);
    const lines = (r.lines || []).filter(l => !old.has(l.name) && !/#pk4/.test(String(l.why || '')));
    const pe = (await db.prepare('SELECT id, name, kind FROM fin_payee WHERE active=1').all()).results, s0 = await settings(db), h = (parse(o.data, {}) || {}).h || {};
    const payee = n => { const k = normN(n); return k ? pe.find(p => normN(p.name) === k || (k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name))))) : null; };
    const clinic = pe.find(p => p.kind === 'clinic'), docDef = payee(s0.prosDoc) || payee(h.doc) || null;
    for (const s of S) { const who = payee(s.by) || docDef, pt = s.pt || {}, na = Object.values(pt).filter(v => v === 'a').length, np = Object.values(pt).filter(v => v === 'p').length, N = PK4_SVC[s.ty] || [], tag = '#pk4:' + (s.amt ? 'amt=' + s.amt : s.redo ? 'amt=0' : 'cat');
      const why = PK4_TY[s.ty] + (Object.keys(pt).length ? ' | ' + pk4Roles(pt) : '') + (s.redo ? ' | مجدد' : '') + (s.cem ? ' | چسب ' + (PK4_CEM[s.cem] || s.cem) : '') + ' | ' + tag;
      const first = (pr.sess || []).find(z => z && z.ty === s.ty && !z.redo), init = first ? (payee(first.by) || docDef) : null;
      const push = async (name, qty, rule) => { if (!qty) return; const sv = await pk4Svc(db, name, 'p', rule); const l = { svc: sv.id, name: sv.name, qty, payee: who ? who.id : '', why }; if (rule === 'clinic') l.init = (init || who || clinic || {}).id || ''; if (s.amt) { l.price = Math.round(s.amt / qty); l.amtFix = s.amt; } if (s.redo && !(s.re2 && s.amt)) { l.price = 0; l.amtFix = 0; l.fee0 = 1; } lines.push(l); };
      if (s.ty === 'impr' || s.ty === 'deliv' || s.ty === 'deliv2') { if (s.amt) await push(N[0], Math.max(1, na) , 'doctor'); else { await push(s.redo ? N[2] : N[0], Math.max(1, na), s.redo ? 'clinic' : 'doctor'); await push(s.redo ? N[3] : N[1], np, s.redo ? 'clinic' : 'doctor'); } }
      else await push(N[0], 1, 'doctor'); }
    r.lines = lines;
  } catch (e) { console.error('pk4 finSuggest', e && e.message); }
  return r; }; }
/* the automatic invoice drops the price: put the typed amount (or 0 for «مجدد») back */
{ const _s = finInvSave; finInvSave = async function (db, req, role) {
  try { const x = req && req.inv; if (req && req.by === 'خودکار' && x && Array.isArray(x.lines)) x.lines.forEach(l => { const m = /#pk4:amt=(\d+)/.exec(String(l && l.why || '')); if (m) { const a = Number(m[1]), q = Math.max(1, Number(l.qty) || 1); l.price = Math.round(a / q); l.amtFix = a; if (!a) l.fee0 = 1; } }); } catch (e) { console.error('pk4 finInvSave', e && e.message); }
  return _s.apply(this, arguments); }; }












