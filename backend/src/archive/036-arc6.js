/* ---- arc6: paper (archive) files v6 — treatment lines (own date, doctor, count/teeth, tariff, suture), levels 1/2/3, discount
   (clinic + doctor share), past payments with ids kept, «حساب تسویه است» / «مانده‌ی بدهی طبق پرونده», paper file number apart from the
   shared counter, duplicate warnings, payment method (cash / card-to-card / POS / cheque) in pays.meth ---- */
const ARC6_K = { ext: 1, imp: 1, gbr1: 1, gbr2: 1, gbr3: 1, sino1: 1, sino2: 1, sinc1: 1, sinc2: 1, alv1: 1, alv2: 1, alv3: 1, pon: 1, hard1: 1, hard2: 1, hard3: 1,
  tn1: 1, tn2: 1, tn3: 1, sub: 1, aox: 1, vip: 1, ram: 1, ovd: 1, unc: 1, crw: 1, fgg: 1, tmp: 1, cbct: 1, anes: 1, heal: 1, oth: 1, sgd: 1 };
const ARC6_SOLO = { imp: 1, aox: 1, ovd: 1, sub: 1 };
const ARC6_M = { cash: 'نقد', xfer: 'کارت به کارت', pos: 'کارتخوان', chq: 'چک' };
const ARC6_ST = { unc: ['uncover', 3], imprw: ['impr', 3], sut: ['suture', 0], impw: ['book', 0] }; /* arc9 */ /* waiting stage → task kind, default months after the last treatment (suture: 14 days) */
let A6_READY = false;
async function arc6Init(db) { if (A6_READY) return; try { await db.prepare('ALTER TABLE pays ADD COLUMN meth TEXT').run(); } catch (e) { } A6_READY = true; }
const a6Amt = v => Math.max(0, Math.min(1e12, parseInt(fxNum(v == null ? '' : v).replace(/[^\d]/g, ''), 10) || 0));
const a6G = b => { b = String(b || ''); return /root|روت/i.test(b) ? 'rt' : /jd/i.test(b) ? 'it' : /avita|اویتا|آویتا/i.test(b) ? 'ir' : /stra?uman|اشترومن|استرومن/i.test(b) ? 'sw' : b ? 'ko' : ''; };
const a6Ph = v => String(v || '').replace(/[^\d]/g, '').slice(-10);
const M43D_J = ['U', 'L', 'B']; /* m43d: jaws */
function a6Lines0(L, td) {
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
    { const e13 = a13Chk(x); if (e13) return { err: e13, line: x.id }; } /* arc13 */
    const teeth = [...new Set((Array.isArray(x.teeth) ? x.teeth : []).map(String).filter(k => /^(UR|UL|LL|LR)[1-8]$/.test(k)))].slice(0, 32);
    let n = Math.max(0, Math.min(999, parseInt(fxNum(x.n), 10) || 0)); const scan = x.k === 'sgd' ? (['U', 'L', 'B'].includes(x.scan) ? x.scan : 'U') : ''; if (x.k === 'sgd') n = scan === 'B' ? 2 : 1; else if (x.k === 'pros') n = 1; else if (teeth.length) n = teeth.length; /* teeth decide the count; a guide counts jaws (arc9) */
    if (!n) return { err: lab + 'تعداد یا دندان‌ها را وارد کنید.', line: x.id };
    const price = a13Free(x) ? 0 : a6Amt(x.price), id = /^[\w-]{4,40}$/.test(String(x.id || '')) && !seen[x.id] ? String(x.id) : 'l' + uuid().slice(0, 12); seen[id] = 1;
    const imp = {}; if ((x.k === 'imp' || x.k === 'sub' || x.k === 'reimp') && x.imp && typeof x.imp === 'object') teeth.forEach(t => { const m = x.imp[t]; if (m && typeof m === 'object') imp[t] = { b: tcut(m.b, 60), d: tcut(fxNum(m.d), 8), l: tcut(fxNum(m.l), 8) }; });
    out.push(Object.assign({ id, k: x.k, day, doc, teeth, n, price, amt: n * price, sut: ['no', 'abs', 'non'].includes(x.sut) ? x.sut : '', ds: arc8Ds(x.ds), txt: nm, note: tcut(x.note, 200), imp }, scan ? { scan } : {}, a13X(x)));
  }
  const r = { lines: out };
  /* m43d (owner, 2026-11-17): Essix / denture temporaries are counted by jaw (scan U / L / B); the Essix step of «مراحل پروتز» keeps its jaw */
  try { if (r && Array.isArray(r.lines) && Array.isArray(L) && r.lines.length === L.length) r.lines.forEach((o, i) => { const x = L[i] || {};
    if (o.k === 'esx' || o.k === 'dnt') { o.scan = M43D_J.includes(x.scan) ? x.scan : 'U'; o.n = o.scan === 'B' ? 2 : 1; o.amt = o.n * o.price; o.teeth = []; }
    else if (o.k === 'pros' && o.ty === 'essix' && M43D_J.includes(x.scan)) o.scan = x.scan; }); } catch (e) { console.error('m43d lines', e && e.message); }
  return r;
}
function a6Disc(dq, cost) {
  const one = p => { p = p && typeof p === 'object' ? p : {}; const m = p.m === 'p' ? 'p' : 'a'; if (m === 'p') { const v = Math.max(0, Math.min(100, Number(fxNum(p.v).replace(/[^\d.]/g, '')) || 0)); return { m, v, amt: Math.round(cost * v / 100) }; } const v = a6Amt(p.v); return { m, v, amt: v }; };
  const c = one(dq && dq.c), d = one(dq && dq.d);
  if (c.amt + d.amt > cost) return { err: 'جمع تخفیف (' + (c.amt + d.amt) + ') از هزینه‌ی کل (' + cost + ') بیشتر است.' };
  return { disc: { c: { m: c.m, v: c.v }, d: { m: d.m, v: d.v } }, dc: c.amt, dd: d.amt };
}
function a6Pays(P, td) {
  if (!Array.isArray(P)) return { pays: [] };
  if (P.length > 200) return { err: 'تعداد پرداخت‌ها بیش از حد است.' };
  const out = [], seen = {};
  for (const x of P) {
    if (!x || typeof x !== 'object') return { err: 'پرداخت نامعتبر است.' };
    const amount = a6Amt(x.amount); if (!amount) return { err: 'مبلغ هر پرداخت را بنویسید.' };
    const day = isDay(x.day) ? x.day : ''; if (!day) return { err: 'تاریخ هر پرداخت را درست وارد کنید.' };
    if (day >= td) return { err: 'پرداخت‌های این بخش باید قبل از امروز باشند؛ پرداخت امروز را در «مالی بیماران» (صندوق امروز) ثبت کنید.' };
    const meth = ARC6_M[x.meth] ? x.meth : 'cash';
    if (meth === 'pos' && !tcut(x.pos, 40)) return { err: 'کارتخوان پرداخت ' + amount + ' را انتخاب کنید.' };
    if (meth === 'xfer' && !tcut(x.acct, 60)) return { err: 'حساب مقصد کارت‌به‌کارت پرداخت ' + amount + ' را انتخاب کنید.' };
    const id = /^[\w-]{6,60}$/.test(String(x.id || '')) ? String(x.id) : ''; if (!id || seen[id]) return { err: 'شناسه‌ی پرداخت نامعتبر است؛ صفحه را تازه کنید.' }; seen[id] = 1;
    out.push({ id, amount, day, meth, pos: meth === 'pos' ? tcut(x.pos, 40) : '', bank: meth === 'xfer' ? tcut(x.acct, 60) : meth === 'chq' ? tcut(x.bank, 60) : '', no: meth === 'chq' ? tcut(fxNum(x.no), 40) : '', due: meth === 'chq' && isDay(x.due) ? x.due : '', note: tcut(x.note, 300) });
  }
  return { pays: out };
}
const a6PayNote = p => tcut('پرداخت قبلی (' + (ARC6_M[p.meth] || '') + (p.meth === 'xfer' && p.bank ? ' به حساب ' + p.bank : '') + ')' + (p.note ? ' — ' + p.note : ''), 300);
/* balance of a v6 paper file: implied (unknown) earlier payments when the file says settled / gives the remaining debt */
/* M1 + B1: the implied earlier payment of a paper file is fixed from the payments made before the file was entered;
   payments made later lower the debt (a settled file then shows a credit) */
/* m41b (owner, 2026-11-17): a paper file whose earlier payments are more than its cost after discount leaves the patient in credit
   (the owner's new rule; it replaces the 22 Aban rule that raised the file total to the payments). Only when the file neither says «حساب تسویه است»
   nor gives a remaining debt: those two still fix the balance the file states. */
async function arc6Sync(db, id) {
  const o = await getRow(db, String(id || '')); if (!o) return; const d = parse(o.data, {}) || {}, a = d.arc; if (!a || !a.v6) return;
  const entry = tehranDay(a.at || o.createdAt) || tehranDay();
  const p = await db.prepare(`SELECT kind, amount, st, at FROM pays WHERE plan=? AND st<>'del'`).bind(o.id).all();
  let paid = 0; for (const x of p.results) { if (!(x.kind === 'arc' || tehranDay(x.at) < entry)) continue; const v = Number(x.amount) || 0; if (x.st === 'ok') paid += v; else if (x.st === 'wait' && x.kind === 'chq') paid += v; }
  const net = Number(a.net) || 0, rem = a.rem == null || a.rem === '' ? null : Number(a.rem) || 0;
  const stated = !!a.settled || rem != null;
  const imp = a.settled ? Math.max(0, net - paid) : rem != null ? Math.max(0, net - paid - rem) : 0, want = paid + (!a.settled && rem != null ? rem : 0), vt = Math.max(net - imp, stated && want > net ? want : 0), over = vt - (net - imp);
  if (a.imp === imp && a.vt === vt && (Number(a.over) || 0) === over && (d.fx4c || Number(o.total) === vt)) return;
  a.imp = imp; a.vt = vt; a.over = over;
  const ops = [db.prepare('UPDATE plans SET data=?, updatedAt=? WHERE id=?').bind(JSON.stringify(d), nowIso(), o.id), bump(db)];
  if (!d.fx4c) ops.push(db.prepare('UPDATE plans SET total=? WHERE id=?').bind(vt, o.id));
  await db.batch(ops); FIN_FP = ''; FIN_SYNC_AT = 0;
}
/* the accounting vouchers of a v6 paper file: debt = cost − discount (discount on 4201 like the accountant's invoice), implied settlement */
function arc6Want(want, o, d) {
  const a = d.arc || {}, cost = Number(a.cost) || 0, dc = Number(a.dc) || 0, dd = Number(a.dd) || 0, net = cost - dc - dd, imp = Number(a.imp) || 0, day = isDay(a.day) ? a.day : tehranDay(), party = partyOfPlan(o.id);
  const L = []; if (net > 0) L.push({ acc: '1106', dr: net, party, pname: o.name }); if (dc + dd) L.push({ acc: '4201', dr: dc + dd, note: 'تخفیف پرونده‌ی کاغذی — کلینیک ' + dc + ' / پزشک ' + dd }); if (cost) L.push({ acc: '3103', cr: cost });
  want.push(['arcc', o.id, [cost, dc, dd, day].join('|'), cost > 0 ? { day, desc: 'بدهی قبلی بیمار (پرونده‌ی کاغذی) — ' + (o.name || ''), lines: L } : null]);
  want.push(['arcc', o.id + ':s', imp + '|' + day, imp > 0 ? { day, desc: 'تسویه‌ی قبلی طبق پرونده‌ی کاغذی — ' + (o.name || ''), lines: [{ acc: '3103', dr: imp }, { acc: '1106', cr: imp, party, pname: o.name }] } : null]);
  { const over = Number(a.over) || 0; want.push(['arcc', o.id + ':o', over + '|' + day, over > 0 ? { day, desc: 'پرداخت قبلی بیشتر از تعرفه‌ی امروز (پرونده‌ی کاغذی) — ' + (o.name || ''), lines: [{ acc: '1106', dr: over, party, pname: o.name }, { acc: '3103', cr: over }] } : null]); }
}
function a6Sessions0(lines, now, hdoc) {
  const by = {}; lines.forEach(l => { (by[l.day] = by[l.day] || []).push(l); });
  return Object.keys(by).sort().map((day, i) => {
    const L = by[day], solo = L.find(l => ARC6_SOLO[l.k]), imp = {}, sel = [];
    L.filter(l => l.k === 'imp' || l.k === 'sub' || l.k === 'reimp').forEach(l => l.teeth.forEach(t => { let k = t; while (imp[k]) k += 'b'; const m = l.imp[t] || {}; imp[k] = { b: m.b || '', sys: '', g: a6G(m.b), d: m.d || '', l: m.l || '', ht: '', hs: '', rs: (l.k === 'reimp' || l.ri > 0) ? 'redo' : 'new', note: (l.k === 'reimp' || l.ri > 0) ? 'پرونده‌ی کاغذی — کاشت مجدد' : 'پرونده‌ی کاغذی' }; if (l.k === 'imp' && !(l.ri > 0)) sel.push(t); }));
    const s = sel.length ? { imp: { sel: [...new Set(sel)] } } : {};
    return { n: i + 1, at: day + 'T10:00:00+03:30', jalali: pr2J(day), savedAt: now, by: (solo || L[0]).doc || hdoc || '', asst: '', sa: {}, sa2: {}, s, imp, fu: [], uncN: L.filter(l => l.k === 'unc').reduce((a, l) => a + l.n, 0),
      arcL: L.map(l => ({ id: l.id, k: l.k, txt: l.txt, n: l.n, teeth: l.teeth, doc: l.doc, sut: l.sut })), note: 'از پرونده‌ی کاغذی (بایگانی)', arc: 1 };
  });
}
const a6Money = (o, n) => {
  const t = []; if (!o) return '';
  if (o.cost !== n.cost) t.push('هزینه ' + o.cost + ' ← ' + n.cost);
  if (o.dc !== n.dc || o.dd !== n.dd) t.push('تخفیف کلینیک ' + o.dc + ' ← ' + n.dc + ' / پزشک ' + o.dd + ' ← ' + n.dd);
  if (o.settled !== n.settled) t.push(n.settled ? 'حساب تسویه است' : 'تیک «حساب تسویه است» برداشته شد');
  if (o.rem !== n.rem) t.push('مانده‌ی بدهی طبق پرونده ' + (o.rem == null ? '—' : o.rem) + ' ← ' + (n.rem == null ? '—' : n.rem));
  return t.join(' · ');
};
async function arc6Save0(db, req, role) {
  if (!['staff', 'consultant', 'accountant'].includes(role)) return { ok: false, error: 'پرونده‌ی کاغذی را منشی، مشاور یا حسابدار ویرایش می‌کند.' };
  if (role === 'accountant' && !req.id) return { ok: false, error: 'ورود پرونده‌ی تازه با منشی یا مشاور است؛ حسابدار اطلاعات مالی پرونده را ویرایش می‌کند.' };
  await arc6Init(db);
  const a = req.arc && typeof req.arc === 'object' ? req.arc : {}, who = tcut(req.by, 60) || '', now = nowIso(), td = tehranDay();
  const h = { name: tcut(a.name, 200), phone: tcut(fxNum(a.phone), 30), nid: tcut(fxNum(a.nid), 30), age: tcut(fxNum(a.age), 10), city: tcut(a.city, 60), doc: tcut(a.doc, 80), pfile: fxNum(a.pfile) };
  if (!h.name) return { ok: false, error: 'نام بیمار را بنویسید.' };
  if (h.pfile && !FX_FILE_RE.test(h.pfile)) return { ok: false, error: 'شماره پرونده‌ی کاغذی را درست بنویسید (حداکثر ۲۰ حرف؛ عدد، حرف، / یا -).' };
  const LL = a6Lines(a.lines, td); if (LL.err) return { ok: false, error: LL.err, line: LL.line };
  const lines = LL.lines, cost = lines.reduce((s, l) => s + l.amt, 0);
  const DQ = a6Disc(a.disc, cost); if (DQ.err) return { ok: false, error: DQ.err };
  const net = cost - DQ.dc - DQ.dd, settled = !!a.settled, rem = a.rem === '' || a.rem == null ? null : a6Amt(a.rem);
  if (settled && rem) return { ok: false, error: '«حساب تسویه است» و «مانده‌ی بدهی طبق پرونده» با هم نمی‌شوند؛ یکی را بزنید.' };
  if (rem != null && rem > net) return { ok: false, error: 'مانده‌ی بدهی طبق پرونده از هزینه‌ی خالص (' + net + ') بیشتر است.' };
  const PP = a6Pays(a.pays, td); if (PP.err) return { ok: false, error: PP.err };
  const id0 = tcut(req.id, 80), o = id0 ? await getRow(db, id0) : null;
  if (id0 && !o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const d = o ? (parse(o.data, {}) || {}) : null; if (o && !(d.h && d.h.arc)) return { ok: false, error: 'این پرونده از بایگانی کاغذی نیست.' };
  const a0 = (d && d.arc) || {}, old = o ? (a0.v6 ? { cost: Number(a0.cost) || 0, dc: Number(a0.dc) || 0, dd: Number(a0.dd) || 0, settled: !!a0.settled, rem: a0.rem == null ? null : Number(a0.rem) } : { cost: d.fx4c ? (Number(a0.vt) || 0) : (Number(o.total) || 0), dc: 0, dd: 0, settled: false, rem: null }) : null;
  const oldNet = old ? old.cost - old.dc - old.dd : 0;
  if (o && oldNet !== net && Number(req.ackTotal) !== net) return { ok: false, ack: 'total', error: 'A6TOT|' + oldNet + '|' + net };
  if (!o && !req.ackDup) { /* the same patient entered before (name, mobile or national id) */
    const nn = normN(h.name), ph = a6Ph(h.phone), ni = String(h.nid || '').replace(/[^\d]/g, '');
    const { results } = await db.prepare(`SELECT id, name, nid, CASE WHEN json_valid(data) THEN json_extract(data,'$.h.phone') END ph, CASE WHEN json_valid(data) THEN COALESCE(json_extract(data,'$.h.file'), json_extract(data,'$.h.pfile')) END f FROM plans`).all();
    const hit = results.filter(r => (nn && normN(r.name) === nn) || (ph.length === 10 && a6Ph(r.ph) === ph) || (ni.length >= 8 && String(r.nid || '').replace(/[^\d]/g, '') === ni)).slice(0, 5);
    if (hit.length) return { ok: false, ack: 'dup', dup: hit.map(r => ({ id: r.id, name: r.name || '', f: r.f || '' })), error: 'A6DUP|' + hit.map(r => r.name + (r.f ? ' (پرونده ' + r.f + ')' : '')).join('، ') };
  }
  if (h.pfile) { const ex10 = await fxFileUsed(db, h.pfile, o ? o.id : ''); if (ex10) return { ok: false, error: 'شماره پرونده‌ی ' + h.pfile + ' قبلاً به «' + (ex10.name || 'بیمار دیگر') + '» داده شده است.' }; h.file = h.pfile; if (/^\d{1,7}$/.test(h.pfile) && Number(h.pfile) > await fxMaxNo(db)) await kvSet(db, 'xl:fileno', h.pfile).run(); } /* arc10: the paper number is the site file number */
  if (h.pfile && !req.ackFile) { const ex = await db.prepare("SELECT id, name FROM plans WHERE json_valid(data) AND CAST(json_extract(data,'$.h.pfile') AS TEXT)=? AND id<>? LIMIT 1").bind(h.pfile, o ? o.id : '').first();
    if (ex) return { ok: false, ack: 'file', error: 'A6FILE|' + h.pfile + '|' + (ex.name || '') }; }
  const set = await finSet(db), lock = set.lockDay || '';
  const first = lines.map(l => l.day).concat(PP.pays.map(p => p.day)).sort()[0] || (o ? (a0.day || td) : td);
  /* payments: kept by id; new ones added, changed ones updated, removed ones soft-deleted */
  const cur = o ? (await db.prepare(`SELECT id, amount, at, meth, pos, bank, no, due, note, st FROM pays WHERE plan=? AND kind='arc' AND st<>'del'`).bind(o.id).all()).results : [];
  const C = {}; cur.forEach(p => C[p.id] = p); const pops = [], pc = { add: 0, upd: 0, del: 0 }, nm = h.name, pid = o ? o.id : 'arc-' + uuid();
  for (const p of PP.pays) {
    const c = C[p.id], at = p.day + 'T08:30:00.000Z', note = a6PayNote(p);
    if (c) { delete C[p.id];
      if (Number(c.amount) === p.amount && tehranDay(c.at) === p.day && (c.meth || '') === p.meth && (c.pos || '') === p.pos && (c.bank || '') === p.bank && (c.no || '') === p.no && (c.due || '') === p.due && (c.note || '') === note) continue;
      if (lock && (tehranDay(c.at) <= lock || p.day <= lock)) return { ok: false, error: 'پرداخت‌های قبل از ' + lock + ' (دوره‌ی بسته‌شده‌ی حسابداری) تغییر نمی‌کند؛ با حسابدار هماهنگ کنید.' };
      pops.push(db.prepare('UPDATE pays SET amount=?, at=?, meth=?, pos=?, bank=?, no=?, due=?, note=?, name=?, upd=? WHERE id=?').bind(p.amount, at, p.meth, p.pos, p.bank, p.no, p.due, note, nm, now, p.id)); pc.upd++;
    } else {
      const ex = await db.prepare('SELECT plan, st FROM pays WHERE id=?').bind(p.id).first();
      if (ex && ex.plan !== pid) return { ok: false, error: 'شناسه‌ی پرداخت تکراری است؛ صفحه را تازه کنید.' };
      if (ex) continue; /* already saved by an earlier attempt of this same save */
      if (lock && p.day <= lock) return { ok: false, error: 'پرداخت با تاریخ قبل از ' + lock + ' (دوره‌ی بسته‌شده) ثبت نمی‌شود.' };
      pops.push(db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(p.id, pid, nm, 'arc', 's', p.amount, p.due, p.no, p.bank, 'ok', at, who, note, now, p.pos, p.meth)); pc.add++;
    }
  }
  for (const c of Object.values(C)) { if (lock && tehranDay(c.at) <= lock) return { ok: false, error: 'پرداخت‌های قبل از ' + lock + ' (دوره‌ی بسته‌شده‌ی حسابداری) حذف نمی‌شود.' }; pops.push(db.prepare(`UPDATE pays SET st='del', upd=?, note=COALESCE(note,'')||' — حذف از فرم پرونده‌ی کاغذی' WHERE id=?`).bind(now, c.id)); pc.del++; }
  if (lock && o && (old.cost !== cost || old.dc !== DQ.dc || old.dd !== DQ.dd) && (a0.day || first) <= lock) return { ok: false, error: 'هزینه و تخفیف پرونده‌ای که در دوره‌ی بسته‌شده (' + lock + ') ثبت شده تغییر نمی‌کند؛ با حسابدار هماهنگ کنید.' };
  const arc = { v6: 1, lines, disc: DQ.disc, dc: DQ.dc, dd: DQ.dd, cost, net, settled, rem, imp: a0.v6 ? a0.imp || 0 : 0, vt: net, other: tcut(a.other, 2000), note: tcut(a.note, 3000), day: first, visits: [], vt0: a0.v6 ? undefined : (a0.vt != null ? a0.vt : undefined), gd: a9Gd(a.gd), msgs: a10Msgs(a.msgs) }; /* arc10 */
  delete arc.vt0;
  const sessions = a6Sessions(lines, now, h.doc);
  let money = a6Money(old, { cost, dc: DQ.dc, dd: DQ.dd, settled, rem }); if (pc.add + pc.upd + pc.del) money = [money, 'پرداخت‌های قبلی: ' + [pc.add ? pc.add + ' افزوده' : '', pc.upd ? pc.upd + ' ویرایش' : '', pc.del ? pc.del + ' حذف' : ''].filter(Boolean).join('، ')].filter(Boolean).join(' · ');
  if (o) { /* edit: patient data, treatment lines, money; sessions done later on the site stay */
    d.h = Object.assign(d.h || {}, h, { arc: 1 }); if (!h.pfile) delete d.h.pfile;
    const a8 = await arc8Stage(db, o, a0, a, lines, h, who, now, td); if (a8.err) return { ok: false, error: a8.err }; d.arc = Object.assign(arc, { at: a0.at || now, by: a0.by || '', upd: now, updBy: who, open: a8.open, type: a8.type, stage: a8.stage });
    const sg0 = parse(o.surg, null), keep = ((sg0 && sg0.sessions) || []).filter(x => x && !x.arc);
    const all = sessions.concat(keep).sort((p, q) => String(p.at) < String(q.at) ? -1 : 1).map((x, i) => Object.assign(x, { n: i + 1 }));
    let sg = null; if (all.length) { sg = Object.assign({ planned: 0, actual: 0, diff: 0 }, sg0 || {}, { sessions: all, arc: 1 }); sg.finished = (a8.open && a8.stage === 'impw') ? false : (a0.stage === 'impw' ? true : (sg0 ? sg0.finished !== false : true)); /* arc9 */ sg.lastDay = all.map(x => tehranDay(x.at) || String(x.at).slice(0, 10)).sort().pop(); if (!sg.finishedAt) sg.finishedAt = sg.lastDay + 'T12:00:00Z'; if (!sg.dis) sg.dis = { at: now, by: who, care: false, note: 'بایگانی (پرونده‌ی کاغذی)' }; }
    await db.batch([db.prepare('UPDATE plans SET name=?, nid=?, data=?, surg=?, surgN=?, updatedAt=? WHERE id=?').bind(h.name, h.nid, JSON.stringify(d), sg ? JSON.stringify(sg) : '', all.length, now, o.id), ...pops, bump(db)]);
    if (!d.fx4c) await db.prepare('UPDATE plans SET total=? WHERE id=?').bind(net, o.id).run();
    await arc6Sync(db, o.id); FIN_FP = ''; FIN_SYNC_AT = 0;
    return { ok: true, id: o.id, edit: 1, money };
  }
  const open = !!a.open, type = PR2_TYPES.includes(a.type) ? a.type : 'fix', P = pr2Path(type);
  let st = String(a.stage || ''), task = '', mo = 0;
  if (open) { if (ARC6_ST[st]) { [task, mo] = ARC6_ST[st]; st = P.includes('heal') ? 'heal' : P[0]; } else if (!P.includes(st) || st === 'done') return { ok: false, error: 'مرحله‌ی فعلی درمان را انتخاب کنید.' }; }
  const last = lines.map(l => l.day).sort().pop() || td;
  let due = isDay(a.due) ? a.due : (task === 'suture' ? addDays(14, last) : addMonths(mo || 3, last)); if (due < td) due = td; /* never overdue on the day it is entered */
  const data = { h: Object.assign({}, h, { arc: 1, date: pr2J(first) }), arc: Object.assign(arc, { at: now, by: who, open, type, stage: open ? String(a.stage || '') : '' }), s: {}, status: 'confirmed', updatedAt: now };
  if (!h.pfile) delete data.h.pfile;
  const surg = sessions.length ? { sessions, finished: true, finishedAt: last + 'T12:00:00Z', lastDay: last, planned: 0, actual: 0, diff: 0, arc: 1, dis: { at: now, by: who, care: false, note: 'بایگانی (پرونده‌ی کاغذی)' } } : null;
  const row = { id: pid, name: h.name, nid: h.nid, status: 'confirmed', jalali: pr2J(first), total: net, edits: 0, createdAt: now, updatedAt: now, queue: surg ? 'surgdone' : 'done', queuedAt: now, doneAt: now, doneDay: td,
    data: JSON.stringify(data), surg: surg ? JSON.stringify(surg) : '', surgN: sessions.length, surgAt: surg ? now : '' };
  const pros = open ? { type, stage: st, at: now, ready: '', arc: 1, log: [{ k: st, at: now, by: who, note: 'ورود از پرونده‌ی کاغذی (بایگانی)؛ ادامه‌ی درمان' }] }
    : { type, stage: 'done', at: now, arc: 1, log: [{ k: 'done', at: now, by: who, note: 'پرونده‌ی کاغذی؛ درمان قبلاً تمام شده' }] };
  const ops = [putRow(db, row), db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pros), pid), ...pops, bump(db)];
  if (task) ops.push(taskIns(db, row, task, due, task === 'book' ? 'cont' : lines.filter(l => l.k === 'imp').flatMap(l => l.teeth).join(','), h.phone));
  if (task === 'book') { ops.push(db.prepare("UPDATE plans SET queue='surgpart' WHERE id=?").bind(pid)); if (surg) ops.push(db.prepare("UPDATE plans SET surg=json_set(surg,'$.finished',json('false')) WHERE id=?").bind(pid)); } /* arc9: the rest of the surgery is still to come */
  await db.batch(ops);
  await arc6Sync(db, pid); FIN_FP = ''; FIN_SYNC_AT = 0;
  return { ok: true, id: pid, money };
}
/* «مالی بیماران»: a payment dated before today is an earlier payment — not in today's cash box */
/* R12 + B3: an earlier-dated payment of a normal patient is cash/POS money of that day (not 3103); a closed day is the accountant's */
async function arc6PastPay(db, req, role) {
  await fx7Init(db);
  const e = fx7AmtErr(req.pay && req.pay.amount); if (e) return { ok: false, error: e };
  const o = await getRow(db, String(req.id || '')); if (!o) return arc6PastPayPaper(db, req, role);
  const d = parse(o.data, {}) || {}, paper = String(o.id).startsWith('arc-') || !!(d.h && d.h.arc), q0 = req.pay || {}, day = q0.day, td = tehranDay();
  if (isDay(day) && day < td && role !== 'accountant' && (!paper || q0.kind === 'chq') && await fx7Closed(db, day)) return { ok: false, error: FX7_CLOSED(day) };
  if (paper) return arc6PastPayPaper(db, req, role);
  if (!isDay(day) || day >= td || day < '1990-01-01') return { ok: false, error: 'تاریخ پرداخت درست نیست.' };
  const set = await finSet(db); if (set.lockDay && day <= set.lockDay) return { ok: false, error: 'این تاریخ در دوره‌ی بسته‌شده‌ی حسابداری است (' + set.lockDay + ').' };
  const q = await fx7MapPay(db, q0), p = cleanPay(q);
  if (!p.kind) return { ok: false, error: 'نوع پرداخت را انتخاب کنید.' }; if (!p.amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
  if (p.kind === 'chq' && !p.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; { const e1 = id1Chq(p); if (e1) return { ok: false, error: e1 }; }
  if (p.pos && !(await fx7PosOk(db, p.pos))) return { ok: false, error: 'کارتخوان انتخاب‌شده پیدا نشد.' };
  const id = tcut(req.pid, 60) || ('pp-' + (tcut(req.sendId, 50) || uuid())), at = day + 'T08:30:00.000Z', now = nowIso();
  const ex = await db.prepare('SELECT plan FROM pays WHERE id=?').bind(id).first(); if (ex) return ex.plan === o.id ? { ok: true, id, dup: true } : { ok: false, error: 'شناسه‌ی پرداخت تکراری است.' };
  const meth = p.kind === 'chq' ? 'chq' : p.kind === 'cash' ? 'cash' : q._xfer ? 'xfer' : 'pos';
  await db.batch([db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth,acct,payee,ctype) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, o.id, o.name || '', p.kind, p.part || 's', p.amount, p.due, p.no, p.bank, p.kind === 'chq' ? 'wait' : 'ok', at, p.by, tcut('دریافت در ' + pr2J(day) + (p.note ? ' — ' + p.note : ''), 300), now, p.pos || '', meth,
      q._xfer || '', p.kind === 'chq' && FIN1_PAYEE.includes(q.payee) ? q.payee : '', p.kind === 'chq' && FIN1_CT[q.ctype] ? q.ctype : ''), bump(db)]);
  FIN_FP = ''; FIN_SYNC_AT = 0;
  return { ok: true, id, past: day };
}
/* the arc6 base, for a paper file or a patient not found: posted against 3103 like paper payments; called only by arc6PastPay */
async function arc6PastPayPaper(db, req, role) {
  await arc6Init(db);
  const o = await getRow(db, String(req.id || '')); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const q = req.pay || {}, day = q.day, td = tehranDay();
  if (!isDay(day) || day >= td || day < '1990-01-01') return { ok: false, error: 'تاریخ پرداخت درست نیست.' };
  const set = await finSet(db); if (set.lockDay && day <= set.lockDay) return { ok: false, error: 'این تاریخ در دوره‌ی بسته‌شده‌ی حسابداری است (' + set.lockDay + ').' };
  const p = cleanPay(q); if (!p.kind) return { ok: false, error: 'نوع پرداخت را انتخاب کنید.' }; if (!p.amount) return { ok: false, error: 'مبلغ را وارد کنید.' };
  if (p.kind === 'chq' && !p.due) return { ok: false, error: 'تاریخ سررسید چک را درست وارد کنید.' }; { const e1 = id1Chq(p); if (e1) return { ok: false, error: e1 }; }
  const id = tcut(req.pid, 60) || ('pp-' + (tcut(req.sendId, 50) || uuid())), at = day + 'T08:30:00.000Z', now = nowIso();
  const ex = await db.prepare('SELECT plan FROM pays WHERE id=?').bind(id).first(); if (ex) return ex.plan === o.id ? { ok: true, id, dup: true } : { ok: false, error: 'شناسه‌ی پرداخت تکراری است.' };
  const meth = p.kind === 'chq' ? 'chq' : p.kind === 'cash' ? 'cash' : p.pos ? 'pos' : 'xfer';
  if (p.kind === 'chq') await db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, o.id, o.name || '', 'chq', p.part, p.amount, p.due, p.no, p.bank, 'wait', at, p.by, tcut('دریافت در ' + pr2J(day) + (p.note ? ' — ' + p.note : ''), 300), now, '', meth).run();
  else await db.prepare('INSERT OR IGNORE INTO pays (id,plan,name,kind,part,amount,due,no,bank,st,at,by,note,upd,pos,meth) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, o.id, o.name || '', 'arc', p.part || 's', p.amount, '', '', p.bank || '', 'ok', at, p.by, a6PayNote({ meth, bank: p.bank, note: p.note }), now, p.pos || '', meth).run();
  await bump(db).run(); FIN_FP = ''; FIN_SYNC_AT = 0;
  return { ok: true, id, past: day };
}
async function arc6Meta(db) {
  await finInit(db);
  const { results } = await db.prepare(`SELECT name FROM fin_payee WHERE kind='doctor' AND active=1 ORDER BY ord, name`).all();
  return { ok: true, docs: results.map(r => r.name), def: { unc: 0, heal: 0 } };
}
/* before the role switch: v6 save, earlier-dated payments, master doctor list */
async function arc6Route(db, req, role) {
  /* dm6 (owner, 2026-11-24): payment requests, petty cash, hand-over, financial documents (dm6Route) */
  if (req && req.action === 'dm6') return dm6Route(db, req, role);
  /* dm3 (owner, 2026-11-24): demo — no «سایر کلینیک‌ها», no «تعامل لابراتوار و پزشک»; booking task after the impression */
  if (role === 'oclin' || role === 'lfdoc' || role === 'lflab') return { ok: false, error: 'این کارتابل در این نسخه نیست.' };
  const a = String(req && req.action || ''); if (a === 'oc' || a === 'lf' || a === 'lfPw') return { ok: false, error: 'این بخش در این نسخه نیست.' };
  const r = await arc6RouteCore.apply(this, arguments);
  try { if (a === 'lb' && req.op === 'arrived' && r && r.ok) { const l = await db.prepare('SELECT plan FROM labs WHERE id=?').bind(String(req.lid || '')).first();
    if (l && l.plan && await db.prepare("SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('tryin','rabt','deliv','rscr')").bind(l.plan, tehranDay()).first())
      await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='نوبت از قبل داده شده' WHERE plan=? AND kind='labready' AND done=0").bind(nowIso(), l.plan), bump(db)]); } } catch (e) { console.error('dm3 arrived', e && e.message); }
  return r; }
/* the inner layers (lb1 … fix7a) and the arc6 base: actions answered before the role switch; called only by arc6Route */
async function arc6RouteCore(db, req, role) {
  /* lb1: no lab cartable in this version; the lb action */
  if (role === 'lab') return { ok: false, error: 'کارتابل لابراتوار در این نسخه نیست.' }; if (req && req.action === 'lb') return lb(db, req, role);
  /* m54c (owner, 2026-11-18): m54Pat «set» and m54Surg refused, «get» gives only the closed state */
  { const a = req && req.action;
  if (a === 'm54Surg' || (a === 'm54Pat' && String(req.op || 'get') !== 'get')) return { ok: false, error: 'این بخش برداشته شده است.' };
  if (a === 'm54Pat') { const id = String(req.id || ''); if (!id) return { ok: false, error: 'بیمار مشخص نیست.' }; return { ok: true, p: {}, s: {}, c: parse(await kvGet(db, 'm54c:' + id), null) }; } }
  /* m54a: m54Pat / m54Surg / m54Close */
  { const a = req && req.action;
  if (a === 'm54Pat') return m54Pat(db, req, role); if (a === 'm54Surg') return m54Surg(db, req, role); if (a === 'm54Close') return m54Close(db, req, role); }
  /* m52a: m52SurgDisc */
  if (req && req.action === 'm52SurgDisc') return m52SurgDisc(db, req, role);
  /* m51a: m51Dup */
  if (req && req.action === 'm51Dup') return m51Dup(db, req, role);
  /* m50b: m50PayMode */
  if (req && req.action === 'm50PayMode') return m50PayMode(db, req, role);
  /* m43c: tariffs and doctor shares (manager only) */
  if (req && ['m43Get', 'm43Save', 'm43Apply'].includes(req.action)) { if (role !== 'manager') return { ok: false, error: 'تعرفه و سهم پزشکان فقط با ورود مدیر است.' };
    return req.action === 'm43Get' ? m43Get(db) : req.action === 'm43Save' ? m43Save(db, req) : m43Apply(db, req); }
  /* m43b: surgFix */
  if (req && req.action === 'surgFix') return once(db, req.sendId, () => m43bFix(db, req, role), 'surgFix');
  /* m42d: correcting a surgery session (surgEditList / surgEdit) */
  if (req && req.action === 'surgEditList') return role === 'surgery' ? m42dList(db) : { ok: false, error: 'این فهرست برای ورود پزشک است.' };
  if (req && req.action === 'surgEdit') { if (role !== 'surgery') return { ok: false, error: 'ویرایش جلسه‌ی جراحی فقط با ورود پزشک (کارتابل روز جراحی) ممکن است.' };
    return once(db, req.sendId, () => m42dEdit(db, req, role), 'surgEdit'); }
  /* m42: shared passwords of the cartables (manager only) */
  if (req && (req.action === 'pwShared' || req.action === 'pwSharedGet')) return role === 'manager' ? m42Shared(db, req) : { ok: false, error: 'فقط مدیر رمزهای مشترک را خاموش و روشن می‌کند.' };
  /* fix7a: fx7aLeft / fx7aBack / fx7aName, a patient without a name, online-form claim */
  { const a = req && req.action;
  if (a === 'fx7aLeft') return fx7aLeft(db, req, role);
  if (a === 'fx7aBack') return fx7aBack(db, req, role);
  if (a === 'fx7aName') return fx7aName(db, req, role);
  if (a === 'sendDoc' && req.kind !== 'surg' && req.id && !tcut(req.name, 200) && role === 'staff') { const o = await getRow(db, tcut(req.id, 60)); if (o && !o.name) return { ok: false, error: 'NONAME|' + o.id + '|این بیمار نام ندارد. برای ارسال به پزشک، نام بیمار لازم است؛ نام را بنویسید تا در پرونده ثبت شود.' }; }
  if (a === 'queueAdd' && req.intake && (role === 'staff' || role === 'consultant')) { const g = await fx7aIntakeClaim(db, req); if (g) return g; } }
  /* arc6 base: v6 save, earlier-dated payments, master doctor list */
  const a = req.action;
  if (a === 'fxArc' && req.arc && typeof req.arc === 'object' && req.arc.v6) return req.sendId ? once(db, req.sendId, () => arc6Save(db, req, role), 'fxArc6') : arc6Save(db, req, role);
  if (a === 'payAdd' && req.pay && typeof req.pay === 'object' && req.pay.day && req.pay.day !== tehranDay()) return req.sendId ? once(db, req.sendId, () => arc6PastPay(db, req, role), 'payAdd') : arc6PastPay(db, req, role);
  if (a === 'arc6Meta') return arc6Meta(db);
  return null;
}
/* after any payment change: a settled / remaining-debt paper file keeps its balance */
async function arc6After(out, req, env) {
  try {
    if (!out || typeof out !== 'object' || out.ok === false) return out;
    const a = req.action, db = env.DB;
    if ((a === 'get' || a === 'pdfFull') && ['doctor', 'surgery', 'lab', 'inventory'].includes(req._role) && out.data && out.data.arc && out.data.arc.v6) { const A = out.data.arc; (A.lines || []).forEach(l => { delete l.price; delete l.amt; }); ['cost', 'net', 'dc', 'dd', 'disc', 'imp', 'vt', 'rem', 'settled'].forEach(k => delete A[k]); return out; }
    if (!['payAdd', 'paySet', 'refundPay', 'settleDone', 'fx4Refund', 'fx4RefundCancel'].includes(a)) return out;
    let id = String(req.id || req.plan || '');
    if (a === 'paySet' && req.pid) { const p = await db.prepare('SELECT plan FROM pays WHERE id=?').bind(String(req.pid)).first(); id = p ? p.plan : ''; }
    if (a === 'refundPay' && !id && req.rid) { const r = await db.prepare('SELECT plan FROM refunds WHERE id=?').bind(String(req.rid)).first(); id = r ? r.plan : ''; }
    if (id && id.startsWith('arc-')) await arc6Sync(db, id);
  } catch (e) { console.error('arc6After', e && e.message); }
  return out;
}
Object.assign(STAFF_ACTIONS, { arc6Meta: 1 }); Object.assign(ACC_ACTIONS, { arc6Meta: 1, fxArc: 1 }); Object.assign(SURG_ACTIONS, { arc6Meta: 1 }); Object.assign(DOC_ACTIONS, { arc6Meta: 1 }); Object.assign(MGR_ACTIONS, { arc6Meta: 1 });
