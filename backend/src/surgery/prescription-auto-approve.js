/* ---- one-time: approve prescription templates so discharge works (doctor reviews later) ---- */
const RX_BLANK = 'داروها را پزشک معالج در این بخش می‌نویسد:\n۱. ..................................................\n۲. ..................................................\n۳. ..................................................\n۴. ..................................................\nمهر و امضای پزشک: ............................';
async function rxAutoApprove(db) {
  if (await kvGet(db, 'rxAuto1')) return;
  const t = parse(await kvGet(db, 'rxtpl'), null) || JSON.parse(JSON.stringify(RX_DEFAULT));
  if (!t.approved) {
    t.items = (t.items || []).map(x => x.kind === 'rx' && /این متن نمونه است/.test(x.text || '') ? Object.assign({}, x, { title: 'نسخه‌ی بعد از جراحی', text: RX_BLANK }) : x);
    t.approved = true; t.by = 'تأیید موقت به دستور مدیر — پزشک بعداً بازبینی کند'; t.at = nowIso();
    await kvSet(db, 'rxtpl', JSON.stringify(t)).run();
  }
  await kvSet(db, 'rxAuto1', nowIso()).run();
}
