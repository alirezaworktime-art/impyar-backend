/* -- post-op instructions and prescription templates -- */
const RX_DEFAULT = { approved: false, items: [
  { id: 'post', kind: 'post', title: 'دستورات بعد از جراحی ایمپلنت', text: 'تا یک ساعت گاز استریل را محکم روی محل جراحی گاز بگیرید.\nتا ۲۴ ساعت دهان را نشویید، تف نکنید و با نی چیزی ننوشید.\nدر ۲۴ ساعت اول، روی صورت در ناحیه‌ی جراحی کمپرس سرد (۲۰ دقیقه گذاشتن، ۲۰ دقیقه برداشتن) بگذارید.\nتا ۳ روز غذای نرم و ولرم بخورید و با سمت جراحی‌شده نجوید.\nتا یک هفته سیگار و قلیان نکشید.\nداروها را دقیقاً طبق نسخه مصرف کنید.\nاز روز دوم، بعد از غذا با دهان‌شویه‌ی تجویزشده به‌آرامی شستشو دهید.\nاگر خونریزی شدید، تب یا تورم رو به افزایش بعد از روز سوم داشتید، با کلینیک تماس بگیرید.' },
  { id: 'sinus', kind: 'post', title: 'دستورات تکمیلی بعد از سینوس‌لیفت', text: 'تا دو هفته فین نکنید و با دهان باز عطسه کنید.\nاز پرواز، غواصی و فعالیت سنگین تا دو هفته خودداری کنید.\nاگر از بینی خونریزی یا ترشح زیاد داشتید با کلینیک تماس بگیرید.' },
  { id: 'rx', kind: 'rx', title: 'نسخه‌ی بعد از جراحی (نمونه — پزشک تکمیل کند)', text: 'نام دارو — دوز — دفعات — مدت\n(این متن نمونه است و تا پزشک آن را تکمیل و ذخیره نکند چاپ نمی‌شود.)' }] };
async function getRxTemplates(db) { const t = parse(await kvGet(db, 'rxtpl'), null) || RX_DEFAULT; return { ok: true, tpl: t }; }
async function saveRxTemplates(db, req, role) {
  const items = (Array.isArray(req.items) ? req.items : []).slice(0, 30).map((x, i) => ({ id: tcut(x && x.id, 30) || ('t' + i + hex(3)), kind: x && x.kind === 'rx' ? 'rx' : 'post', title: tcut(x && x.title, 120), text: tcut(x && x.text, 4000) })).filter(x => x.title && x.text);
  if (!items.length) return { ok: false, error: 'دست‌کم یک قالب لازم است.' };
  const t = { items, approved: role === 'doctor', by: tcut(req.by, 60), at: nowIso() };
  await kvSet(db, 'rxtpl', JSON.stringify(t)).run(); return { ok: true, tpl: t };
}
async function giveRxToPatient(db, req) {
  const o = await getRow(db, req.id); if (!o) return { ok: false, error: 'این بیمار پیدا نشد.' };
  const t = parse(await kvGet(db, 'rxtpl'), null) || RX_DEFAULT; if (!t.approved) return { ok: false, error: 'پزشک باید یک بار قالب‌های نسخه و دستور را بازبینی و ذخیره کند.' };
  const ids = Array.isArray(req.ids) ? req.ids.map(String) : [], items = t.items.filter(x => ids.includes(x.id));
  if (!items.length) return { ok: false, error: 'دست‌کم یک مورد را انتخاب کنید.' };
  const id = uuid(), now = nowIso();
  await db.batch([db.prepare('INSERT INTO rxlog (id,plan,at,by,items) VALUES (?,?,?,?,?)').bind(id, o.id, now, tcut(req.by, 60), JSON.stringify(items.map(x => ({ title: x.title, kind: x.kind, text: x.text })))), bump(db)]);
  return { ok: true, id, at: now, items };
}