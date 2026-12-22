/* ---- patient link ---- */
function makePatientLinkToken() { const a = new Uint8Array(18); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function patLink(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (req.off) { await db.prepare(`UPDATE plans SET tok=NULL, snap='' WHERE id=?`).bind(o.id).run(); return { ok: true }; }
  const snap = JSON.stringify(req.snap || {}); if (snap.length > 60000) return { ok: false, error: 'اطلاعات لینک بیمار بیش از حد بزرگ است.' };
  const tok = (req.renew || !o.tok) ? makePatientLinkToken() : o.tok;
  await db.prepare('UPDATE plans SET tok=?, snap=? WHERE id=?').bind(tok, snap, o.id).run();
  return { ok: true, tok };
}
async function patientView(db, req) {
  const tok = String(req.tok || '');
  if (!/^[0-9a-f]{36}$/.test(tok)) { await new Promise(r => setTimeout(r, 500)); return { ok: false, error: 'لینک نامعتبر است.' }; }
  const o = await db.prepare('SELECT * FROM plans WHERE tok=?').bind(tok).first();
  if (!o) { await new Promise(r => setTimeout(r, 500)); return { ok: false, error: 'این لینک دیگر فعال نیست؛ با کلینیک تماس بگیرید.' }; }
  const s = await settings(db), td = tehranDay();
  const [ap, py, tk] = await db.batch([
    db.prepare(`SELECT day, time, kind FROM appts WHERE plan=? AND st='set' AND day>=? AND time<>'' ORDER BY day, time`).bind(o.id, td),
    db.prepare(`SELECT kind, part, amount, due, st, at FROM pays WHERE plan=? AND st<>'del' ORDER BY COALESCE(NULLIF(due,''), at)`).bind(o.id),
    db.prepare(`SELECT kind, due FROM tasks WHERE plan=? AND done=0 AND kind IN ('recall') ORDER BY due`).bind(o.id)]);
  const pr = parse(o.pros, null), sg = parse(o.surg, null) || {}, rxr = await db.prepare('SELECT at, items FROM rxlog WHERE plan=? ORDER BY at DESC LIMIT 1').bind(o.id).first();
  const r = { ok: true, rx: rxr ? { at: rxr.at, items: parse(rxr.items, []) } : null, clinic: s.clinic || '', phone: s.phone || '', doctor: s.doctor || '', name: o.name || '', snap: parse(o.snap, {}), status: o.status, jalali: o.jalali || '',
    appts: ap.results, pays: py.results.map(p => ({ kind: p.kind, part: p.part, amount: p.amount, due: p.due, st: p.st, at: (p.at || '').slice(0, 10) })),
    pros: pr ? pr.stage : '', prosType: pr ? getProsthesisType(pr) : '', surgDone: !!sg.finished, recall: tk.results.length ? tk.results[0].due : '',
    total: (await getPatientBalance(db, o)).total, refunded: Number(((await db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st='paid'`).bind(o.id).first()) || {}).s) || 0 };
  /* fix7c B1: the patient page shows what the lab is making instead of going back a step (the earlier returns are ok:false, where this step did nothing) */
  try { if (r && r.ok && r.pros === 'lab') { const o = await db.prepare('SELECT pros FROM plans WHERE tok=?').bind(String(req.tok || '')).first(); const pr = o ? parse(o.pros, null) : null; if (pr && pr.after) r.prosAfter = pr.after; } } catch (e) { }
  return r;
}
