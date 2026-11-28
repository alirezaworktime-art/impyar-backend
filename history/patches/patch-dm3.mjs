// patch-dm3 (owner, 2026-11-24): demo.impyar.ir only —
// 1. discharge: the prescription / after-surgery sheet is optional and nothing is printed from the discharge row; «مراقبت‌ها شفاهی» is ticked by default
//    (file number and settlement stay as conditions).
// 2. surgery day: «پزشک دستیار» → a typed, optional «نام دستیار» for the whole day (no second assistant, no per-tooth split); the share of the work
//    that used to go to the assistant (EXT IMPLANT) is suggested for «کلینیک».
// 3. prosthesis session: the tooth chart is a plus (four quadrants), readable in the dark theme.
// 4. after the impression (case goes to the lab) reception gets a booking task at once, so the patient is not lost; when the work arrives and a
//    visit is already booked, no second task is left open.
// 5. «صف من» is gone for reception, plan doctor and doctor (the manager keeps «تابلو»); after login only the tiles are shown.
// 6. no «سایر کلینیک‌ها» login / cartable and no «تعامل لابراتوار و پزشک» (cards, tiles and server actions).
// 7. fictional names instead of role words: main doctor, prosthesis doctor, doctor's account.
// 8. speed: the home page opens from the last copy and is checked in the background (service worker), a new version is announced.
// 9. dark / light: form fields and chips always use the theme colours.
// Usage: node patch-dm3.mjs <ng1 bundle> <out>
import fs from 'node:fs';
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.log('usage: node patch-dm3.mjs <ng1 bundle> <out>'); process.exit(1); }
if (fs.existsSync(out)) { console.log('output exists, not overwriting: ' + out); process.exit(1); }
const NL = String.fromCharCode(10);
const rep = (s, a, b, label, n = 1) => { const c = s.split(a).length - 1; if (c !== n) throw new Error('anchor ' + label + ': ' + c + ' (want ' + n + ')'); return s.split(a).join(b); };
const MAIN = 'دکتر آرش نیک‌منش', PROS = 'دکتر سارا رهنما', ACC = 'حساب دکتر نیک‌منش';

const SW = `/* App shell (dm3, 2026-11-24): the home page opens at once from the last copy and is checked in the background;
   a new version is announced to the page («نسخه‌ی تازه»). Images / manifest: network first, last copy when offline. */
const C = 'implant-plan-v1';
const SHELL = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const tag = r => r ? String(r.headers.get('ETag') || '').replace(/^W\\//, '') : '';
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  const home = r.mode === 'navigate' && /\\/(index\\.html)?$/.test(u.pathname);
  const asset = /\\.(png|webmanifest)$/.test(u.pathname);
  if (!home && !asset) return;
  if (asset) { e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => { if (res.ok) { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); } return res; }).catch(() => caches.match(r).then(m => m || Response.error()))); return; }
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match('./');
    const net = fetch(r, { cache: 'no-cache' }).then(async res => {
      if (res.ok && res.status === 200) { const old = tag(hit), now = tag(res); await c.put('./', res.clone());
        if (hit && old && now && old !== now) { const L = await self.clients.matchAll({ type: 'window' }); L.forEach(w => w.postMessage({ dm3: 'new' })); } }
      return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || Response.error();
  }));
});
`;


const CSS = `
/* dm3 */
.role[data-lrole="oclin"],.role[data-lrole="lfdoc"],.role[data-lrole="lflab"],.role[data-lrole="lf"]{display:none!important}
body.dm3home .wrap>*:not(#tiles){display:none!important}
label:has(>#set_assts){display:none!important}
.pk4teeth{display:grid;grid-template-columns:auto auto;direction:ltr;justify-content:center;gap:0;margin:8px 0}
.pk4q{display:grid;grid-template-columns:repeat(8,minmax(0,34px));gap:3px;direction:ltr;padding:8px;align-items:center}
.pk4q small{grid-column:1/-1;min-width:0;text-align:center;color:var(--muted);font-size:.78rem;direction:rtl}
.pk4q:nth-child(1){border-right:3px solid var(--ink);border-bottom:3px solid var(--ink)}.pk4q:nth-child(2){border-bottom:3px solid var(--ink)}.pk4q:nth-child(3){border-right:3px solid var(--ink)}
.pk4q:nth-child(3) small,.pk4q:nth-child(4) small{order:9}
.pk4q .t{min-width:0;width:100%;min-height:36px;padding:2px 0;background:var(--surface);color:var(--ink);border:1px solid var(--line2);font:inherit;font-weight:700;cursor:pointer}
@media(max-width:640px){.pk4q{grid-template-columns:repeat(8,minmax(0,1fr));gap:2px;padding:5px}.pk4q .t{min-height:34px;font-size:.82rem;border-radius:5px}.pk4b{padding:8px 4px}}
input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]),textarea,select{background-color:var(--sunk);color:var(--ink);border-color:var(--line2)}
input::placeholder,textarea::placeholder{color:var(--muted);opacity:.8}
select option{background:var(--surface);color:var(--ink)}
textarea{overflow-wrap:anywhere}
[data-theme="dark"] .chip[aria-pressed="true"] .cnt{background:rgba(0,0,0,.22);color:var(--accent-ink)}
[data-theme="dark"] .seg button[aria-pressed="true"]{background:var(--accent);color:var(--accent-ink)}
.dm3up{position:fixed;inset-inline:12px;bottom:12px;z-index:9999;display:flex;gap:10px;align-items:center;justify-content:space-between;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:14px;padding:10px 12px;box-shadow:0 6px 24px rgba(0,0,0,.18)}
`;

const JS = `
/* ---------- dm3 (owner, 2026-11-24): demo ---------- */
/* 5 + 6: tiles */
{ const _t = tileList; tileList = function () { return _t.apply(this, arguments).filter(t => !(t.k === 'q' && ROLE !== 'manager') && t.k !== 'lfm' && t.k !== 'lfmr' && t.k !== 'oc') } }
const DM3_HOME = { staff: 1, doctor: 1, surgery: 1 };
function dm3Home() { if (!DM3_HOME[ROLE]) return; TILE = ''; document.body.dataset.tile = ''; document.body.classList.add('dm3home'); try { renderTiles() } catch (e) { } window.scrollTo(0, 0) }
{ const _g = goTile; goTile = function () { document.body.classList.remove('dm3home'); return _g.apply(this, arguments) } }
{ const _s = show; show = function () { if (!window.DM3_IN_HOME) document.body.classList.remove('dm3home'); return _s.apply(this, arguments) } }
{ const _h = home; home = function () { window.DM3_IN_HOME = 1; let r; try { r = _h.apply(this, arguments) } finally { window.DM3_IN_HOME = 0 } try { dm3Home() } catch (e) { console.error('dm3 home', e) } return r } }
try { if (typeof ROLE !== 'undefined' && ROLE && DM3_HOME[ROLE]) dm3Home() } catch (e) { }
/* the header logo / name goes back to the tiles */
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.appbar .brand'); if (b && DM3_HOME[ROLE] && !(typeof dirty !== 'undefined' && dirty)) dm3Home() });
/* 2: one typed assistant for the day */
{ const _a = asstSel; asstSel = function (x) { if (!SURG) return ''; return SOLO.includes(x.id) ? _a.apply(this, arguments) : '' } }
renderAsst = function () { const i = $('sg_asst'); if (i && document.activeElement !== i) i.value = (SURG && SURG.asst) || '' };
document.addEventListener('input', e => { const t = e.target; if (t && t.id === 'sg_asst' && SURG) { SURG.asst = t.value.trim().slice(0, 60); SURG.sa = {}; SURG.sa2 = {}; SURG.st = {} } }, true);
/* 8: a new version of the site */
try { if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => { if (!e.data || e.data.dm3 !== 'new' || document.getElementById('dm3Up')) return; const d = document.createElement('div'); d.id = 'dm3Up'; d.className = 'dm3up'; d.innerHTML = '<span>نسخه‌ی تازه‌ی سایت آماده است.</span><span><button type="button" class="btn sm" id="dm3Re">به‌روزرسانی</button> <button type="button" class="btn ghost sm" id="dm3No">بعداً</button></span>'; document.body.appendChild(d);
  d.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; if (b.id === 'dm3Re') location.reload(); else d.remove() } }) } catch (e) { }
`;

const SRV = `
/* ---- dm3 (owner, 2026-11-24): demo — no «سایر کلینیک‌ها», no «تعامل لابراتوار و پزشک»; booking task after the impression ---- */
{ const _r3 = arc6Route; arc6Route = async function (db, req, role) {
  if (role === 'oclin' || role === 'lfdoc' || role === 'lflab') return { ok: false, error: 'این کارتابل در این نسخه نیست.' };
  const a = String(req && req.action || ''); if (a === 'oc' || a === 'lf' || a === 'lfPw') return { ok: false, error: 'این بخش در این نسخه نیست.' };
  const r = await _r3.apply(this, arguments);
  try { if (a === 'lb' && req.op === 'arrived' && r && r.ok) { const l = await db.prepare('SELECT plan FROM labs WHERE id=?').bind(String(req.lid || '')).first();
    if (l && l.plan && await db.prepare("SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('tryin','rabt','deliv','rscr')").bind(l.plan, tehranDay()).first())
      await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='نوبت از قبل داده شده' WHERE plan=? AND kind='labready' AND done=0").bind(nowIso(), l.plan), bump(db)]); } } catch (e) { console.error('dm3 arrived', e && e.message); }
  return r; }; }
async function dm3Book(db, o, pr, due) { try {
  if (await db.prepare("SELECT id FROM tasks WHERE plan=? AND kind='labready' AND done=0").bind(o.id).first()) return;
  if (await db.prepare("SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('tryin','rabt','deliv','rscr')").bind(o.id, tehranDay()).first()) return;
  const lf = lbFor(pr), to = lf === 'abut' ? 'rabt' : PR2_FOR.includes(lf) ? lf : 'tryin';
  await db.batch([taskIns(db, o, 'labready', tehranDay(), 'نوبت بعدی پروتز را بدهید (کار تا ' + due + ' از لابراتوار می‌رسد)|' + (PR2_AK[to] || 'tryin') + '|' + to), bump(db)]); } catch (e) { console.error('dm3 book', e && e.message); } }
`;

function patchHtml(h) {
  if (!h.includes('lb1 (owner') || h.includes('---------- dm3 (')) throw new Error('needs the ng1 bundle (not yet dm3)');
  // 1. discharge
  h = rep(h, "      ${row(rx,'نسخه و دستورات بعد از جراحی چاپ و تحویل شد',rx?'':'از قالب پزشک، داروها را تیک بزنید و چاپ کنید.',`<button class=\"btn sm${rx?' ghost':''}\" type=\"button\" data-sdrx=\"${esc(x.id)}\" data-sdn=\"${esc(x.name)}\">${rx?'چاپ دوباره':'چاپ نسخه'}</button>`)}" + NL, '', 'rx row');
  h = rep(h, 'care=!!(SDC[x.id]||{}).care;', 'care=(SDC[x.id]||{}).care!==false;', 'care default');
  h = rep(h, "${rx?`<button class=\"btn\" type=\"button\" data-sdgo=\"${esc(x.id)}\"${(care&&!st&&x.fno)?'':' disabled'}>ترخیص</button>`:`<button class=\"btn\" type=\"button\" data-sdall=\"${esc(x.id)}\" data-sdn=\"${esc(x.name)}\"${(care&&!st&&x.fno)?'':' disabled'}>چاپ نسخه و ترخیص</button>`}", "<button class=\"btn\" type=\"button\" data-sdgo=\"${esc(x.id)}\"${(care&&!st&&x.fno)?'':' disabled'}>ترخیص</button>", 'discharge button');
  h = rep(h, "await api('discharge',{id:t.dataset.sdgo,care:!!c.care,", "await api('discharge',{id:t.dataset.sdgo,care:c.care!==false,", 'discharge call');
  h = rep(h, 'برای هر بیمار نسخه و دستورات را چاپ کنید، تسویه و نوبت بعدی را بررسی کنید و «ترخیص» را بزنید.', 'برای هر بیمار شماره پرونده، تسویه و نوبت بعدی را بررسی کنید و «ترخیص» را بزنید.', 'discharge note');
  h = rep(h, 'کار لابراتوار آماده است؛ نوبت تست یا تحویل', 'نوبت بعدی پروتز (بعد از قالب‌گیری یا رسیدن کار لابراتوار)', 'pros booking title');
  // 2. assistant
  h = rep(h, '<div class="grp"><span>پزشک دستیار امروز *</span><div class="chips" id="sgAsst"></div></div>', '<label class="f">نام دستیار (اختیاری)<input id="sg_asst" maxlength="60" autocomplete="off" placeholder="نام دستیار این جلسه"></label><div id="sgAsst" hidden></div>', 'assistant field');
  h = rep(h, 'if(needA&&!SURG.asst){', 'if(false){', 'assistant not required');
  // 7. names
  h = h.split('پزشک اصلی').join(MAIN).split('د. مرتضی پور').join(PROS).split('حساب پزشک').join(ACC);
  h = rep(h, '</style>' + NL + '</head>', CSS + '</style>' + NL + '</head>', 'css');
  h = rep(h, NL + '</body>', NL + '<script>' + JS + '</script>' + NL + '</body>', 'JS');
  return h;
}
const lines = fs.readFileSync(inp, 'utf8').split(NL);
const ai = lines.findIndex(l => l.startsWith('const ASSETS='));
{ let code = lines.map((l, i) => i === ai ? '\u0000' + i : l).join(NL);
  code = rep(code, "  if (!rx || tehranDay(Date.parse(rx.at)) < sg.lastDay) return { ok: false, error: 'اول نسخه و دستورات بعد از جراحی را چاپ کنید.' };" + NL, '  /* dm3: the prescription is optional */' + NL, 'server rx');
  code = rep(code, 'const p = payee(name); const e = r.lines.find(l => l.svc === ext.id', "const p = pe.find(x => x.name === 'کلینیک') || null; /* dm3: to the clinic */ const e = r.lines.find(l => l.svc === ext.id", 'server ext share');
  code = rep(code, "  return r && r.ok ? r.id : '';" + NL + '}' + NL + '{ const _a = prosSess;', "  if (r && r.ok) await dm3Book(db, o, pr, addDays(7));" + NL + "  return r && r.ok ? r.id : '';" + NL + '}' + NL + '{ const _a = prosSess;', 'server lbEnsure');
  code = rep(code, "if (role === 'lfdoc' || role === 'lflab' || role === 'lfnazer') return lfRoute(db, req, role);", "if (role === 'lfdoc' || role === 'lflab' || role === 'lfnazer' || role === 'oclin') return { ok: false, error: 'این کارتابل در این نسخه نیست.' }; if (req.action === 'lf' || req.action === 'lfPw' || req.action === 'oc') return { ok: false, error: 'این بخش در این نسخه نیست.' }; /* dm3 */", 'server roles');
  code = code.split('پزشک اصلی').join(MAIN).split('دکتر مرتضی‌پور').join(PROS).split('حساب پزشک').join(ACC);
  code = rep(code, NL + 'export default {' + NL, NL + SRV + NL + 'export default {' + NL, 'export default');
  const L2 = code.split(NL); for (let i = 0; i < L2.length; i++) { const m = /^\u0000(\d+)$/.exec(L2[i]); if (m) L2[i] = lines[+m[1]]; }
  lines.length = 0; lines.push(...L2); }
const ai2 = lines.findIndex(l => l.startsWith('const ASSETS='));
const A = JSON.parse(lines[ai2].slice('const ASSETS='.length).replace(/;\s*$/, ''));
if (A['/'].d !== A['/index.html'].d) throw new Error('index copies differ');
A['/'].d = A['/index.html'].d = patchHtml(A['/'].d);
if (!A['/sw.js'] || !A['/sw.js'].d.includes("const C = 'implant-plan-v1'")) throw new Error('anchor sw.js');
A['/sw.js'].d = SW;
lines[ai2] = 'const ASSETS=' + JSON.stringify(A) + ';';
fs.writeFileSync(out, lines.join(NL));
console.log('dm3 patched ok');
