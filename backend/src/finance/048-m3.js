/* ---- M3: the collected cheque goes into the bank account of its payee ---- */
let FX7_PACC = {}, FX7_LOCK = '';
const fx7PchqAcc = (p, sd) => { const a = p && p.payee && FX7_PACC[p.payee]; return a && !(FX7_LOCK && sd <= FX7_LOCK) ? a : ''; };
const fx7PchqSig = (p, sd) => { const a = fx7PchqAcc(p, sd); return a ? '|' + a : ''; };
{ const _fsy = finSync; finSync = async (db, force) => {
  if (!force && Date.now() - FIN_SYNC_AT < 5000) return;
  await fx7Init(db);
  try { const m = {}; (await db.prepare(`SELECT name, acc FROM fin_bank WHERE kind='bank' AND active=1`).all()).results.forEach(b => { if (!m[b.name]) m[b.name] = b.acc; }); FX7_PACC = m; FX7_LOCK = (await finSet(db)).lockDay || ''; } catch (e) { }
  return _fsy(db, force); }; }
