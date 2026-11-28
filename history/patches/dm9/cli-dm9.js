
/* ---------- dm9 (owner, 2026-11-25): (۱) راهنمای شروع برای هر نقش · (۲) صفحه‌های تکراری مالی زیر یک قلم منو، با زبانه ---------- */
/* (۲) each group is ONE menu item; its pages stay exactly as they were and are reached by the tabs above the page. No number changes. */
const DM9_G = [
  ['m1:docs', 'سهم پزشکان', [['m1:docs', 'سهم این دوره', 'سهم هر پزشک از خدمت‌های انجام‌شده در بازه‌ی انتخابی؛ با انتخاب پزشک، ریز خدمت‌ها می‌آید.'], ['f:doc', 'مانده و پرداخت', 'جمع سهم، پرداخت‌ها و مانده‌ی طلب هر پزشک در دفتر حسابداری (کل دوره‌ها)؛ پرداخت به پزشک از همین‌جا ثبت می‌شود.'], ['dr', 'کارکرد و تسویه', 'کارکرد روزانه، ریز، تجمیعی و قابل پرداخت هر پزشک.']]],
  ['f:rcv', 'دریافت‌ها و چک‌ها', [['f:rcv', 'همه‌ی دریافت‌ها و چک‌ها', ''], ['chq7', 'چک‌های سررسید', '']]],
  ['m1:pl', 'سود و زیان', [['m1:pl', 'سود و زیان دوره', 'دریافتی منهای سهم پزشکان، هزینه‌ها و مواد مصرفی در بازه‌ی انتخابی.'], ['f:prof', 'سود هر بیمار و پزشک', '']]]];
const dm9Has = k => k !== 'dr' || ROLE === 'manager';
const dm9Grp = k => DM9_G.find(g => g[2].some(t => t[0] === k && dm9Has(k)));
{ const _m = dm4Menu; dm4Menu = function () { const M = _m.apply(this, arguments); const fix = L => L.filter(([k]) => { const g = dm9Grp(k); return !g || g[0] === k }).map(([k, l]) => { const g = dm9Grp(k); return g ? [k, g[1]] : [k, l] });
    M.main = M.main.map(([t, L]) => [t, fix(L)]); return M } }
const dm9Raw = dm4Cur;
{ const _c = dm4Cur; dm4Cur = function () { const k = _c.apply(this, arguments), g = k && dm9Grp(k); return g ? g[0] : k } }
{ const _d = dm4Draw; dm4Draw = function () { const r = _d.apply(this, arguments); try { const v = dm4View(), k = v ? dm9Raw() : '', g = k && dm9Grp(k); let T = $('dm9Tabs');
    if (!g) { if (T) T.remove(); return r }
    if (!T) { T = document.createElement('div'); T.id = 'dm9Tabs' } const N = $('dm4Nav'); if (T.parentNode !== v || T.previousElementSibling !== N) v.insertBefore(T, N ? N.nextSibling : v.firstChild);
    const L = g[2].filter(t => dm9Has(t[0])), cur = L.find(t => t[0] === k) || L[0];
    T.innerHTML = '<div class="seg" role="tablist" aria-label="' + esc(g[1]) + '">' + L.map(t => '<button type="button" role="tab" data-dm4="' + t[0] + '" aria-current="' + (t[0] === k) + '" aria-pressed="' + (t[0] === k) + '">' + esc(t[1]) + '</button>').join('') + '</div>' + (cur[2] ? '<p class="note">' + esc(cur[2]) + '</p>' : '') } catch (e) { } return r } }

/* (۱) the first steps of each cartable. Every step names a tile that this cartable really has; a step whose tile is missing is left out. */
const DM9_S = {
  staff: [['plan', 'بیمار تازه را پذیرش کنید و به پزشک طرح درمان ارجاع دهید.'], ['surg', 'به بیمارانی که طرحشان تأیید شده نوبت بدهید؛ نوبت‌های امروز هم همین‌جاست.'], ['sdone', 'بعد از جراحی: دارو و مراقبت‌ها، تسویه‌ی حساب و ترخیص بیمار.'], ['fol', 'هر روز تماس‌های پیگیری را از این‌جا انجام دهید تا بیماری جا نماند.'], ['chk', 'نوبت‌های چکاپ و کشیدن بخیه.'], ['pros', 'نوبت‌های پروتز: قالب‌گیری، تست و تحویل.'], ['dm6', 'خرج‌های کوچک را از تنخواه ثبت کنید و برای بقیه درخواست پرداخت بدهید.']],
  doctor: [['plan', 'بیمارانی که پذیرش ارجاع داده این‌جا هستند؛ پرونده را باز کنید و طرح درمان بنویسید.'], ['new', 'برای بیماری که پذیرش نشده، طرح درمان را مستقیم شروع کنید.'], ['rx', 'قالب نسخه و دستورهای بعد از جراحی را یک بار آماده کنید.'], ['arch', 'همه‌ی طرح‌های قبلی.']],
  consultant: [['set', 'اول تعرفه‌ها و نام پزشکان کلینیک را وارد کنید.'], ['cons', 'بیماران منتظر مشاور این‌جا هستند؛ طرح را با بیمار مرور، پرداخت را ثبت و طرح را تأیید کنید.'], ['arch', 'پرونده‌ی همه‌ی بیماران.'], ['dm6', 'برای پرداخت‌های لازم درخواست بدهید و پیگیری کنید.']],
  surgery: [['surg', 'بیماران ارجاع‌شده برای جراحی؛ جلسه‌ی جراحی و ایمپلنت‌های مصرف‌شده را ثبت کنید.'], ['chk', 'ویزیت‌های بعد از جراحی و کشیدن بخیه.'], ['unc', 'نوبت‌های انکاوری.'], ['pros', 'مراحل پروتز تا تحویل.'], ['cal', 'نوبت‌های این هفته.']],
  manager: [['users', 'برای هر نفر از کارکنان یک حساب با نقش خودش بسازید.'], ['set', 'تعرفه‌ها، پزشکان و متن رضایت‌نامه را وارد کنید.'], ['m43', 'تعرفه‌ی بیمار و سهم هر پزشک از هر خدمت.'], ['q', 'وضعیت همه‌ی بیماران در یک نگاه.'], ['dm8', 'هر روز: دریافتی، صندوق، نوبت‌ها و مواردی که پیگیری می‌خواهد.'], ['m1', 'همه‌ی بخش‌های مالی، با منوی کناری.']],
  accountant: [['d4:acc', 'صندوق روزانه و هزینه‌ها', 'هزینه‌های روز را ثبت کنید و آخر روز صندوق را ببندید.'], ['d4:x:req', 'درخواست‌های پرداخت', 'درخواست‌هایی که مدیر تأیید کرده را پرداخت کنید.'], ['dm8', 'هر روز: دریافتی، صندوق و مواردی که پیگیری می‌خواهد.'], ['m1', 'همه‌ی بخش‌های مالی، با منوی کناری.']],
  inventory: [['fix', 'موجودی فیکسچرها را وارد کنید.'], ['acc', 'هیلینگ، کاور و مواد مصرفی.'], ['po', 'سفارش خرید، دریافت کالا و تطبیق.'], ['cnt', 'شمارش دوره‌ای انبار و ثبت اختلاف.'], ['dm6', 'برای خریدها درخواست پرداخت بدهید.']] };
function dm9Steps() { const S = DM9_S[ROLE]; if (!S) return []; let T = []; try { T = tileList() || [] } catch (e) { }
  return S.map(s => { if (s[0].slice(0, 3) === 'd4:') return { k: s[0], l: s[1], t: s[2] }; const t = T.find(x => x.k === s[0]); return t ? { k: s[0], l: String(t.l || '').replace(/^\+\s*/, ''), t: s[1] } : null }).filter(Boolean) }
const dm9Seen = () => { try { return !!(JSON.parse(localStorage.getItem('implantGuide') || '{}'))[ROLE] } catch (e) { return false } };
const dm9Mark = () => { try { const o = JSON.parse(localStorage.getItem('implantGuide') || '{}'); o[ROLE] = 1; localStorage.setItem('implantGuide', JSON.stringify(o)) } catch (e) { } const b = $('dm9Ban'); if (b) b.remove() };
function dm9Guide() { const S = dm9Steps(); if (!S.length) return;
  const s = mkSheet('dm9Sheet', `<h3 id="dm9GT">شروع کار · ${esc(ROLE_LBL[ROLE] || '')}</h3><p class="note">کارهای این کارتابل به ترتیب. با «باز کن» به همان بخش می‌روید؛ این راهنما همیشه از دکمه‌ی «راهنما» بالای صفحه در دسترس است.</p><ol class="dm9g">${S.map(x => `<li><div><b>${esc(x.l)}</b><small>${esc(x.t)}</small></div><button type="button" class="btn sm" data-dm9go="${esc(x.k)}">باز کن</button></li>`).join('')}</ol><div class="btns"><button class="btn ghost" type="button" id="dm9GClose">بستن</button></div>`);
  s.setAttribute('role', 'dialog'); s.setAttribute('aria-modal', 'true'); s.setAttribute('aria-labelledby', 'dm9GT'); s.hidden = false; dm9Mark() }
document.addEventListener('click', e => { const t = e.target && e.target.closest && e.target.closest('#dm9Help,#dm9BanGo,#dm9BanNo,#dm9GClose,[data-dm9go]'); if (!t) return;
  if (t.id === 'dm9Help' || t.id === 'dm9BanGo') { dm9Guide(); return } if (t.id === 'dm9BanNo') { dm9Mark(); return }
  const s = $('dm9Sheet'); if (s) s.hidden = true; if (t.id === 'dm9GClose') return;
  const k = t.dataset.dm9go; try { if (k.slice(0, 3) === 'd4:') dm4Go(k.slice(3)); else goTile(k) } catch (er) { toast(er.message, 1) } });
/* the «راهنما» button beside «نمایش», and a one-time line above the tiles until the guide is opened or dismissed */
{ const _r = renderTiles; renderTiles = function () { const r = _r.apply(this, arguments); try { const has = typeof ROLE !== 'undefined' && ROLE && dm9Steps().length > 0;
    let h = $('dm9Help'); const th = $('themeBtn'); if (has && !h && th && th.parentNode) { h = document.createElement('button'); h.className = 'tab'; h.id = 'dm9Help'; h.type = 'button'; h.title = 'راهنمای شروع کار'; h.innerHTML = '<span aria-hidden="true" style="font-weight:800">؟</span><span>راهنما</span>'; th.parentNode.insertBefore(h, th) } if (h) h.hidden = !has;
    let b = $('dm9Ban'); const el = $('tiles'); if (!has || dm9Seen() || !el || !el.parentNode) { if (b) b.remove(); return r }
    if (!b) { b = document.createElement('div'); b.id = 'dm9Ban'; b.innerHTML = '<b>تازه شروع کرده‌اید؟</b><span>راهنمای کوتاه این کارتابل نشان می‌دهد از کجا شروع کنید.</span><button type="button" class="btn sm" id="dm9BanGo">راهنمای شروع</button><button type="button" class="btn sm ghost" id="dm9BanNo">نمی‌خواهم</button>' }
    if (b.nextElementSibling !== el) el.parentNode.insertBefore(b, el) } catch (e) { } return r } }
