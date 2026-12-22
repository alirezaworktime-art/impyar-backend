/* ===== hist: recorded patient history (events) + full undo ===== */
const EV_SEC = { imp: 'پایه ایمپلنت', crw: 'روکش', pon: 'پونتیک', gbr: 'GBR', vip: 'VIP/GBR', ext: 'کشیدن', surg: 'دندان نهفته', cbct: 'CT scan', aox: 'All on X', ovd: 'اوردنچر', sub: 'ساب‌پریوستئال', sin: 'سینوس لیفت', alv: 'آلوئولوپلاستی', fgg: 'FGG', ram: 'بلاک راموس', tmp: 'روکش موقت', anes: 'بیهوشی', cnt: 'تعداد کل' };
const EV_AK = { visit: 'ویزیت', postop: 'ویزیت بعد از جراحی', surg: 'جراحی', uncover: 'آنکاوری', impr: 'قالب‌گیری', tryin: 'تست رزین', deliv: 'تحویل کار نهایی', suture: 'کشیدن بخیه', check: 'چکاپ', other: 'ویزیت', tooth: 'جراحی دندان نهفته', soft: 'جراحی بافت نرم', rscr: 'امتحان رزین پیچ‌شونده', rabt: 'امتحان رزین اباتمنت', pother: 'سایر (پروتز)', chks: 'چکاپ جراحی', chkp: 'چکاپ پروتز', rpr: 'ترمیم / سفت کردن پیچ', rmv: 'برداشتن ایمپلنت' };
const EV_TK = { numb: 'تماس چک بی‌حسی', week: 'تماس چکاپ یک هفته', suture: 'نوبت کشیدن بخیه', uncover: 'نوبت آنکاوری', impr: 'نوبت قالب‌گیری', labready: 'کار لابراتوار آماده', recall: 'ریکال', fol1: 'پیگیری اول (مردد)', fol4: 'پیگیری دوم (مردد)', fol3: 'پیگیری سوم (مردد)', book: 'نوبت‌دهی جراحی', reno: 'نوبت دوباره', pweek: 'تماس یک هفته بعد از تحویل', pcall: 'تماس دوباره (توقف پروتز)', pfail: 'برداشتن ایمپلنت', repair: 'نوبت ترمیم بعد از تحویل' };
const EV_PR = { tmpd: 'موقت فوری تحویل شد', tmpx: 'موقت فوری All-on-X', heal: 'ترمیم', impr: 'قالب‌گیری', jig: 'تست جیگ', lab: 'لابراتوار', rabt: 'تست اباتمنت', frame: 'تست فریم', bite: 'موم و بایت', tryin: 'تست رزین', deliv: 'تحویل', done: 'تحویل شد', fail: 'شکست ایمپلنت', pause: 'توقف به خواست بیمار', repair: 'مشکل بعد از تحویل' };
const EV_LB = { new: 'ثبت شد', recv: 'لابراتوار دریافت کرد', making: 'در حال ساخت', ready: 'آماده شد', redo: 'برگشت برای اصلاح', done: 'تمام شد', cancel: 'لغو شد' };
const EV_PAYK = { cash: 'نقد', card: 'کارتخوان', chq: 'چک' }, EV_PAYST = { ok: 'وصول شد', wait: 'در انتظار', bounce: 'برگشت خورد', del: 'حذف شد', set: 'تعیین شد' };
const EV_AST = { done: 'انجام شد', noshow: 'بیمار نیامد', cancel: 'لغو شد', set: 'به حالت تعیین‌شده برگشت' };
const EV_RL = { staff: 'منشی', doctor: 'پزشک طرح درمان', consultant: 'مشاور', surgery: 'پزشک', manager: 'مدیر', accountant: 'حسابدار', lab: 'لابراتوار', inventory: 'انبار', system: 'سیستم' };
const evMoney = n => { n = Math.round(Number(n) || 0); return n.toLocaleString('en-US') + ' تومان'; };
const EV_CAT = { sendDoc: 'appt', apptRef: 'appt', prosSess: 'pros', prosRef: 'pros', labStart: 'pros', pay: 'fin', paySet: 'fin', settleDone: 'fin', refundPay: 'fin', confirm: 'plan', save: 'plan', toConsult: 'plan', queueReopen: 'plan', undecided: 'plan', undecidedSet: 'plan', bookLost: 'plan', bookUndo: 'plan', apptSave: 'appt', apptSet: 'appt', taskDone: 'appt', toSurgery: 'surg', surgSave: 'surg', surgStop: 'surg', discharge: 'surg', rxGive: 'surg', prosSet: 'pros', prosAct: 'pros', labNew: 'pros', labSet: 'pros', queueAdd: 'plan', queueUpdate: 'plan', queueOpen: 'plan', queueDelete: 'plan', fileAdd: 'file', fileDel: 'file', setPhoto: 'file', patLink: 'file', intakeNew: 'file', evUndo: 'appt', fxNote: 'plan', fxFile: 'plan', fxArc: 'plan', fx7aLeft: 'plan', fx7aBack: 'plan', fx7aName: 'plan' }; /* fx*: fx1 stage notes / file no. / paper archive; fx7a*: fix7a history titles */
function describePlanChanges(prev, d) {
  if (!prev || !d) return '';
  const L = [], pt = Number(prev.total) || 0, nt = Number(d._total) || 0;
  if (pt !== nt && (pt || nt)) L.push('مبلغ ' + evMoney(pt) + ' ← ' + evMoney(nt));
  const BR = { ir: 'ایرانی', ko: 'کره‌ای', it: 'ایتالیایی', sw: 'سوئیسی', rt: 'Root', ref: 'ارجاع به مشاور' };
  if ((prev.brand || '') !== (d.brand || '') && (prev.brand || d.brand)) L.push('برند ' + (BR[prev.brand] || prev.brand || '—') + ' ← ' + (BR[d.brand] || d.brand || '—'));
  const pp = prev.pay || {}, np = d.pay || {}; const PK = { opt: 'نوع پرداخت', cs: 'درصد نقد جراحی', cp: 'درصد نقد پروتز', n1: 'تعداد چک جراحی', n3: 'تعداد چک پروتز', disc: 'تخفیف', cash: 'جمع نقد', chq1: 'تاریخ چک اول' };
  const ch = Object.keys(PK).filter(k => String(pp[k] ?? '') !== String(np[k] ?? '')).map(k => PK[k]); if (ch.length) L.push('شرایط پرداخت: ' + ch.join('، '));
  const ps = prev.s || {}, ns = d.s || {}; const sec = [...new Set([...Object.keys(ps), ...Object.keys(ns)])].filter(k => JSON.stringify(ps[k] || null) !== JSON.stringify(ns[k] || null)).map(k => EV_SEC[k] || k);
  if (sec.length) L.push('بخش‌ها: ' + sec.slice(0, 8).join('، ') + (sec.length > 8 ? '…' : ''));
  return L.join(' · ');
}
async function findPlanOfAction(db, req, out) {
  if (req.action === 'taskDone' && req.id) { const t = await db.prepare('SELECT plan FROM tasks WHERE id=?').bind(String(req.id)).first(); return t ? t.plan : ''; }
  if (req.action === 'evUndo') return (out && out.id) || '';
  if (req.appt && typeof req.appt === 'object' && req.appt.plan) return String(req.appt.plan);
  if (req.id && typeof req.id === 'string') return req.id;
  if (req.record && req.record.id) return String(req.record.id);
  if (out && out.id && ['queueAdd', 'confirm', 'save', 'toConsult', 'undecided', 'fxArc'].includes(req.action)) return String(out.id);
  if (req.aid) { const a = await db.prepare('SELECT plan FROM appts WHERE id=?').bind(String(req.aid)).first(); return a ? a.plan : ''; }
  if (req.pid && req.action === 'paySet') { const p = await db.prepare('SELECT plan FROM pays WHERE id=?').bind(String(req.pid)).first(); return p ? p.plan : ''; }
  if (req.lid) { const l = await db.prepare('SELECT plan FROM labs WHERE id=?').bind(String(req.lid)).first(); return l ? l.plan : ''; }
  if (req.rid) { const x = await db.prepare('SELECT plan FROM refunds WHERE id=?').bind(String(req.rid)).first(); return x ? x.plan : ''; }
  if (req.fid) { const f = await db.prepare('SELECT plan FROM files WHERE id=?').bind(String(req.fid)).first(); return f ? f.plan : ''; }
  if (req.eid) { const e = await db.prepare('SELECT plan FROM events WHERE id=?').bind(String(req.eid)).first(); return e ? e.plan : ''; }
  return '';
}
async function patientEventTitle(db, req, out) {
  /* fix7a: history titles (consultant opens; markPatientLeft / returnPlanToDoctor / savePatientName) */
  const a7 = req && req.action;
  if (a7 === 'queueOpen' && (req._role === 'consultant')) return ['مشاور پرونده را باز کرد', ''];
  if (a7 === 'fx7aLeft') return ['بیمار رفت؛ به پیگیری مردد رفت', [out && out.from ? 'از ' + (out.from === 'waiting' || out.from === 'reviewing' ? 'کارتابل پزشک طرح درمان' : 'کارتابل مشاور') : '', tcut(req.note, 300)].filter(Boolean).join(' · ')];
  if (a7 === 'fx7aBack') return ['مشاور طرح را به پزشک طرح درمان برگرداند', tcut(req.note, 400)];
  if (a7 === 'fx7aName') return ['نام بیمار ثبت شد', tcut(req.name, 200)];
  const a = req.action, d = (req.record && req.record.data) || {};
  switch (a) {
    case 'queueAdd': return ['پذیرش شد', [req.patient && req.patient.city ? 'شهر ' + req.patient.city : '', req.patient && req.patient.ref ? 'معرف: ' + req.patient.ref : ''].filter(Boolean).join(' · ')];
    case 'queueUpdate': return ['اطلاعات پذیرش ویرایش شد', ''];
    case 'queueOpen': return ['پزشک طرح درمان را باز کرد', ''];
    case 'queueReopen': return ['دوباره به کارتابل پزشک فرستاده شد', 'کارهای قبلی بسته و نوبت‌های جراحی آینده لغو شد'];
    case 'queueDelete': return ['از صف پذیرش حذف شد', ''];
    case 'save': { const df = describePlanChanges(req._prev, Object.assign({ _total: req.record && req.record.total }, d)); return [d.status === 'draft' ? 'پیش‌نویس طرح ذخیره شد' : 'طرح ویرایش شد', df]; }
    case 'toConsult': { const df = describePlanChanges(req._prev, Object.assign({ _total: req.record && req.record.total }, d)); return ['طرح به مشاور ارسال شد', df]; }
    case 'confirm': { const nx = { book: 'نوبت جراحی بعداً', today: 'جراحی همین امروز' }[req.next] || ''; const df = describePlanChanges(req._prev, Object.assign({ _total: req.record && req.record.total }, d)); return [(req._prev && (req._prev.status === 'confirmed' || req._prev.status === 'modified')) ? 'طرح دوباره تأیید شد' : 'طرح تأیید شد', ['مبلغ ' + evMoney(req.record && req.record.total), req.sign ? 'با امضای بیمار' : 'بدون امضا', nx, df].filter(Boolean).join(' · ')]; }
    case 'undecided': return ['بیمار مردد است', [req.reason ? 'دلیل: ' + req.reason : '', req.note].filter(Boolean).join(' · ')];
    case 'undecidedSet': return [req.to === 'lost' ? 'انصراف قطعی بیمار' : out && out.to === 'consult' ? 'بیمار پذیرفت؛ به کارتابل مشاور برگشت' : 'بیمار پذیرفت؛ به صف نوبت‌دهی رفت', out && out.to === 'consult' ? 'طرح هنوز تأیید و امضا نشده بود' : ''];
    case 'bookLost': return ['انصراف داد؛ به بایگانی رفت', 'نوبت‌های جراحی آینده لغو شد'];
    case 'bookUndo': return ['انصراف برگردانده شد', ''];
    case 'toSurgery': return ['به جراحی ارجاع شد', ''];
    case 'surgSave': { const n = out && out.n; return [(req.finish ? 'جلسه‌ی جراحی ' + n + ' ثبت و درمان جراحی تمام شد' : 'جلسه‌ی جراحی ' + n + ' ثبت شد'), [req.session && req.session.by ? 'جراح: ' + req.session.by : '', 'هزینه‌ی واقعی ' + evMoney(req.actual), out && out.settle === 'pending' ? 'اختلاف هزینه دارد؛ منتظر تسویه' : ''].filter(Boolean).join(' · ')]; }
    case 'surgStop': return ['جراحی ناتمام بسته شد (بیمار ادامه نداد)', out && out.settle === 'pending' ? 'منتظر تسویه' : ''];
    case 'settleDone': { const P = Array.isArray(req.pays) ? req.pays : []; const s = P.reduce((x, p) => x + (Number(String(p.amount).replace(/[^\d]/g, '')) || 0), 0); return ['تسویه‌ی اختلاف هزینه', [P.length ? 'دریافت ' + evMoney(s) + ' (' + P.map(p => EV_PAYK[p.kind] || p.kind).join('، ') + ')' : '', req.refund ? 'استرداد ' + evMoney(req.refund.amount) + ' به بیمار (حسابداری)' : '', req.note].filter(Boolean).join(' · ')]; }
    case 'discharge': return ['ترخیص شد', req.note || ''];
    case 'rxGive': return ['نسخه و دستورات بعد از جراحی چاپ شد', (out && out.items || []).map(x => x.title).join('، ')];
    case 'payAdd': { const p = req.pay || {}; if (out && out.dup) return null; let pos = ''; if (p.pos) { const b = await db.prepare('SELECT name FROM fin_bank WHERE id=?').bind(String(p.pos)).first(); pos = b ? ' (' + b.name + ')' : ''; } return ['پرداخت ثبت شد: ' + (EV_PAYK[p.kind] || p.kind) + ' ' + evMoney(p.amount) + pos, [p.part === 's' ? 'بابت جراحی' : p.part === 'p' ? 'بابت پروتز' : '', p.kind === 'chq' && p.due ? 'سررسید ' + p.due : '', p.note].filter(Boolean).join(' · ')]; }
    case 'paySet': { const pr = out && out.pay; return [(pr ? (EV_PAYK[pr.kind] || '') + ' ' + evMoney(pr.amount) + ' ' : 'پرداخت ') + (EV_PAYST[req.st] || req.st), req.note || '']; }
    case 'refundPay': return ['استرداد به بیمار پرداخت شد', { cash: 'نقد', card: 'کارت', bank: 'واریز' }[req.method] || ''];
    case 'apptSave': { const ap = req.appt || {}; return [(req.aid || req.task ? 'نوبت تعیین شد: ' : 'نوبت ثبت شد: ') + (EV_AK[ap.kind] || ap.kind || ''), [ap.day, ap.time, ap.doc ? 'با ' + ap.doc : '', ap.note].filter(Boolean).join(' · ')]; }
    case 'apptSet': { if (req.sms) return ['پیامک یادآوری نوبت فرستاده شد', '']; const a2 = await db.prepare('SELECT kind, day, time FROM appts WHERE id=?').bind(String(req.aid || '')).first(); return ['نوبت ' + (a2 ? (EV_AK[a2.kind] || a2.kind) + ' ' + (a2.day || '') : '') + ': ' + (EV_AST[req.st] || req.st), req.doc ? 'توسط ' + req.doc : '']; }
    case 'taskDone': { const t = await db.prepare('SELECT kind FROM tasks WHERE id=?').bind(String(req.id || '')).first(); return [(req.undo ? 'انجام کار برگردانده شد: ' : 'کار انجام شد: ') + (t ? (EV_TK[t.kind] || t.kind) : ''), req.note || '']; }
    case 'prosAct': return out && out.evt ? out.evt : null;
    case 'prosSet': return ['مرحله‌ی پروتز: ' + (EV_PR[req.stage] || req.stage), [req.rep ? 'تکرار مرحله' : '', req.note].filter(Boolean).join(' · ')];
    case 'lab4New': return ['کار تازه در لابراتوار', ((req.order || {}).for || '') + (req.clinic ? ' · کلینیک ' + req.clinic : '')];
    case 'labNew': { const o = req.order || {}; return ['سفارش لابراتوار ثبت شد', [o.type, (o.teeth || []).length ? (o.teeth || []).length + ' دندان' : '', req.due ? 'تحویل ' + req.due : ''].filter(Boolean).join(' · ')]; }
    case 'prosSess': return ['جلسه‌ی پروتز: ' + (L5_W[req.work] || req.work || '') + (req.result === 'ok' ? ' — تأیید' : req.result === 'redo' ? ' — اصلاح' : ''), [req.note || '', req.order ? 'سفارش لابراتوار ثبت شد' : ''].filter(Boolean).join(' · ')];
    case 'prosRef': return [req.op === 'clear' ? 'پایان ارجاع به پزشک پروتز' : 'ارجاع به پزشک پروتز', req.by ? 'توسط ' + req.by : ''];
    case 'sendDoc': return ['ارسال به پزشک: ' + (EV_AK[req.kind] || req.kind || ''), req.by ? 'توسط ' + req.by : ''];
    case 'apptRef': { const a1 = await db.prepare('SELECT kind FROM appts WHERE id=?').bind(String(req.aid || '')).first(); return [(req.op === 'clear' ? 'لغو ارجاع نوبت' : 'ارجاع نوبت به پزشک') + (a1 ? ': ' + (EV_AK[a1.kind] || a1.kind) : ''), req.by ? 'توسط ' + req.by : '']; }
    case 'labStart': return ['لابراتوار: دریافت و شروع کار', req.note || ''];
    case 'labSet': return ['لابراتوار: ' + (EV_LB[req.st] || req.st || 'پیام'), req.note || ''];
    case 'fileAdd': return ['فایل اضافه شد', req.file ? (req.file.name || '') : ''];
    case 'fileDel': return ['فایل حذف شد', ''];
    case 'setPhoto': return ['عکس بیمار ثبت شد', ''];
    case 'patLink': return [req.off ? 'لینک بیمار غیرفعال شد' : 'لینک اختصاصی بیمار ساخته شد', ''];
    case 'evUndo': return ['برگردانده شد: ' + (out && out.title || ''), ''];
    case 'wbSnooze': return ['بازگشت بیمار به تعویق افتاد', ''];
    case 'fxFile': return req.op === 'next' ? null : ['شماره پرونده: ' + (out && out.file || ''), out && out.old && out.old !== out.file ? 'قبلی: ' + out.old : ''];
    case 'fxNote': return req.op === 'add' ? ['توضیح ثبت شد · ' + (FX_ST[out && out.stage] || ''), ''] : req.op === 'edit' ? ['توضیح ویرایش شد · ' + (FX_ST[out && out.stage] || ''), ''] : req.op === 'del' ? ['توضیح حذف شد', ''] : null;
    case 'fxArc': return [out && out.edit ? 'اطلاعات پرونده‌ی کاغذی ویرایش شد' : 'ورود از پرونده‌ی کاغذی (بایگانی)', (out && out.money) || ''];
    default: return null;
  }
}
async function logPatientEvent(db, req, out) {
  if (!req || !req._role || !out || out.ok === false || out.same || out.stale) return;
  if (!EV_CAT[req.action] && req.action !== 'payAdd' && req.action !== 'wbSnooze') return;
  const plan = await findPlanOfAction(db, req, out); if (!plan) return;
  const t = await patientEventTitle(db, req, out); if (!t) return;
  const who = (req._user && req._user.name) || (typeof req.by === 'string' && req.by.trim()) || '';
  const eid = uuid(); await db.prepare('INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,?,0)')
    .bind(eid, plan, nowIso(), tcut(who, 60), req._role, tcut(req.action, 30), EV_CAT[req.action] || 'fin', tcut(t[0], 200), tcut(t[1] || '', 500), out._undo ? JSON.stringify(out._undo).slice(0, 20000) : '').run();
  return eid;
}
async function events(db, req, role) {
  const id = String(req.id || ''); if (!id) return { ok: false, error: 'شناسه نیست.' };
  const lim = Math.min(500, Math.max(20, Number(req.limit) || 300));
  const r = await db.prepare('SELECT id, at, user, role, kind, cat, title, detail, undone, CASE WHEN undo<>\'\' THEN 1 ELSE 0 END canUndo FROM events WHERE plan=? ORDER BY at DESC LIMIT ?').bind(id, lim).all();
  let items = r.results.map(e => Object.assign(e, { who: e.user || EV_RL[e.role] || e.role, canUndo: e.canUndo && !e.undone && Date.now() - Date.parse(e.at) < 864e5 ? 1 : 0 }));
  if (role === 'doctor' || role === 'surgery') items = items.filter(e => e.cat !== 'fin').map(e => Object.assign(e, { title: maskMoneyInText(e.title), detail: maskMoneyInText(e.detail) }));
  if (!['staff', 'consultant', 'doctor'].includes(role)) items.forEach(e => { e.canUndo = 0; });
  /* fix6a: only the newest change of a patient can be undone */
  { const nw = await getNewestPatientEvent(db, String(req.id || '')); items.forEach(x => { if (!nw || x.id !== nw.id) x.canUndo = 0; }); }
  return { ok: true, items };
}