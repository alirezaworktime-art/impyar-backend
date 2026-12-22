/* ---- sec6: helpers for the 2026-10-27 security sweep fixes ---- */
/* R1: money in history titles/details is blanked for doctor and surgery (any run of ≥5 digits, separators allowed) */
function maskMoneyInText(s) {
  return String(s == null ? '' : s).replace(/[0-9۰-۹]{1,3}(?:[,٬][0-9۰-۹]{3})+|[0-9۰-۹]{5,}/g, m => m.replace(/[^0-9۰-۹]/g, '').length >= 5 ? '—' : m);
}
/* X1: a catalog id from the request is kept only when it already exists or is a plain slug */
async function checkCatalogId(db, tb, raw) {
  const v = tcut(raw, 40); if (!v) return '';
  if (/^[a-z0-9-]{1,40}$/.test(v)) return v;
  const o = await db.prepare(`SELECT id FROM ${tb} WHERE id=?`).bind(v).first();
  return o ? v : '';
}
/* A1: backup/import have their own failed-key counter, separate from web logins */
const bkKey = ip => 'failbk:' + ipKey(ip) + ':' + Math.floor(Date.now() / 9e5);
async function isBackupKeyBlocked(db, ip) { return (Number(await kvGet(db, bkKey(ip))) || 0) >= 20; }
async function countBackupKeyFailure(db, ip) { const now = Date.now(); await db.batch([db.prepare(`INSERT INTO kv (k, v, t) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1, t = excluded.t`).bind(bkKey(ip), now), db.prepare(`DELETE FROM kv WHERE k LIKE 'failbk:%' AND t < ?`).bind(now - 36e5)]); }
/* A1: the global counter no longer refuses — it only slows failures down */
async function shouldSlowFailedLogin(db, ip) {
  if ((Number(await kvGet(db, failKeyAll())) || 0) < 200) return false;
  const ips = parse(await kvGet(db, 'attIps'), []) || [], me = ipKey(ip); return !ips.some(x => x.k === me);
}
/* M1: one-time repair — manual payment vouchers (saveMoneyMovement t:'pay', src 'pay', no pays row) voided by syncFinanceVouchers come back as src 'mpay' */
async function repairManualPaymentVouchers(db) {
  if (await kvGet(db, 'sec6a')) return;
  await finInit(db);
  const { results } = await db.prepare(`SELECT id, st FROM fin_doc WHERE src='pay' AND COALESCE(sig,'')='' AND COALESCE(by,'')<>'خودکار' AND (COALESCE(ref,'')='' OR ref NOT IN (SELECT id FROM pays)) AND (st='ok' OR (st='void' AND vby='سیستم' AND vnote='رکورد اصلی حذف شد'))`).all();
  const ops = [];
  for (const d of results) {
    ops.push(db.prepare(`UPDATE fin_doc SET src='mpay', st='ok', vby=NULL, vat=NULL, vnote=NULL WHERE id=?`).bind(d.id), db.prepare('UPDATE fin_line SET live=1 WHERE doc=?').bind(d.id));
  }
  if (results.length) ops.push(db.prepare('INSERT INTO audit (at,user,role,action,target,info,ip) VALUES (?,?,?,?,?,?,?)').bind(nowIso(), 'سیستم', 'system', 'sec6', '', JSON.stringify({ note: 'سندهای پرداخت دستی که همگام‌سازی باطل کرده بود برگردانده شد', n: results.length, restored: results.filter(d => d.st === 'void').length }), ''));
  for (let i = 0; i < ops.length; i += 100) await db.batch(ops.slice(i, i + 100));
  await kvSet(db, 'sec6a', nowIso()).run();
}