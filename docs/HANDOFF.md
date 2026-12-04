# تحویل کار — IMPYar (impyar-backend) · به‌روز 2026-12-04

## وضعیت فعلی
- محصول تجاری مستقل (فروش به کلینیک‌ها)؛ هاست Azardata، دامنه impyar.ir. پروفایل hot co: `HOT-CO.md`.
- سایت دمو: **https://test.impyar.ir** — نسخه‌ی **1.0.1** (md5 `59daf295bbeac66aaf486d79c958bf49`، 2026-12-01 20:07). برگشت: `/opt/clinics/demo/backups/worker.before-1.0.1-20261201-200735.js` + `before-1.0.1-20261201-200735.db`.
  - سرور SERVER_IP (ssh پورت 2060، فقط کلید)، key=`demo`، پورت 8806، سرویس `clinic@demo`، nginx `clinic-test`.
- demo.impyar.ir: قرار است دمو برای کلینیک‌ها شود، ولی الان مال `implant-staging` (پورت 8788) است — **دست نزن** تا مالک بگوید.
- staging دمو: key=`demostg`، پورت 8807، سرویس **روشن** با 1.0.1، `staging.impyar.ir` — DNS بعداً (مالک). nginx با Host staging جواب 404 می‌دهد (بلوک فعال نیست یا نام نمی‌خورد؛ هنگام DNS درست شود).
- سایت‌های دیگر (روشنطلب 8801، باصری 8802، سایر 8805، رازان) و alavi: خارج از این پروژه — **دست نزن**.

## سورس: سه مخزن در `Desktop\IMPYar\repos\` (از 2026-12-04)
- impyar-backend (این)، impyar-frontend و impyar-tablet. جداشده از مخزن قدیمی `IMPYar main project` (شاخه‌ی `hotco/restructure`) با تاریخچه.
  bundle با `../impyar-frontend` دقیقاً همان md5 نسخه‌ی 1.0.1 است. هنوز روی GitHub نرفته (public/private: تصمیم مالک).
- شاخه‌ها: `main`، `dev`، `staging`، `demo`، `production`. محیط test.impyar.ir قرار است dev نام بگیرد (سرور و DNS: بعداً، با اجازه).
- ساختار feature: `backend/src/<feature>/`، `impyar-frontend/src/js/<feature>/` (`docs/STRUCTURE.md`، نقشه `docs/MODULES.md`).
- `npm test` = ۹ مجموعه (+ امنیت `tests/sec`)؛ آخرین اجرا EVERY SUITE ALL OK. `npm run leak-check` → OK.
- golden: `tests/golden/snap.mjs` و `cmp.mjs` (دو اجرای پشت‌سرهم یکسان).

## کارهای باز (به ترتیب پیشنهاد)
1. مشاهده (به من مربوط نیست، دست نزدم): worker سایت `sayer` ساعت 18:39 روز 2026-12-01 عوض شد؛ پورت 8788 (implant-staging) شنونده ندارد.
2. بقیه‌ی موارد `docs/SECURITY-REPORT.md` (۵ بالا، ۱۸ متوسط): بیشترشان مالی‌اند یا رفتار نقش‌ها را عوض می‌کنند → هر کدام با تأیید مالک + تست مالی.
   کلید بکاپ (C6) باید از سورس به env سرور برود (تغییر روی سرور). nginx production باید `CF-Connecting-IP` را خودش بگذارد (P2).
3. مرحله‌ی لایه (hot co §5.3): ادغام لایه‌های تکراری (wrapperهای پشت‌سرهم) و شکستن `js/core/001-perf1.js` با golden قبل/بعد و ۳ بازبین.
4. DNS `staging` در آروان → `deploy/server/setup-staging.sh` و `cert-staging.sh` (با اجازه). staging نباید رمزهای production را داشته باشد (C24).
5. GitHub خصوصی + CI (build --check، npm test، leak-check) + شاخه‌ی production محافظت‌شده (وقتی مالک مخزن بسازد).
6. تست کاربر روی test.impyar.ir؛ صفحه‌های راهنمای شروع (dm9) منتظر توضیح تغییر.

## تاریخچه
- 2026-11-28 · ابزار build/test روی ویندوز (fileURLToPath، مسیر Chrome). md5 بدون تغییر.
- 2026-11-30 · پروفایل HOT-CO.md · بررسی امنیتی کامل (۴۴ قطعی) → `docs/SECURITY-REPORT.md`.
- 2026-12-01 · انتشار 1.0.1: staging 12:32 و production 20:07، هر دو MONEY SAME، health ok، ۰ خطا در لاگ.
- 2026-12-01 · sec1: حذف فیلدهای `_` مرورگر در ورودی (C1/C4/C20/_auto) + تست · deploy امن‌تر (پوشه‌ی خصوصی، BLOCK با برگشت کد+دیتابیس) ·
  leak-check · build `--check` · جابه‌جایی ۲۷۲ فایل به پوشه‌های feature (خروجی بایت‌به‌بایت یکسان) · golden · مستندات.
