/* ---- m23 (owner, 2026-11-13): lab ↔ prosthesis, four open items of the m22 review: (1) while the prosthesis of a patient is paused the lab only gets a warning on the open orders (it may still build); (2) «اصلاح» on an order the lab has not started is an edit of the order, not a return; (3) a delivery date in the past is stored only after an explicit confirmation; (4) an impression on the day of the surgery is stored only after an explicit confirmation (not asked for the immediate-load types) ---- */
const M23_OPEN = ['new', 'recv', 'making', 'redo'];
/* (1) paused prosthesis → flag on the open lab orders in every list / order sheet (computed, never stored) */
const m23Paused = async db => { const S = {}; try { const { results } = await db.prepare("SELECT id, json_extract(pros,'$.pause.until') u, json_extract(pros,'$.pause.note') n, json_extract(pros,'$.pause.stop') s FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.stage')='pause'").all(); results.forEach(x => { S[x.id] = { until: x.u || '', note: x.n || '', stop: x.s ? 1 : 0 }; }); } catch (e) { console.error('m23 paused', e && e.message); } return S; };
const m23Mark = (S, x) => { if (x && x.plan && S[x.plan] && M23_OPEN.includes(x.st)) { x.data = x.data || {}; x.data.pz = S[x.plan]; } };
{ const _a = prosAct; prosAct = async function (db, req) { const r = await _a.apply(this, arguments);
  try { const op = req && req.op; if (r && r.ok && (op === 'pause' || op === 'resume' || op === 'stop')) { const plan = String(req.id || ''), now = nowIso(), by = tcut(req.by, 60) || '', ops = [];
    const o = await getRow(db, plan), ps = o ? ((parse(o.pros, null) || {}).pause || {}) : {};
    const txt = op === 'pause' ? 'پروتز بیمار متوقف شد' + (ps.until ? '؛ تماس دوباره ' + pr2J(ps.until) : '') + (ps.note ? ' — ' + ps.note : '') + ' (ساخت به تشخیص لابراتوار)' : op === 'stop' ? 'بیمار درمان پروتز را ادامه نمی‌دهد' : 'درمان پروتز بیمار ادامه پیدا کرد';
    for (const l of (await db.prepare("SELECT id, st, log FROM labs WHERE plan=?").bind(plan).all()).results) { if (!M23_OPEN.includes(l.st)) continue; const log = parse(l.log, []) || []; log.push({ st: '', at: now, by, note: txt, lab: 0 }); ops.push(db.prepare('UPDATE labs SET log=? WHERE id=?').bind(JSON.stringify(log.slice(-80)), l.id)); }
    ops.push(lbump(db)); await db.batch(ops); } } catch (e) { console.error('m23 pause', e && e.message); }
  return r; }; }
/* (3) delivery date in the past: only with an explicit confirmation */
const m23DuePast = req => (req && isDay(req.due) && req.due < tehranDay() && !req.duePast) ? { ok: false, duePast: 1, error: 'DUEPAST|' + pr2J(req.due) + '|تاریخ تحویل سفارش لابراتوار (' + pr2J(req.due) + ') گذشته است. اگر عمداً همین تاریخ را می‌خواهید تأیید کنید؛ وگرنه تاریخ تحویل را اصلاح کنید.' } : null;
/* (3) + (4) on a prosthesis session */
{ const _p = prosSess; prosSess = async function (db, req) {
  try { if (req && req.work === 'impr' && !req.sameDay) { const o = await getRow(db, String(req.id || '')); if (o) { const pr = parse(o.pros, null) || {}, sg = parse(o.surg, null) || {}, td = tehranDay();
      const days = (Array.isArray(sg.sessions) ? sg.sessions : []).map(s => s && s.at ? tehranDay(s.at) : '').concat([sg.finishedAt ? tehranDay(sg.finishedAt) : '', sg.lastDay || '']);
      if (days.includes(td) && !['aox', 'tmp1'].includes(pr2Type(pr))) return { ok: false, sameDay: 1, error: 'SAMEDAY||جراحی این بیمار همین امروز ثبت شده است. قالب‌گیری در روز جراحی فقط برای بارگذاری فوری معمول است. اگر واقعاً امروز قالب گرفته شده تأیید کنید.' }; } }
    if (req && req.order && typeof req.order === 'object') { const e = m23DuePast(req);
      if (e) { const joins = req.work !== 'impr' && req.result === 'redo' && await db.prepare("SELECT id FROM labs WHERE plan=? AND st='redo' LIMIT 1").bind(String(req.id || '')).first(); if (!joins) return e; } }
  } catch (e) { console.error('m23 prosSess', e && e.message); }
  return _p.apply(this, arguments);
}; }
