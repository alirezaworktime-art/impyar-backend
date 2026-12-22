/* ---- sec7a: password hashing (PBKDF2-SHA256, salted), shared role passwords in kv ---- */
/* stored format: p2$<iter>$<saltHex>$<hashHex>; legacy values are sha256('ipk|'+pw) and are rewritten to p2 on the next successful login */
const P7_ITER = 100000;
const P7_KV = ['surgery', 'inventory', 'lab', 'manager', 'staff', 'doctor', 'consultant', 'oclin', 'lfdoc', 'lflab', 'lfnazer']; /* oclin: oc1; lfdoc, lflab: lf1; lfnazer: m20 observer */
const P7_SHARED = { staff: 1, doctor: 1, consultant: 1 };
const P7_FIELDS = [['surgPw', 'surgery', 'دستیار جراحی'], ['invPw', 'inventory', 'انباردار'], ['labPw', 'lab', 'لابراتوار'], ['mgrPw', 'manager', 'مدیر'], ['staffPw', 'staff', 'منشی'], ['docPw', 'doctor', 'پزشک'], ['consPw', 'consultant', 'مشاور'], ['ocPw', 'oclin', 'سایر کلینیک‌ها']]; /* ocPw: oc1 */
const bytesToHex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function derivePasswordKey(pw, saltHex, iter) {
  const salt = new Uint8Array(saltHex.match(/../g).map(x => parseInt(x, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pw)), 'PBKDF2', false, ['deriveBits']);
  return bytesToHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
async function hashPassword(pw) { const s = bytesToHex(crypto.getRandomValues(new Uint8Array(16))); return 'p2$' + P7_ITER + '$' + s + '$' + await derivePasswordKey(pw, s, P7_ITER); }
/* short non-unique tag so a personal account can be found without an unsalted hash */
const getPasswordTag = async pw => (await sha('ipk-tag|' + String(pw))).slice(0, 6);
function isSameHashSafe(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
/* 'p2' | 'sha' (legacy, caller upgrades) | '' */
async function checkPasswordHash(pw, stored, shaH) {
  stored = String(stored || ''); if (!stored || !pw) return '';
  const m = /^p2\$(\d{4,7})\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(stored);
  if (m) { const it = Number(m[1]); if (it < 1000 || it > 1000000) return ''; return isSameHashSafe(await derivePasswordKey(pw, m[2], it), m[3]) ? 'p2' : ''; }
  return /^[0-9a-f]{64}$/.test(stored) && isSameHashSafe(shaH || await sha('ipk|' + pw), stored) ? 'sha' : '';
}
async function loadRolePasswords(db) {
  const { results } = await db.prepare(`SELECT k, v FROM kv WHERE k IN (${P7_KV.map(() => '?').join(',')})`).bind(...P7_KV.map(r => 'pw:' + r)).all();
  const o = {}; results.forEach(r => { if (r.v) o[String(r.k).slice(3)] = r.v; });
  /* lf1: the lab-feedback roles fall back to LF_DEF (dm1: no built-in passwords) */
  for (const r of ['lfdoc', 'lflab']) if (!o[r]) o[r] = LF_DEF[r];
  return o;
}
/* login: finds the owner of the password (findPasswordOwner), then applies the observer password, the switched-off shared passwords and the roles of a personal account */
async function loginWithPassword(db, pw) {
  /* m42 */ await initUserRolesColumn(db);
  let r = await findPasswordOwner(db, pw);
  /* m20: observer «Nazer» (role lfnazer) — until the manager sets its password, the first password of user «doctor» of the lab-feedback section opens it */
  if (!(r && r.role)) { try { const s = String(pw || ''); if (s.startsWith('lf|nazer|')) { const K = await loadRolePasswords(db); if (!K.lfnazer) { const alt = 'lf|doctor|' + s.slice(9); if (await checkPasswordHash(alt, LF_DEF.lfdoc, await sha('ipk|' + alt))) r = { role: 'lfnazer', user: null }; } } } catch (e) { } }
  /* m42: a shared password that is switched off no longer opens its cartable; a personal account carries all its roles */
  if (r && r.role && !r.user) { if (M42_SHARED.includes(r.role) && (await loadDisabledSharedPasswords(db))[r.role]) return { role: '', user: null }; return r; }
  if (r && r.user) { const u = await db.prepare('SELECT role, roles FROM users WHERE id=?').bind(r.user.id).first(); const R = u ? listUserRoles(u) : [r.role]; r.user.roles = R.length ? R : [r.role]; if (!r.user.roles.includes(r.role)) r.role = r.user.roles[0]; }
  return r;
}
/* whose password is this: { role, user } — a built-in role password (only while the manager has not set that role's password), a role password set by the manager, or a personal account; an old-format hash is stored again in the p2 format */
async function findPasswordOwner(db, pw) {
  const h = await sha('ipk|' + pw), K = await loadRolePasswords(db);
  let role = PW_HASH[h] || '';
  if (role && K[role]) role = '';
  if (role) return { role, user: null };
  for (const r of P7_KV) { const c = K[r] ? await checkPasswordHash(pw, K[r], h) : ''; if (c) { if (c === 'sha') await kvSet(db, 'pw:' + r, await hashPassword(pw)).run(); return { role: r, user: null }; } }
  const tag = await getPasswordTag(pw);
  const { results } = await db.prepare('SELECT id, name, role, ph FROM users WHERE active=1 AND (pk=? OR ph=?) LIMIT 20').bind(tag, h).all();
  for (const u of results) { const c = await checkPasswordHash(pw, u.ph, h); if (c) { if (c === 'sha') await db.prepare('UPDATE users SET ph=?, pk=? WHERE id=?').bind(await hashPassword(pw), tag, u.id).run(); return { role: u.role, user: { id: u.id, name: u.name } }; } }
  return { role: '', user: null };
}
/* is this plaintext already in use? '' | 'role' (hardcoded or a kv role password) | 'user' (a personal account) */
async function findPasswordClash(db, pw, exceptKv, exceptUser, activeOnly) {
  const h = await sha('ipk|' + pw);
  if (PW_HASH[h]) return 'role';
  const K = await loadRolePasswords(db);
  for (const r of P7_KV) if (r !== exceptKv && K[r] && await checkPasswordHash(pw, K[r], h)) return 'role';
  const tag = await getPasswordTag(pw);
  const { results } = await db.prepare(`SELECT id, ph FROM users WHERE (pk=? OR ph=?) AND id<>?${activeOnly ? ' AND active=1' : ''} LIMIT 50`).bind(tag, h, exceptUser || '').all();
  for (const u of results) if (await checkPasswordHash(pw, u.ph, h)) return 'user';
  return '';
}