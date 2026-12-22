/* one-time: rebuild history from the audit table */
async function backfillPatientEvents(db) {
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