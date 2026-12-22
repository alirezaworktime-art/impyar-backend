/* ---- arc6: paper (archive) files v6 — treatment lines (own date, doctor, count/teeth, tariff, suture), levels 1/2/3, discount
   (clinic + doctor share), past payments with ids kept, «حساب تسویه است» / «مانده‌ی بدهی طبق پرونده», paper file number apart from the
   shared counter, duplicate warnings, payment method (cash / card-to-card / POS / cheque) in pays.meth ---- */
const ARC6_K = { ext: 1, imp: 1, gbr1: 1, gbr2: 1, gbr3: 1, sino1: 1, sino2: 1, sinc1: 1, sinc2: 1, alv1: 1, alv2: 1, alv3: 1, pon: 1, hard1: 1, hard2: 1, hard3: 1,
  tn1: 1, tn2: 1, tn3: 1, sub: 1, aox: 1, vip: 1, ram: 1, ovd: 1, unc: 1, crw: 1, fgg: 1, tmp: 1, cbct: 1, anes: 1, heal: 1, oth: 1, sgd: 1,
  ext2: 1, ext3: 1 /* arc8 */, gbr4: 1, reimp: 1 /* arc11 */, pros: 1 /* arc13 */, heal2: 1 /* m22 */, ifail: 1 /* m29 */, esx: 1, dnt: 1 /* m43d */ };
const ARC6_SOLO = { imp: 1, aox: 1, ovd: 1, sub: 1, reimp: 1 /* arc11 */ };
const ARC6_M = { cash: 'نقد', xfer: 'کارت به کارت', pos: 'کارتخوان', chq: 'چک' };
const ARC6_ST = { unc: ['uncover', 3], imprw: ['impr', 3], sut: ['suture', 0], impw: ['book', 0] }; /* arc9 */ /* waiting stage → task kind, default months after the last treatment (suture: 14 days) */
let A6_READY = false;
async function initPaymentMethodColumn(db) { if (A6_READY) return; try { await db.prepare('ALTER TABLE pays ADD COLUMN meth TEXT').run(); } catch (e) { } A6_READY = true; }
const parsePaperFileAmount = v => Math.max(0, Math.min(1e12, parseInt(normalizeDigitsAndTrim(v == null ? '' : v).replace(/[^\d]/g, ''), 10) || 0));
const getImplantBrandGroup = b => { b = String(b || ''); return /root|روت/i.test(b) ? 'rt' : /jd/i.test(b) ? 'it' : /avita|اویتا|آویتا/i.test(b) ? 'ir' : /stra?uman|اشترومن|استرومن/i.test(b) ? 'sw' : b ? 'ko' : ''; };
const getLastTenPhoneDigits = v => String(v || '').replace(/[^\d]/g, '').slice(-10);
const M43D_J = ['U', 'L', 'B']; /* m43d: jaws */
/* checks and cleans the treatment lines of a paper file: { lines } or { err, line } */
function checkPaperFileLines(L, td) {
  if (!Array.isArray(L)) return { err: 'فهرست درمان‌ها نامعتبر است.' };
  if (L.length > 300) return { err: 'تعداد درمان‌ها بیش از حد است (حداکثر ۳۰۰).' };
  const out = [], seen = {};
  for (const x of L) {
    if (!x || typeof x !== 'object' || !ARC6_K[x.k]) return { err: 'نوع درمان نامعتبر است.' };
    const nm = x.k === 'oth' ? tcut(x.txt, 120) : '';
    const lab = (x.k === 'oth' ? (nm || 'سایر') : x.k) + ': ';
    const day = isDay(x.day) ? x.day : ''; if (!day) return { err: lab + 'تاریخ را درست وارد کنید.', line: x.id };
    if (day > td) return { err: lab + 'تاریخ نمی‌تواند بعد از امروز باشد.', line: x.id };
    const doc = (x.k === 'pon' || x.k === 'unc') ? 'پزشک کلینیک' : tcut(x.doc, 80); /* arc10 */ if (!doc) return { err: lab + 'پزشک را انتخاب کنید (اگر معلوم نیست «پزشک کلینیک»).', line: x.id };
    if (x.k === 'oth' && !nm) return { err: 'نام درمان «سایر» را بنویسید.', line: x.id };
    { const e13 = paperProsthesisStepError(x); if (e13) return { err: e13, line: x.id }; } /* arc13 */
    const teeth = [...new Set((Array.isArray(x.teeth) ? x.teeth : []).map(String).filter(k => /^(UR|UL|LL|LR)[1-8]$/.test(k)))].slice(0, 32);
    let n = Math.max(0, Math.min(999, parseInt(normalizeDigitsAndTrim(x.n), 10) || 0)); const scan = x.k === 'sgd' ? (['U', 'L', 'B'].includes(x.scan) ? x.scan : 'U') : ''; if (x.k === 'sgd') n = scan === 'B' ? 2 : 1; else if (x.k === 'pros') n = 1; else if (teeth.length) n = teeth.length; /* teeth decide the count; a guide counts jaws (arc9) */
    if (!n) return { err: lab + 'تعداد یا دندان‌ها را وارد کنید.', line: x.id };
    const price = isFreeProsthesisRedo(x) ? 0 : parsePaperFileAmount(x.price), id = /^[\w-]{4,40}$/.test(String(x.id || '')) && !seen[x.id] ? String(x.id) : 'l' + uuid().slice(0, 12); seen[id] = 1;
    const imp = {}; if ((x.k === 'imp' || x.k === 'sub' || x.k === 'reimp') && x.imp && typeof x.imp === 'object') teeth.forEach(t => { const m = x.imp[t]; if (m && typeof m === 'object') imp[t] = { b: tcut(m.b, 60), d: tcut(normalizeDigitsAndTrim(m.d), 8), l: tcut(normalizeDigitsAndTrim(m.l), 8) }; });
    out.push(Object.assign({ id, k: x.k, day, doc, teeth, n, price, amt: n * price, sut: ['no', 'abs', 'non'].includes(x.sut) ? x.sut : '', ds: cleanPaperLineDiscount(x.ds), txt: nm, note: tcut(x.note, 200), imp }, scan ? { scan } : {}, paperLineExtraFields(x)));
  }
  /* m43d (owner, 2026-11-17): Essix / denture temporaries are counted by jaw (scan U / L / B); the Essix step of «مراحل پروتز» keeps its jaw */
  try { out.forEach((o, i) => { const x = L[i] || {};
    if (o.k === 'esx' || o.k === 'dnt') { o.scan = M43D_J.includes(x.scan) ? x.scan : 'U'; o.n = o.scan === 'B' ? 2 : 1; o.amt = o.n * o.price; o.teeth = []; }
    else if (o.k === 'pros' && o.ty === 'essix' && M43D_J.includes(x.scan)) o.scan = x.scan; }); } catch (e) { console.error('m43d lines', e && e.message); }
  out.forEach((o, i) => { const x = L[i]; if (!x) return;
    /* «فیل اولیه»: the flag per tooth; the failed implants of a session can carry their own tariff (fp) */
    if ((o.k === 'imp' || o.k === 'sub' || o.k === 'reimp') && x.imp && typeof x.imp === 'object') { let nf = 0; o.teeth.forEach(t => { const m = x.imp[t]; if (m && m.f && o.imp[t]) { o.imp[t].f = 1; nf++; } });
      if (nf && x.fp !== undefined && x.fp !== null && x.fp !== '') { o.fp = parsePaperFileAmount(x.fp); o.amt = (o.n - nf) * o.price + nf * o.fp; } }
    if (!M2_AX[o.k]) return;
    if (x.imp && typeof x.imp === 'object') o.imp = Object.fromEntries(o.teeth.map(t => { const m = x.imp[t]; return m && typeof m === 'object' ? [t, Object.assign({ b: tcut(m.b, 60), d: tcut(normalizeDigitsAndTrim(m.d), 8), l: tcut(normalizeDigitsAndTrim(m.l), 8) }, m.f ? { f: 1 } : {})] : null; }).filter(Boolean));
    if (o.k === 'ovd' && o.teeth.length) { const j = new Set(o.teeth.map(t => t.slice(0, 1))).size || 1; o.n = j; o.amt = o.n * o.price; } });
  /* m29: an «ifail» line (فیلد شدن ایمپلنت) costs nothing, keeps no ds / sut, and keeps «کاشت مجدد N ماه بعد» (rm, 1–24) */
  try { out.forEach((o, i) => { if (o.k !== 'ifail') return; const x = L[i] || {}; o.price = 0; o.amt = 0; delete o.ds; delete o.sut; const m = parseInt(normalizeDigitsAndTrim(x.rm == null ? '' : x.rm), 10); if (m >= 1 && m <= 24) o.rm = m; }); } catch (e) { console.error('m29 lines', e && e.message); }
  return { lines: out };
}
function checkPaperFileDiscount(dq, cost) {
  const one = p => { p = p && typeof p === 'object' ? p : {}; const m = p.m === 'p' ? 'p' : 'a'; if (m === 'p') { const v = Math.max(0, Math.min(100, Number(normalizeDigitsAndTrim(p.v).replace(/[^\d.]/g, '')) || 0)); return { m, v, amt: Math.round(cost * v / 100) }; } const v = parsePaperFileAmount(p.v); return { m, v, amt: v }; };
  const c = one(dq && dq.c), d = one(dq && dq.d);
  if (c.amt + d.amt > cost) return { err: 'جمع تخفیف (' + (c.amt + d.amt) + ') از هزینه‌ی کل (' + cost + ') بیشتر است.' };
  return { disc: { c: { m: c.m, v: c.v }, d: { m: d.m, v: d.v } }, dc: c.amt, dd: d.amt };
}
function checkPaperFilePayments(P, td) {
  if (!Array.isArray(P)) return { pays: [] };
  if (P.length > 200) return { err: 'تعداد پرداخت‌ها بیش از حد است.' };
  const out = [], seen = {};
  for (const x of P) {
    if (!x || typeof x !== 'object') return { err: 'پرداخت نامعتبر است.' };
    const amount = parsePaperFileAmount(x.amount); if (!amount) return { err: 'مبلغ هر پرداخت را بنویسید.' };
    const day = isDay(x.day) ? x.day : ''; if (!day) return { err: 'تاریخ هر پرداخت را درست وارد کنید.' };
    if (day >= td) return { err: 'پرداخت‌های این بخش باید قبل از امروز باشند؛ پرداخت امروز را در «مالی بیماران» (صندوق امروز) ثبت کنید.' };
    const meth = ARC6_M[x.meth] ? x.meth : 'cash';
    if (meth === 'pos' && !tcut(x.pos, 40)) return { err: 'کارتخوان پرداخت ' + amount + ' را انتخاب کنید.' };
    if (meth === 'xfer' && !tcut(x.acct, 60)) return { err: 'حساب مقصد کارت‌به‌کارت پرداخت ' + amount + ' را انتخاب کنید.' };
    const id = /^[\w-]{6,60}$/.test(String(x.id || '')) ? String(x.id) : ''; if (!id || seen[id]) return { err: 'شناسه‌ی پرداخت نامعتبر است؛ صفحه را تازه کنید.' }; seen[id] = 1;
    out.push({ id, amount, day, meth, pos: meth === 'pos' ? tcut(x.pos, 40) : '', bank: meth === 'xfer' ? tcut(x.acct, 60) : meth === 'chq' ? tcut(x.bank, 60) : '', no: meth === 'chq' ? tcut(normalizeDigitsAndTrim(x.no), 40) : '', due: meth === 'chq' && isDay(x.due) ? x.due : '', note: tcut(x.note, 300) });
  }
  return { pays: out };
}
const buildPriorPaymentNote = p => tcut('پرداخت قبلی (' + (ARC6_M[p.meth] || '') + (p.meth === 'xfer' && p.bank ? ' به حساب ' + p.bank : '') + ')' + (p.note ? ' — ' + p.note : ''), 300);