/* ---- fix6a (owner, 2026-11-04): prosthesis path in the owner's order (impression → lab → resin → lab → resin abutment → lab → final);
   an approved test waits at «لابراتوار» for the next order and the clinic's earlier lab piece is closed; «سفارش لاب ثبت نشده» list;
   undo only the newest change of a patient; the «کار لابراتوار آماده» task closes on delivery; delivery with lab work still open asks first ---- */
const F6_PATH = ['heal', 'impr', 'lab', 'tryin', 'rabt', 'frame', 'deliv', 'done'];
PR2_PATH.fix.splice(0, PR2_PATH.fix.length, ...F6_PATH);
PR2_PATH.tmp1.splice(0, PR2_PATH.tmp1.length, 'tmpd', ...F6_PATH);
const F6_DEFSKIP = { fix: ['frame'], tmp1: ['frame'], aox: [], ovd: [] };
const F6_LABOPEN = "st IN ('new','recv','making','redo')";
/* after an approved (or skipped) test the next piece is always made by the lab */
pr2Next = (orig => function (t, st) {
  const n = orig(t, st);
  if (!n || !PR2_TEST.includes(st) || n.st === 'lab' || n.st === 'done') return n;
  const P = pr2Path(t); let j = P.indexOf(st) + 1;
  while (j < P.length - 1 && (P[j] === 'lab' || (F6_DEFSKIP[t] || []).includes(P[j]))) j++;
  return { st: 'lab', for: P[j] };
})(pr2Next);
/* the tested piece the lab sent («ready») is taken over when the test is approved, so the next step gets its own order */
prosAct00 = (orig => async function (db, req) {
  const op = String(req.op || '');
  if (op === 'ok' || op === 'skip') {
    const o = await getRow(db, req.id), pr = o ? parse(o.pros, null) : null;
    if (pr && pr.stage && PR2_TEST.includes(pr.stage)) {
      const t = pr2Type(pr), valid = op === 'ok' ? pr2Path(t).includes(pr.stage) : (PR2_OPT[t] || []).includes(pr.stage), n = valid ? pr2Next(t, pr.stage) : null;
      if (n && n.st === 'lab') {
        const rd = (await db.prepare(`SELECT id, log FROM labs WHERE plan=? AND st='ready'`).bind(o.id).all()).results, now = nowIso();
        const ops = rd.map(l => { const lg = parse(l.log, []) || []; lg.push({ st: 'done', at: now, by: tcut(req.by, 60), note: 'تست تأیید شد؛ کار تحویل کلینیک شد', lab: 0 }); return db.prepare(`UPDATE labs SET st='done', upd=?, log=? WHERE id=? AND st='ready'`).bind(now, JSON.stringify(lg.slice(-80)), l.id); });
        if (ops.length) { ops.push(lbump(db)); await db.batch(ops); }
      }
    }
  }
  return orig(db, req);
})(prosAct00);
/* «سفارش لاب ثبت نشده»: prosthesis at «لابراتوار» with no order the lab is working on */
async function f6NoOrd(db) {
  const r = await db.prepare(`SELECT id, name, data, pros FROM plans WHERE pros IS NOT NULL AND json_valid(pros) AND json_extract(pros,'$.stage')='lab' AND COALESCE(queue,'') NOT IN ('lost') AND id NOT IN (SELECT plan FROM labs WHERE ${F6_LABOPEN} AND plan IS NOT NULL)`).all();
  return r.results.map(o => { const pr = parse(o.pros, {}) || {}; return { id: o.id, name: o.name, phone: (((parse(o.data, {}) || {}).h) || {}).phone || '', days: pr.at ? Math.floor((Date.now() - Date.parse(pr.at)) / 864e5) : 0, after: pr.after || '', redo: pr.after && pr.redo ? (pr.redo[pr.after] || 0) : 0, repair: pr.repair ? 1 : 0, type: pr2Type(pr) }; });
}
queue = (orig => async function (db, ver, role) {
  const out = await orig.apply(this, arguments);
  if (out && out.ok !== false && !out.same && (role === 'staff' || role === 'surgery')) { try { const L = await f6NoOrd(db); if (role === 'surgery') out.labNeed = L.map(x => { const y = Object.assign({}, x); delete y.phone; return y; }); else out.f6no = L; } catch (e) { console.error('fix6a noOrd', e && e.message); } }
  return out;
})(queue);
/* history: only the newest change of a patient can be undone */
async function f6Newest(db, plan) { return db.prepare(`SELECT id FROM events WHERE plan=? AND undone=0 AND kind<>'evUndo' ORDER BY at DESC, rowid DESC LIMIT 1`).bind(plan).first(); }
evUndo = (orig => async function (db, req) {
  const e = await db.prepare('SELECT id, plan, undone FROM events WHERE id=?').bind(String(req.eid || '')).first();
  if (e && e.plan && !e.undone) { const nw = await f6Newest(db, e.plan); if (nw && nw.id !== e.id) return { ok: false, error: 'بعد از این مورد تغییر دیگری برای همین بیمار ثبت شده است؛ فقط آخرین تغییر را می‌شود برگرداند.' }; }
  return orig(db, req);
})(evUndo);
events = (orig => async function (db, req, role) {
  const out = await orig.apply(this, arguments);
  if (out && out.ok && Array.isArray(out.items)) { const nw = await f6Newest(db, String(req.id || '')); out.items.forEach(x => { if (!nw || x.id !== nw.id) x.canUndo = 0; }); }
  return out;
})(events);
/* delivered by any path → the «کار لابراتوار آماده» task is closed */
prosSet = (orig => async function (db, req) {
  const r = await orig(db, req);
  if (r && r.ok && r.pros && r.pros.stage === 'done') { const id = String(req.id || ''); const c = await closeTasks(db, id, ['labready'], 'پروتز تحویل شد').run(); if (c && c.meta && c.meta.changes) await bump(db).run(); }
  return r;
})(prosSet);
/* delivery while the lab is still making an order: ask first (the reply «F6LAB|n|…» opens a confirmation; «labAck» continues) */
async function f6DelivAsk(db, req) {
  const a = req.action; let plan = '';
  if (a === 'apptSet') { if (req.st !== 'done' || req.sms) return null; const ap = await db.prepare('SELECT plan, kind FROM appts WHERE id=?').bind(String(req.aid || '')).first(); if (!ap || ap.kind !== 'deliv' || !ap.plan) return null; plan = ap.plan; }
  else if (a === 'prosSess') { if (req.work !== 'deliv') return null; plan = String(req.id || ''); }
  else if (a === 'prosSet') { if (req.stage !== 'done') return null; plan = String(req.id || ''); }
  else return null;
  const o = await getRow(db, plan), pr = o ? parse(o.pros, null) : null; if (!pr || !pr.stage) return null;
  if (['done', 'fail', 'pause', 'tmpd', 'heal', 'tmpx'].includes(pr.stage) || (a === 'apptSet' && PR2_TEST.includes(pr.stage))) return null;
  const L = (await db.prepare(`SELECT no FROM labs WHERE plan=? AND ${F6_LABOPEN}`).bind(plan).all()).results; if (!L.length) return null;
  const nos = L.map(x => x.no ? '#' + x.no : '').filter(Boolean).join('، ');
  return { ok: false, error: 'F6LAB|' + L.length + '|' + (L.length > 1 ? L.length + ' سفارش لابراتوار' : 'سفارش لابراتوار') + (nos ? ' (' + nos + ')' : '') + ' این بیمار هنوز در دست ساخت است. با ثبت «تحویل شد» این سفارش‌ها بسته می‌شوند.' };
}
fx4Gate = (orig => async function (db, req, role) {
  if (!req.labAck) { try { const ask = await f6DelivAsk(db, req); if (ask) return ask; } catch (e) { console.error('fix6a deliv', e && e.message); } }
  return orig.apply(this, arguments);
})(fx4Gate);
