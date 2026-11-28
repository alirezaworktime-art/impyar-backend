// patch-dm4 (owner, 2026-11-24): demo.impyar.ir only — one «مالی» section.
// Layout only: every finance screen that was a separate tile (مالی، گزارش پزشکان، تعرفه و سهم پزشکان، حسابداری کامل، صندوق و هزینه،
// دفتر اکسل، چک‌های سررسید، «بیشتر ▾») is reached from ONE tile «مالی» with ONE side menu, grouped by subject.
// No screen, no calculation and no server code is changed: the server part of the bundle stays byte-for-byte the same (checked below).
// Each role sees only what it could open before (the accountant gets no «صندوق و هزینه» / «گزارش پزشکان» / «تعرفه و سهم»).
// Usage: node patch-dm4.mjs <dm3 bundle> <out>
import fs from 'node:fs';
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.log('usage: node patch-dm4.mjs <dm3 bundle> <out>'); process.exit(1); }
if (fs.existsSync(out)) { console.log('output exists, not overwriting: ' + out); process.exit(1); }
const NL = String.fromCharCode(10);
const rep = (s, a, b, label, n = 1) => { const c = s.split(a).length - 1; if (c !== n) throw new Error('anchor ' + label + ': ' + c + ' (want ' + n + ')'); return s.split(a).join(b); };

const CSS = `
/* ---------- dm4: one finance section, one side menu ---------- */
.dm4sh:not([hidden]){display:grid!important;grid-template-columns:218px minmax(0,1fr);column-gap:14px;row-gap:0;align-items:start}
.dm4sh>*{grid-column:2;min-width:0}
.dm4sh>#dm4Nav{grid-column:1;grid-row:1/span 6;position:sticky;top:8px;max-height:calc(100vh - 16px);overflow-y:auto;display:block;padding:8px}
.dm4sh>#finNav{display:none!important}
#dm4Nav .dm4hd{font-weight:800;font-size:1rem;padding:4px 10px 8px;color:var(--ink)}
#dm4Nav .dm4bd{display:flex;flex-direction:column;gap:2px}
#dm4Nav .dm4g{font-size:.74rem;font-weight:700;color:var(--muted);padding:10px 10px 3px;letter-spacing:0}
#dm4Nav .fnb{width:100%;white-space:normal;line-height:1.5}
#dm4Nav details{margin-top:6px;border-top:1px solid var(--line);padding-top:4px}
#dm4Nav summary{cursor:pointer;font-size:.8rem;font-weight:700;color:var(--muted);padding:8px 10px;border-radius:9px;list-style-position:inside}
#dm4Nav summary:hover{background:var(--sunk)}
#dm4Nav details>div{display:flex;flex-direction:column;gap:2px}
#dm4Nav .dm4tg{display:none}
body[data-role="manager"] .m1links,body[data-role="accountant"] .m1links{display:none}
@media(max-width:900px){
.dm4sh:not([hidden]){grid-template-columns:minmax(0,1fr)}
.dm4sh>*,.dm4sh>#dm4Nav{grid-column:1}
.dm4sh>#dm4Nav{grid-row:auto;position:static;max-height:none;margin-bottom:10px;flex-direction:column;white-space:normal;overflow:visible}
#dm4Nav .dm4hd{display:none}
#dm4Nav .dm4tg{display:flex;width:100%;align-items:center;justify-content:space-between;gap:8px;font:inherit;font-weight:700;font-size:.92rem;border:0;background:none;color:var(--ink);padding:8px 10px;cursor:pointer;text-align:right}
#dm4Nav .dm4tg small{color:var(--muted);font-weight:400}
#dm4Nav:not(.open) .dm4bd{display:none}
}
@media print{#dm4Nav{display:none!important}.dm4sh:not([hidden]){display:block!important}}
`;

const JS = `
/* ---------- dm4 (owner, 2026-11-24): one «مالی» section with one side menu; layout only ---------- */
const DM4 = { chq: false };
const DM4_HIDE = ['fin', 'acc', 'xl', 'chq', 'dr', 'm43', 'm1more'];
const DM4_VIEWS = ['viewM1', 'viewDr', 'viewFin', 'viewAcc'];
const dm4On = () => ROLE === 'manager' || ROLE === 'accountant';
function dm4Menu() { const mg = ROLE === 'manager';
  return { main: [
    ['مرور', [['m1:rcv', 'خلاصه و دریافتی‌ها'], ['f:dash', 'داشبورد مالی']]],
    ['بیماران', [['f:inv', 'صورتحساب‌ها'], ['f:rcv', 'دریافت‌ها و چک‌ها'], ['chq7', 'چک‌های سررسید'], ['m1:debt', 'بدهی بیماران']]],
    ['هزینه و پرداخت', [mg && ['acc', 'صندوق روزانه و هزینه‌ها'], ['f:pay', 'پرداخت و خرید'], ['f:chq', 'چک‌های پرداختنی'], ['f:bank', 'بانک و صندوق']].filter(Boolean)],
    ['پزشکان و پرسنل', [mg && ['dr', 'کارکرد و تسویه‌ی پزشکان'], ['m1:docs', 'سهم پزشکان (خلاصه)'], ['f:doc', 'سهم پزشکان (ریز)'], mg && ['m43', 'تعرفه و سهم پزشکان'], ['f:emp', 'حقوق پرسنل']].filter(Boolean)],
    ['گزارش‌ها', [['m1:pl', 'سود و زیان'], ['f:prof', 'سود بیمار و پزشک'], ['f:fs', 'صورت‌های مالی'], ['f:xl', 'گزارش‌های اکسل']]]],
    xl: XLSEC.filter(x => x[0] !== 'xl').map(([k, l]) => ['f:' + k, l]),
    adv: [['f:jrn', 'اسناد حسابداری'], ['f:led', 'دفاتر و تراز'], ['f:bud', 'بودجه'], ['f:tax', 'مالیات و بیمه'], ['f:set', 'تنظیمات مالی']] } }
function dm4View() { if (!dm4On()) return null; for (const id of DM4_VIEWS) { const e = $(id); if (e && !e.hidden) return e } return null }
function dm4Cur() { const v = dm4View(); if (!v) return '';
  if (v.id === 'viewM1') return 'm1:' + (M1.sec || 'rcv'); if (v.id === 'viewDr') return 'dr'; if (v.id === 'viewAcc') return 'acc';
  return DM4.chq && FIN.sec === 'rcv' ? 'chq7' : 'f:' + FIN.sec }
function dm4Draw() { const v = dm4View(); let N = $('dm4Nav');
  document.querySelectorAll('.dm4sh').forEach(e => { if (e !== v) e.classList.remove('dm4sh') });
  if (!v) { if (N) N.remove(); return }
  if (!N) { N = document.createElement('nav'); N.id = 'dm4Nav'; N.className = 'fnav'; N.setAttribute('aria-label', 'بخش‌های مالی') }
  if (N.parentNode !== v || v.firstElementChild !== N) v.insertBefore(N, v.firstChild); v.classList.add('dm4sh');
  const M = dm4Menu(), cur = dm4Cur(); let curL = '';
  const b = ([k, l]) => { if (k === cur) curL = l; return '<button type="button" class="fnb" data-dm4="' + k + '" aria-current="' + (k === cur) + '">' + esc(l) + '</button>' };
  const main = M.main.map(([g, L]) => '<div class="dm4g">' + esc(g) + '</div>' + L.map(b).join('')).join('');
  const det = (t, L, id) => '<details data-dm4d="' + id + '"' + (L.some(x => x[0] === cur) || DM4['o' + id] ? ' open' : '') + '><summary>' + t + '</summary><div>' + L.map(b).join('') + '</div></details>';
  const h = main + det('دفتر اکسل', M.xl, 'x') + det('حسابداری پیشرفته', M.adv, 'a');
  N.innerHTML = '<div class="dm4hd">مالی</div><button type="button" class="dm4tg" data-dm4tg="1"><span>بخش‌های مالی <small>· ' + esc(curL) + '</small></span><span aria-hidden="true">☰</span></button><div class="dm4bd">' + h + '</div>' }
function dm4Go(k) { DM4.chq = false; const N = $('dm4Nav'); if (N) N.classList.remove('open');
  if (k === 'm43' || k === 'dr' || k === 'acc') { goTile(k); return }
  if (k.slice(0, 3) === 'm1:') { M1.sec = k.slice(3); if ($('viewM1').hidden) goTile('m1'); else { m1Render(); window.scrollTo(0, 0) } return }
  const sec = k === 'chq7' ? 'rcv' : k.slice(2); FIN.sec = sec; FIN.due7 = DM4.chq = k === 'chq7';
  if ($('viewFin').hidden) { $('tabFin').click(); if ($('viewFin').hidden) return; TILE = 'fin'; TSAVE[ROLE] = TILE; try { localStorage.setItem('implantTile', JSON.stringify(TSAVE)) } catch (e) { } document.body.dataset.tile = TILE; renderTiles() }
  else finRender(); window.scrollTo(0, 0) }
document.addEventListener('click', e => { const t = e.target && e.target.closest && e.target.closest('[data-dm4],[data-dm4tg]'); if (!t) return;
  if (t.dataset.dm4tg) { $('dm4Nav').classList.toggle('open'); return } dm4Go(t.dataset.dm4) });
document.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.dm4d) DM4['o' + d.dataset.dm4d] = d.open }, true);
/* the old finance tiles stay in the list (so every old path keeps working) but are not drawn; «داشبورد و گزارش‌ها» sits beside «مالی» */
{ const _t = tileList; tileList = function () { if (dm4On()) { try { M1.more = true } catch (e) { } } let L = _t.apply(this, arguments); if (!dm4On()) return L;
    const d = L.findIndex(t => t.k === 'dash'), m = L.findIndex(t => t.k === 'm1'); if (d >= 0 && m >= 0 && d !== m + 1) { const [x] = L.splice(d, 1); L.splice(L.findIndex(t => t.k === 'm1') + 1, 0, x) } return L } }
{ const _r = renderTiles; renderTiles = function () { const r = _r.apply(this, arguments); try { const el = $('tiles'); if (el && dm4On()) {
      DM4_HIDE.forEach(k => { const b = el.querySelector('[data-tile="' + k + '"]'); if (b) b.remove() }); el.dataset.n = el.querySelectorAll('.htile').length;
      const m = el.querySelector('[data-tile="m1"]'); if (m) { if (dm4View()) m.setAttribute('aria-current', 'true'); const s = m.querySelector('.ts'); if (s) s.textContent = 'دریافت و چک، هزینه و صندوق، پزشکان، گزارش‌ها' } } } catch (e) { console.error('dm4 tiles', e) } return r } }
{ const _s = show; show = function () { const r = _s.apply(this, arguments); try { dm4Draw(); if (dm4On()) renderTiles() } catch (e) { console.error('dm4 show', e) } return r } }
{ const _f = finRender; finRender = function () { if (FIN.due7) DM4.chq = true; if (FIN.sec !== 'rcv') DM4.chq = false; try { dm4Draw() } catch (e) { } return _f.apply(this, arguments) } }
{ const _m = m1Render; m1Render = function () { const r = _m.apply(this, arguments); try { dm4Draw() } catch (e) { } return r } }
{ const _t = ttlNow; ttlNow = function () { if (dm4View()) return 'مالی'; return _t.apply(this, arguments) } }
try { dm4Draw(); if (dm4On()) renderTiles() } catch (e) { }
`;

const src = fs.readFileSync(inp, 'utf8'), lines = src.split(NL);
const ai = lines.findIndex(l => l.startsWith('const ASSETS='));
if (ai < 0) throw new Error('ASSETS line');
const A = JSON.parse(lines[ai].slice('const ASSETS='.length).replace(/;\s*$/, ''));
if (A['/'].d !== A['/index.html'].d) throw new Error('index copies differ');
let h = A['/'].d;
if (h.includes('dm4Nav')) throw new Error('already dm4');
if (!h.includes('dm3 (owner, 2026-11-24)')) throw new Error('input is not dm3');
for (const k of ['function xlNav()', 'function m1Render()', 'async function finRender()', "id=\"tabAcc\"", "id=\"tabFin\"", 'const XLSEC=', "id = 'viewDr'"]) rep(h, k, k, 'need ' + k);
h = rep(h, '</style>' + NL + '</head>', CSS + '</style>' + NL + '</head>', 'css');
h = rep(h, NL + '</body>', NL + '<script>' + JS + '</script>' + NL + '</body>', 'body');
A['/'].d = A['/index.html'].d = h;
const before = lines.filter((l, i) => i !== ai).join(NL);
lines[ai] = 'const ASSETS=' + JSON.stringify(A) + ';';
if (lines.filter((l, i) => i !== ai).join(NL) !== before) throw new Error('server part changed');
fs.writeFileSync(out, lines.join(NL));
console.log('dm4 patched ok (server part unchanged)');
