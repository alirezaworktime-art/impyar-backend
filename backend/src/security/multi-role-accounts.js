/* ---------- m42 (owner, 2026-11-17): clinic staff accounts — one person may hold several roles with one password and picks the cartable after login
   (request field «as»); the manager may switch off the shared password of a cartable (never the manager's own). Roles: the eight existing ones. ---------- */
const M42_SHARED = ['staff', 'doctor', 'consultant', 'surgery', 'lab', 'inventory'];
let M42_READY = false;
async function initUserRolesColumn(db) { if (M42_READY) return; try { await db.prepare('ALTER TABLE users ADD COLUMN roles TEXT').run(); } catch (e) { } M42_READY = true; }
const m42Roles = u => { let r = []; try { r = JSON.parse((u && u.roles) || '[]'); } catch (e) { } r = (Array.isArray(r) ? r : []).filter(x => USER_ROLES.includes(x)); if (u && USER_ROLES.includes(u.role) && !r.includes(u.role)) r.unshift(u.role); return [...new Set(r)]; };
async function loadDisabledSharedPasswords(db) { try { const o = JSON.parse((await kvGet(db, 'pwoff')) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
/* login: a shared password that is switched off no longer opens its cartable; a personal account carries all its roles */
/* loginWithPassword: folded into security/020-sec7a.js */
/* handle: the m42 ping-roles layer was folded into core/022-xl3.js */
/* userList, userSave: folded into core/003-fix5.js */
/* shared passwords of the cartables: state and switch (manager only) */
async function handleSharedPasswords(db, req) { await initUserRolesColumn(db); const off = await loadDisabledSharedPasswords(db), cnt = {};
  (await db.prepare('SELECT role, roles FROM users WHERE active=1').all()).results.forEach(u => m42Roles(u).forEach(r => { cnt[r] = (cnt[r] || 0) + 1; }));
  if (req.action === 'pwShared') { const role = String(req.role || '');
    if (!M42_SHARED.includes(role)) return { ok: false, error: role === 'manager' ? 'رمز مشترک مدیر همیشه روشن می‌ماند.' : 'این کارتابل رمز مشترکِ قابل خاموش کردن ندارد.' };
    const turnOff = !!req.off;
    if (turnOff && !(cnt[role] > 0) && !req.ack) return { ok: false, error: 'هیچ حساب شخصی فعالی با این نقش نیست. اگر رمز مشترک خاموش شود، تا ساختن حساب شخصی کسی نمی‌تواند وارد این کارتابل شود.' };
    if (turnOff) off[role] = { at: nowIso(), by: tcut(req.by, 60) }; else delete off[role];
    await kvSet(db, 'pwoff', JSON.stringify(off)).run(); PW_CACHE.clear(); req.st = role; req.note = turnOff ? 'رمز مشترک خاموش شد' : 'رمز مشترک روشن شد'; }
  return { ok: true, roles: M42_SHARED, off: Object.fromEntries(M42_SHARED.map(r => [r, off[r] ? 1 : 0])), count: cnt }; }
/* routeEarlyActions: the m42 layer was folded into archive/036-arc6.js */
