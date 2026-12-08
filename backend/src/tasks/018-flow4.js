/* ---- flow4: partial surgery that the patient does not continue ---- */
async function surgStop(db, req) {
  /* ex1: what the patient still owes when he does not continue — asked first (EX1|owe|name), then waived or collected */
  const o = await getRow(db, req.id);
  let r = null;
  if (o && o.queue === 'surgpart') { const owe = await ex1Owe(db, o, r => { const sg = parse(r.surg, null) || {}; const ac = Number(sg.actual), pl = Number(sg.planned); sg.diff = (Number.isFinite(ac) ? ac : 0) - (Number.isFinite(pl) ? pl : 0); return Object.assign({}, r, { surg: JSON.stringify(sg), queue: 'surgdone' }); });
    if (owe > 0) { if (!ex1Valid(req.ex1)) r = { ok: false, error: 'EX1|' + owe + '|' + (o.name || '') }; else req._ex1owe = owe; } }
  if (!r) {
    /* fix7b A3: a prosthesis record without a stage does not stop the prosthesis start */
    const id = String(req.id || ''), o7 = await getRow(db, id), stash = o7 && o7.queue === 'surgpart' ? await fx7bStash(db, o7) : null;
    try { r = await surgStopCore(db, req); } catch (e) { if (stash) await fx7bUnstash(db, id, stash, false); throw e; }
    if (stash) await fx7bUnstash(db, id, stash, !!(r && r.ok !== false));
    /* r2 (fix7d): an open refund is netted against a new extra surgery cost */
    if (r && r.ok) { try { const n = await fx7NetPlan(db, req.id, req.by || 'سیستم', 'staff'); if (n.used) { r.settle = n.settle; r.fx7net = n.used; } } catch (e) { console.error('fix7d net', e && e.message); } }
    /* ex1 */
    if (r && r.ok && req._ex1owe) await ex1Apply(db, o, req, 'ادامه ندادن جراحی').catch(e => console.error('ex1 apply', e && e.message));
  }
  /* m53a: the held impression task comes back */
  try { if (r && r.ok && req && req.id) await m53Release(db, String(req.id)); } catch (e) { console.error('m53a stop', e && e.message); }
  return r;
}
/* flow4 base: partial surgery that the patient does not continue */
async function surgStopCore(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  if (o.queue !== 'surgpart') return { ok: false, error: 'این بیمار جراحی ناتمام ندارد.' };
  const sg = parse(o.surg, null) || {}, now = nowIso(), by = tcut(req.by, 60);
  sg.finished = true; sg.finishedAt = now; sg.stopped = { at: now, by, note: tcut(req.note, 300) || 'بیمار جلسه‌های بعد را ادامه نداد' };
  const ac = Number(sg.actual), pl = Number(sg.planned); sg.diff = (Number.isFinite(ac) ? ac : 0) - (Number.isFinite(pl) ? pl : 0);
  const nd = sg.diff - (Number(sg.settledDiff) || 0), settle = nd ? 'pending' : (o.settle === 'done' ? 'done' : '');
  const ops = [db.prepare(`UPDATE plans SET surg=?, queue='surgdone', settle=?, updatedAt=? WHERE id=? AND queue='surgpart'`).bind(JSON.stringify(sg), settle, now, o.id), closeTasks(db, o.id, ['book'], 'بیمار ادامه نداد'),
    db.prepare(`UPDATE appts SET st='cancel' WHERE plan=? AND st='set' AND day>=? AND kind IN ('surg','tooth','soft')`).bind(o.id, tehranDay()), bump(db)];
  if (!o.pros && (sg.sessions || []).some(x => Object.keys(x.imp || {}).length)) ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr2Init(o, null, addMonths(4), by, 'جراحی ناتمام بسته شد؛ دوره‌ی جوش خوردن ایمپلنت')), o.id));
  await db.batch(ops);
  return { ok: true, settle };
}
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
function evPlanDiff(prev, d) {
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
async function evPlanOf(db, req, out) {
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
async function evTitle(db, req, out) {
  /* fix7a: history titles (consultant opens; fx7aLeft / fx7aBack / fx7aName) */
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
    case 'save': { const df = evPlanDiff(req._prev, Object.assign({ _total: req.record && req.record.total }, d)); return [d.status === 'draft' ? 'پیش‌نویس طرح ذخیره شد' : 'طرح ویرایش شد', df]; }
    case 'toConsult': { const df = evPlanDiff(req._prev, Object.assign({ _total: req.record && req.record.total }, d)); return ['طرح به مشاور ارسال شد', df]; }
    case 'confirm': { const nx = { book: 'نوبت جراحی بعداً', today: 'جراحی همین امروز' }[req.next] || ''; const df = evPlanDiff(req._prev, Object.assign({ _total: req.record && req.record.total }, d)); return [(req._prev && (req._prev.status === 'confirmed' || req._prev.status === 'modified')) ? 'طرح دوباره تأیید شد' : 'طرح تأیید شد', ['مبلغ ' + evMoney(req.record && req.record.total), req.sign ? 'با امضای بیمار' : 'بدون امضا', nx, df].filter(Boolean).join(' · ')]; }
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
async function evLog(db, req, out) {
  if (!req || !req._role || !out || out.ok === false || out.same || out.stale) return;
  if (!EV_CAT[req.action] && req.action !== 'payAdd' && req.action !== 'wbSnooze') return;
  const plan = await evPlanOf(db, req, out); if (!plan) return;
  const t = await evTitle(db, req, out); if (!t) return;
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
  if (role === 'doctor' || role === 'surgery') items = items.filter(e => e.cat !== 'fin').map(e => Object.assign(e, { title: sec6Money(e.title), detail: sec6Money(e.detail) }));
  if (!['staff', 'consultant', 'doctor'].includes(role)) items.forEach(e => { e.canUndo = 0; });
  /* fix6a: only the newest change of a patient can be undone */
  { const nw = await f6Newest(db, String(req.id || '')); items.forEach(x => { if (!nw || x.id !== nw.id) x.canUndo = 0; }); }
  return { ok: true, items };
}
/* snapshot around a mutation, so it can be undone as a whole */
async function evSnap(db, plan) {
  const [o, t, a, l] = await db.batch([db.prepare('SELECT pros FROM plans WHERE id=?').bind(plan), db.prepare('SELECT id, done, doneAt FROM tasks WHERE plan=?').bind(plan), db.prepare('SELECT id, st FROM appts WHERE plan=?').bind(plan), db.prepare('SELECT id, st, data FROM labs WHERE plan=?').bind(plan)]);
  const pr = o.results[0] ? parse(o.results[0].pros, null) : null;
  return { pros: pr ? JSON.stringify(Object.assign({}, pr, { log: undefined })) : '', labd: Object.fromEntries(l.results.map(x => [x.id, x.data || ''])), stage: pr ? pr.stage : null, tasks: Object.fromEntries(t.results.map(x => [x.id, [x.done, x.doneAt]])), appts: Object.fromEntries(a.results.map(x => [x.id, x.st])), labs: Object.fromEntries(l.results.map(x => [x.id, x.st])) };
}
function evDiffSnap(b, a) {
  const u = { newTasks: Object.keys(a.tasks).filter(k => !(k in b.tasks)), newAppts: Object.keys(a.appts).filter(k => !(k in b.appts)), tasks: {}, appts: {}, labs: {}, stage: b.stage !== a.stage ? b.stage : undefined, pros: b.pros !== undefined && b.pros !== a.pros ? b.pros : undefined, labd: {} };
  for (const k in b.labd || {}) if (a.labd && k in a.labd && b.labd[k] !== a.labd[k]) u.labd[k] = b.labd[k];
  for (const k in b.tasks) if (k in a.tasks && (b.tasks[k][0] !== a.tasks[k][0])) u.tasks[k] = b.tasks[k];
  for (const k in b.appts) if (k in a.appts && b.appts[k] !== a.appts[k]) u.appts[k] = b.appts[k];
  for (const k in b.labs) if (k in a.labs && b.labs[k] !== a.labs[k]) u.labs[k] = b.labs[k];
  return u;
}
async function apptSet2(db, req) {
  if (req.sms) return apptSet0(db, req);
  const a0 = await db.prepare('SELECT plan FROM appts WHERE id=?').bind(String(req.aid || '')).first();
  const before = a0 && a0.plan ? await evSnap(db, a0.plan) : null;
  const out = await apptSet0(db, req);
  if (out && out.ok && before) { const after = await evSnap(db, a0.plan); out._undo = Object.assign(evDiffSnap(before, after), { plan: a0.plan }); }
  return out;
}
async function evUndo(db, req) {
  /* fix6a: only the newest change of a patient can be undone */
  { const e6 = await db.prepare('SELECT id, plan, undone FROM events WHERE id=?').bind(String(req.eid || '')).first();
    if (e6 && e6.plan && !e6.undone) { const nw = await f6Newest(db, e6.plan); if (nw && nw.id !== e6.id) return { ok: false, error: 'بعد از این مورد تغییر دیگری برای همین بیمار ثبت شده است؛ فقط آخرین تغییر را می‌شود برگرداند.' }; } }
  const e = await db.prepare('SELECT * FROM events WHERE id=?').bind(String(req.eid || '')).first();
  if (!e || !e.undo) return { ok: false, error: 'این مورد قابل برگرداندن نیست.' };
  if (e.undone) return { ok: false, error: 'قبلاً برگردانده شده است.' };
  if (Date.now() - Date.parse(e.at) > 864e5) return { ok: false, error: 'بیش از یک روز گذشته؛ دیگر قابل برگرداندن نیست.' };
  const u = parse(e.undo, null); if (!u) return { ok: false, error: 'اطلاعات برگرداندن ناقص است.' };
  const ops = [];
  for (const id of u.newTasks || []) ops.push(db.prepare('DELETE FROM tasks WHERE id=?').bind(id));
  for (const id of u.newAppts || []) ops.push(db.prepare('DELETE FROM appts WHERE id=?').bind(id));
  for (const id in u.tasks || {}) ops.push(db.prepare('UPDATE tasks SET done=?, doneAt=? WHERE id=?').bind(u.tasks[id][0], u.tasks[id][1] || '', id));
  for (const id in u.appts || {}) ops.push(db.prepare('UPDATE appts SET st=? WHERE id=?').bind(u.appts[id], id));
  for (const id in u.labs || {}) ops.push(db.prepare('UPDATE labs SET st=?, upd=? WHERE id=?').bind(u.labs[id], nowIso(), id));
  for (const id in u.labd || {}) ops.push(db.prepare('UPDATE labs SET data=? WHERE id=?').bind(u.labd[id], id));
  if (u.pros !== undefined && u.pros !== null) { const o = await getRow(db, u.plan); const cur = o ? parse(o.pros, null) : null, pb = u.pros ? parse(u.pros, null) : null;
    if (pb && o) { pb.log = ((cur && cur.log) || []).concat([{ k: pb.stage, at: nowIso(), by: tcut(req.by, 60), note: 'برگردانده شد' }]).slice(-80); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pb), u.plan)); }
    else if (!pb && o) ops.push(db.prepare('UPDATE plans SET pros=NULL WHERE id=?').bind(u.plan)); }
  else if (u.stage !== undefined && u.stage !== null) { const o = await getRow(db, u.plan); const pr = o ? parse(o.pros, null) : null; if (pr) { pr.log = (pr.log || []).filter(x => !(x.k === pr.stage && Date.parse(x.at) >= Date.parse(e.at) - 5000)); pr.stage = u.stage; pr.at = nowIso(); pr.log.push({ k: u.stage, at: pr.at, by: tcut(req.by, 60), note: 'برگردانده شد' }); ops.push(db.prepare('UPDATE plans SET pros=? WHERE id=?').bind(JSON.stringify(pr), u.plan)); } }
  ops.push(db.prepare('UPDATE events SET undone=1 WHERE id=?').bind(e.id), bump(db), lbump(db));
  await db.batch(ops);
  return { ok: true, title: e.title, id: u.plan };
}
/* one-time: rebuild history from the audit table */
async function evBackfill(db) {
  if (await kvGet(db, 'hist1')) return;
  const { results } = await db.prepare(`SELECT a.* FROM audit a JOIN plans p ON p.id=a.target WHERE a.action IN ('queueAdd','queueUpdate','queueOpen','queueReopen','toConsult','save','confirm','undecided','undecidedSet','bookLost','bookUndo','toSurgery','surgSave','surgStop','settleDone','discharge','rxGive','payAdd','paySet','refundPay','apptSave','apptSet','taskDone','prosSet','labNew','labSet','fileAdd','fileDel','setPhoto','patLink') ORDER BY a.at`).all();
  const ops = [];
  for (const r of results) {
    const i = parse(r.info, {}) || {}; let title = '', detail = '';
    const T = { queueAdd: 'پذیرش شد', queueUpdate: 'اطلاعات پذیرش ویرایش شد', queueOpen: 'پزشک طرح درمان را باز کرد', queueReopen: 'دوباره به کارتابل پزشک فرستاده شد', toConsult: 'طرح به مشاور ارسال شد', save: 'طرح ذخیره شد', confirm: 'طرح تأیید شد', undecided: 'بیمار مردد است', undecidedSet: 'تصمیم بیمار مردد ثبت شد', bookLost: 'انصراف داد؛ به بایگانی رفت', bookUndo: 'انصراف برگردانده شد', toSurgery: 'به جراحی ارجاع شد', surgSave: 'جلسه‌ی جراحی ثبت شد', surgStop: 'جراحی ناتمام بسته شد', settleDone: 'تسویه‌ی اختلاف هزینه', discharge: 'ترخیص شد', rxGive: 'نسخه چاپ شد', payAdd: 'پرداخت ثبت شد', paySet: 'وضعیت پرداخت تغییر کرد', refundPay: 'استرداد پرداخت شد', apptSave: 'نوبت ثبت شد', apptSet: 'وضعیت نوبت تغییر کرد', taskDone: 'کار انجام شد', prosSet: 'مرحله‌ی پروتز تغییر کرد', labNew: 'سفارش لابراتوار ثبت شد', labSet: 'وضعیت لابراتوار تغییر کرد', fileAdd: 'فایل اضافه شد', fileDel: 'فایل حذف شد', setPhoto: 'عکس بیمار ثبت شد', patLink: 'لینک بیمار ساخته شد' };
    title = T[r.action] || r.action;
    if (r.action === 'payAdd' && i.pay) title += ': ' + (EV_PAYK[i.pay.kind] || '') + ' ' + evMoney(i.pay.amount);
    if (r.action === 'paySet') title = (i.payRow ? (EV_PAYK[i.payRow.kind] || '') + ' ' + evMoney(i.payRow.amount) + ' ' : 'پرداخت ') + (EV_PAYST[i.st] || i.st || '');
    if (r.action === 'apptSave' && i.appt) { title = 'نوبت ثبت شد: ' + (EV_AK[i.appt.kind] || i.appt.kind || ''); detail = [i.appt.day, i.appt.time].filter(Boolean).join(' · '); }
    if (r.action === 'apptSet' && i.st) title = 'نوبت: ' + (EV_AST[i.st] || i.st);
    if (r.action === 'prosSet' && i.stage) title = 'مرحله‌ی پروتز: ' + (EV_PR[i.stage] || i.stage);
    if (r.action === 'labSet' && i.st) title = 'لابراتوار: ' + (EV_LB[i.st] || i.st);
    if (r.action === 'surgSave') { title = i.finish ? 'جلسه‌ی جراحی ثبت و درمان جراحی تمام شد' : 'جلسه‌ی جراحی ثبت شد'; if (i.actual) detail = 'هزینه‌ی واقعی ' + evMoney(i.actual); }
    if (r.action === 'confirm' && i.next) detail = { book: 'نوبت جراحی بعداً', today: 'جراحی همین امروز' }[i.next] || '';
    if (r.action === 'taskDone' && i.undo) title = 'انجام کار برگردانده شد';
    if (i.note && !detail) detail = String(i.note).slice(0, 200);
    ops.push(db.prepare('INSERT INTO events (id,plan,at,user,role,kind,cat,title,detail,undo,undone) VALUES (?,?,?,?,?,?,?,?,?,\'\',0)').bind(uuid(), r.target, r.at, tcut(r.user || '', 60), r.role || '', r.action, EV_CAT[r.action] || 'fin', tcut(title, 200), tcut(detail, 500)));
  }
  for (let i = 0; i < ops.length; i += 100) await db.batch(ops.slice(i, i + 100));
  await kvSet(db, 'hist1', nowIso()).run();
}
/* ---- patch-walk: hide money fields from roles that must not see them ----
   doctor: no payment terms (pay). surgery: no payment schedule (only the discount keys the surgery sheet needs to net the actual cost).
   full (PDF for surgery/doctor): also blank every tariff (price / brand prices) — the finance-free PDF does not use them. */
function pwStripSec(S) {
  if (!S || typeof S !== 'object') return S;
  const o = {};
  for (const k in S) { const v = S[k]; if (v && typeof v === 'object' && !Array.isArray(v) && ('price' in v || 'bp' in v)) { const c = Object.assign({}, v); if ('price' in c) c.price = ''; if (c.bp && typeof c.bp === 'object') { const b = {}; for (const z in c.bp) b[z] = ''; c.bp = b; } o[k] = c; } else o[k] = v; }
  return o;
}
function hideMoney(d, role, full) {
  if (!d || typeof d !== 'object') return d;
  const o = Object.assign({}, d);
  if (role === 'surgery' && !full && o.pay && typeof o.pay === 'object') { const p = {}; for (const k of ['disc', 'cs', 'cp']) if (o.pay[k] !== undefined && String(o.pay[k]).trim() !== '') p[k] = o.pay[k]; fx6bSurgPay(o, p); /* fix6b A1 */ if (Object.keys(p).length) o.pay = p; else delete o.pay; }
  else delete o.pay;
  if (full) { o.s = pwStripSec(o.s); if (o.s2) o.s2 = pwStripSec(o.s2); if (Array.isArray(o.sx)) o.sx = o.sx.map(pwStripSec); }
  return o;
}