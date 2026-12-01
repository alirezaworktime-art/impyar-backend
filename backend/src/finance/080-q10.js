/* ---- q10 (owner, 2026-11-10): account names K70 → K700 and پاد → K10 (lists + old records); cheque payees + … and a typed («سایر») payee ---- */
/* dm1: no account renames */
const Q10_REN = [['پاد', 'K10'], ['K70', 'K700']];
async function q10Mig(db) {
  if (await kvGet(db, 'q10Mig')) return;
  for (const [a, b] of Q10_REN) {
    const ex = await db.prepare(`SELECT id FROM fin_bank WHERE kind='pos' AND name=?`).bind(b).first();
    if (ex) await db.prepare(`UPDATE fin_bank SET active=0 WHERE kind='pos' AND name=?`).bind(a).run(); else await db.prepare(`UPDATE fin_bank SET name=? WHERE kind='pos' AND name=?`).bind(b, a).run();
    await db.prepare(`UPDATE pays SET acct=? WHERE acct=?`).bind(b, a).run();
    await db.prepare(`UPDATE pays SET bank=? WHERE kind='card' AND bank=?`).bind(b, a).run();
    await db.prepare(`UPDATE pays SET note=replace(note, ?, ?) WHERE note LIKE ?`).bind('کارت‌به‌کارت به حساب ' + a + ' ·', 'کارت‌به‌کارت به حساب ' + b + ' ·', '%کارت‌به‌کارت به حساب ' + a + ' ·%').run();
    await db.prepare(`UPDATE pays SET note=substr(note, 1, length(note)-length(?)) || ? WHERE note LIKE ? AND substr(note, -length(?))=?`).bind(a, b, '%کارت‌به‌کارت به حساب ' + a, a, a).run();
  }
  await kvSet(db, 'q10Mig', nowIso()).run();
}
{ const _s = fin1Seed; fin1Seed = async function (db) { const r = await _s.apply(this, arguments); try { await q10Mig(db); } catch (e) { console.error('q10 mig', e && e.message); } return r; }; }
/* a typed payee is accepted (and remembered for the note / payee field); «*» alone is refused */
const q10Payee = req => { const p = req && req.pay; if (!p || p.kind !== 'chq') return ''; const pe = tcut(p.payee, 60); if (!pe) return ''; if (pe === '*') return 'نام گیرنده‌ی چک را بنویسید.'; if (pe.length < 2) return 'نام گیرنده‌ی چک کوتاه است.'; if (!FIN1_PAYEE.includes(pe)) FIN1_PAYEE.push(pe); return ''; };
{ const _a = payAdd; payAdd = async function (db, req) { const e = q10Payee(req); if (e) return { ok: false, error: e }; return _a.apply(this, arguments); }; }
{ const _s = paySet; paySet = async function (db, req, role) { const e = q10Payee(req); if (e) return { ok: false, error: e }; return _s.apply(this, arguments); }; }
