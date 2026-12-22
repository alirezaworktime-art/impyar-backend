/* reception: the re-implant appointment one week ahead shows in «صف من» (book task with a future due is listed from 7 days before) */
/* accounting suggestions: assistants' extractions per assistant; sedation only when recorded as a name */
async function finSuggest(db, req) {
  const r = await finSuggestBase(db, req); if (!r || r.ok === false) return r;
  try {
    const o = await getRow(db, req.id), day = isDay(req.day) ? req.day : tehranDay(), sg = o ? parse(o.surg, {}) || {} : {};
    const pe = (await db.prepare('SELECT * FROM fin_payee WHERE active=1').all()).results, sv = (await db.prepare('SELECT * FROM fin_svc WHERE active=1').all()).results;
    const payee = n => { const k = normN(n); return k ? pe.find(p => normN(p.name) === k || (k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name))))) : null; };
    const byName = n => sv.find(x => normN(x.name) === normN(n));
    r.lines = (r.lines || []).filter(l => !(/^سدیشن/.test(l.name) && l.why === 'سدیشن' && !l.payee));
    await initExcelTables(db); const W = (await db.prepare('SELECT w.*, s.name sname FROM xl_work w LEFT JOIN fin_svc s ON s.id=w.svc WHERE w.plan=? AND w.day=? AND w.del=0 ORDER BY w.at').bind(String(req.id), day).all()).results;
    W.forEach(w => { if (!w.sname) return; r.lines.push({ svc: w.svc, name: w.sname, qty: Number(w.qty) || 1, payee: w.doc || '', init: w.init || '', why: 'کار امروز' + (w.note ? ' · ' + w.note : '') }); });
    const ext = byName('EXT IMPLANT');
    for (const ses of (sg.sessions || [])) {
      if (tehranDay(ses.at) !== day) continue;
      if (typeof ses.sa === 'string' && ses.sa) { const x = byName('سدیشن 1'), p = payee(ses.sa); if (x && !r.lines.some(l => l.svc === x.id)) r.lines.push({ svc: x.id, name: x.name, qty: 1, payee: p ? p.id : '', why: 'سدیشن' }); }
      const w = groupSurgeryUnitsByAssistant(ses, 'ext'); if (!w || !ext) continue;
      Object.entries(w).forEach(([name, keys]) => { if (!keys.length) return; const p = pe.find(x => x.name === 'کلینیک') || null; /* dm3: to the clinic */ const e = r.lines.find(l => l.svc === ext.id && l.payee === (p ? p.id : '')); if (e) e.qty += keys.length; else r.lines.push({ svc: ext.id, name: ext.name, qty: keys.length, payee: p ? p.id : '', why: 'کشیدن دندان (' + name + ')' }); });
    }
  } catch (e) { console.error('p5 finSuggest', e && e.message); }
  /* pk1: the surgical guide: one line on the day of the first surgery session (qty = jaws, price per jaw as typed by the consultant) */
  pk1: try { const o = await getRow(db, req.id); if (!o) break pk1; const d = parse(o.data, {}) || {}, sg = parse(o.surg, {}) || {}, g = pk1Sgd(d);
    if (!g) break pk1; const day = isDay(req.day) ? req.day : tehranDay(), first = (sg.sessions || [])[0]; if (!first || tehranDay(first.at) !== day) break pk1;
    const id = await ensureSurgicalGuideService(db); if ((r.lines || []).some(l => l.svc === id)) break pk1;
    const s = await settings(db), pe = (await db.prepare('SELECT id, name FROM fin_payee WHERE active=1').all()).results, nm = normN(first.by || s.surgeon || (d.h || {}).doc || ''), who = pe.find(p => normN(p.name) === nm) || pe.find(p => nm && nm.length > 3 && (normN(p.name).includes(nm) || nm.includes(normN(p.name)))) || null;
    r.lines = (r.lines || []).concat([{ svc: id, name: PK1_SVC, qty: g.n, price: g.a, payee: who ? who.id : '', why: 'گاید جراحی — ' + ({ U: 'فک بالا', L: 'فک پایین', B: 'هر دو فک' })[g.j] + ' (مبلغ مشاور)' }]);
  } catch (e) { console.error('pk1 finSuggest', e && e.message); }
  /* pk2: accounting line of a re-implant = service «کاشت مجدد» at the tariff typed on the surgery day (first / second), doctor fee 0 */
  pk2: try { const o = await getRow(db, req.id); if (!o) break pk2; const sg = parse(o.surg, {}) || {}, day = isDay(req.day) ? req.day : tehranDay(), R = pk2Redo(sg, day), keys = Object.keys(R); if (!keys.length) break pk2;
    const id = await ensureReimplantService(db), base = (r.lines || []).filter(l => !(l && /^کاشت مجدد \|/.test(String(l.why || ''))));
    const sur = (r.lines || []).find(l => l && /^کاشت مجدد \|/.test(String(l.why || ''))), payee = sur ? sur.payee : ((r.lines || []).find(l => l && l.payee) || {}).payee || '';
    keys.forEach(k => { const x = R[k]; base.push({ svc: id, name: PK2_SVC, qty: 1, price: x.rp, payee, fee0: 1, why: PK2_RI[x.ri] + ' | ' + [x.m.b, x.m.sys].filter(Boolean).join(' ') + ' | ' + xlSize(x.m) + ' | دندان ' + k + ' | #pk2:' + k }); });
    r.lines = base;
  } catch (e) { console.error('pk2 finSuggest', e && e.message); }
  /* pk4: accounting: one line per typed prosthesis session of the day (replaces the old impression / delivery / try-in lines of that day) */
  pk4: try { const o = await getRow(db, req.id); if (!o) break pk4; const pr = parse(o.pros, null); const day = isDay(req.day) ? req.day : tehranDay();
    const S = (pr && Array.isArray(pr.sess) ? pr.sess : []).filter(s => s && s.ty && PK4_TY[s.ty] && tehranDay(s.at) === day); if (!S.length) break pk4;
    const old = new Set(['قالبگیری پایه', 'قالبگیری پوینتیک', 'قالبگیری مجدد پایه', 'قالبگیری مجدد پوینتیک', 'تحویل پایه', 'تحویل پوینتیک', 'تحویل مجدد پایه', 'تحویل مجدد پوینتیک', 'امتحان رزین', 'امتحان رزین اباتمنت']);
    const lines = (r.lines || []).filter(l => !old.has(l.name) && !/#pk4/.test(String(l.why || '')));
    const pe = (await db.prepare('SELECT id, name, kind FROM fin_payee WHERE active=1').all()).results, s0 = await settings(db), h = (parse(o.data, {}) || {}).h || {};
    const payee = n => { const k = normN(n); return k ? pe.find(p => normN(p.name) === k || (k.length > 3 && (normN(p.name).includes(k) || k.includes(normN(p.name))))) : null; };
    const clinic = pe.find(p => p.kind === 'clinic'), docDef = payee(s0.prosDoc) || payee(h.doc) || null;
    for (const s of S) { const who = payee(s.by) || docDef, pt = s.pt || {}, na = Object.values(pt).filter(v => v === 'a').length, np = Object.values(pt).filter(v => v === 'p').length, N = PK4_SVC[s.ty] || [], tag = '#pk4:' + (s.amt ? 'amt=' + s.amt : s.redo ? 'amt=0' : 'cat');
      const why = PK4_TY[s.ty] + (Object.keys(pt).length ? ' | ' + pk4Roles(pt) : '') + (s.redo ? ' | مجدد' : '') + (s.cem ? ' | چسب ' + (PK4_CEM[s.cem] || s.cem) : '') + ' | ' + tag;
      const first = (pr.sess || []).find(z => z && z.ty === s.ty && !z.redo), init = first ? (payee(first.by) || docDef) : null;
      const push = async (name, qty, rule) => { if (!qty) return; const sv = await ensureProsthesisService(db, name, 'p', rule); const l = { svc: sv.id, name: sv.name, qty, payee: who ? who.id : '', why }; if (rule === 'clinic') l.init = (init || who || clinic || {}).id || ''; if (s.amt) { l.price = Math.round(s.amt / qty); l.amtFix = s.amt; } if (s.redo && !(s.re2 && s.amt)) { l.price = 0; l.amtFix = 0; l.fee0 = 1; } lines.push(l); };
      if (s.ty === 'impr' || s.ty === 'deliv' || s.ty === 'deliv2') { if (s.amt) await push(N[0], Math.max(1, na) , 'doctor'); else { await push(s.redo ? N[2] : N[0], Math.max(1, na), s.redo ? 'clinic' : 'doctor'); await push(s.redo ? N[3] : N[1], np, s.redo ? 'clinic' : 'doctor'); } }
      else await push(N[0], 1, 'doctor'); }
    r.lines = lines;
  } catch (e) { console.error('pk4 finSuggest', e && e.message); }
  return r;
}
/* MR.asst (manager report per assistant): folded into manager/006-mgr2.js */
