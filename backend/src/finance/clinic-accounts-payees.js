/* ---- fin1: the clinic's card readers / accounts, card-to-card destination, cheque kind and payee ---- */
const FIN1_ACC = ['حساب اصلی کلینیک', 'حساب دوم کلینیک', 'حساب دکتر نیک‌منش'];
const FIN1_OLD = [];
const FIN1_PAYEE = ['کلینیک', 'دکتر آرش نیک‌منش'];
const FIN1_CT = { sayad: 'چک صیادی', digi: 'چک دیجیتال' };
async function seedClinicAccounts(db) {
  const r = await seedClinicAccountsCore(db);
  try { await renameOldAccounts(db); } catch (e) { console.error('q10 mig', e && e.message); } /* q10: account renames of the old records (once) — runs also when the seed was done before */
  return r;
}
/* seedClinicAccounts's own seed (called only by seedClinicAccounts) */
async function seedClinicAccountsCore(db) {
  if (await kvGet(db, 'fin1Seed')) return;
  for (const n of FIN1_ACC) { const ex = await db.prepare(`SELECT id FROM fin_bank WHERE kind='pos' AND name=?`).bind(n).first(); if (!ex) await saveFinanceCatalogItem(db, { t: 'bank', x: { name: n, kind: 'pos' } }); }
  for (const n of FIN1_OLD) await db.prepare(`UPDATE fin_bank SET active=0 WHERE kind='pos' AND name=?`).bind(n).run();
  await kvSet(db, 'fin1Seed', nowIso()).run();
}
function describePaymentDestination(p, r) {
  p = p || {}; const parts = [];
  if (r.kind === 'card' && !r.pos) { const a = FIN1_ACC.includes(p.acct) ? p.acct : ''; if (a) { r.bank = a; parts.push('کارت‌به‌کارت به حساب ' + a); } }
  if (r.kind === 'chq') { if (FIN1_CT[p.ctype]) parts.push(FIN1_CT[p.ctype]); if (FIN1_PAYEE.includes(p.payee)) parts.push('در وجه ' + p.payee); }
  if (parts.length) r.note = tcut(parts.concat(r.note ? [r.note] : []).join(' · '), 300);
  return r;
}
