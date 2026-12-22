# تحویل کار — IMPYar (impyar-backend) · به‌روز 2026-12-04

## وضعیت فعلی
- محصول تجاری مستقل (فروش به کلینیک‌ها)؛ هاست Azardata، دامنه impyar.ir. پروفایل hot co: `HOT-CO.md`.
- نمونه‌ها از 2026-12-04 به نام **dev** (dev.impyar.ir، تا قبل `demo`) و **staging** (staging.impyar.ir، تا قبل `demostg`) هستند؛ test.impyar.ir از 2026-12-04 بازنشسته است (DNS و nginx حذف شد).
- سایت dev: **https://dev.impyar.ir** — نسخه‌ی **1.0.1** (md5 `59daf295bbeac66aaf486d79c958bf49`، 2026-12-01 20:07). برگشت: `/opt/clinics/dev/backups/worker.before-1.0.1-20261201-200735.js` + `before-1.0.1-20261201-200735.db`.
  - سرور: آدرس و پورت ssh در `deploy/server.local.json` (git-ignored؛ نمونه: `deploy/server.local.json.example`)، فقط کلید، key=`dev`، پورت 8806، سرویس `clinic@dev`، nginx `clinic-dev`.
- demo.impyar.ir: قرار است دمو برای کلینیک‌ها شود، ولی الان مال `implant-staging` (پورت 8788) است — **دست نزن** تا مالک بگوید.
- staging: key=`staging`، پورت 8807، سرویس روشن با 1.0.1، https://staging.impyar.ir (DNS و گواهی خودش، nginx `clinic-staging`).
- **کلینیک‌های IMPYar (تصمیم مالک 2026-12-12)**: هر کلینیک یک نمونه‌ی جدا با ساب‌دامنه‌ی خودش، دیتابیس خالی، رمزهای جدا (`deploy/server/setup-clinic.sh`،
  Run workflow `setup-clinic-check/run` روی شاخه‌ی production؛ docs/DEPLOY.md). **taj.impyar.ir** → `imp-taj` پورت 8811؛ **roshantalab.impyar.ir** →
  `imp-roshantalab` پورت 8812 (نمونه‌ی **جدید**؛ داده و بکاپ و پوشه‌ی روشن‌طلب قدیمی دست نمی‌خورند). رکوردهای A در آروان مثل impyar.ir (ابری خاموش)،
  2026-12-12. رمزها فقط با `Desktop\Clinics\_tools\رمز-تاج.bat` و `رمز-روشن‌طلب-impyar.bat` (→ `/opt/clinics/tools/impyar-setpw.sh`).
  **زنده از 2026-12-12 ساعت 12:00** (Actions run 48952420486 و 48952445099): هر دو 1.0.1 md5 `59daf295`، دیتابیس خالی، https 200 و /health ok؛
  گواهی taj تازه، گواهی roshantalab قبلی (معتبر) دوباره استفاده شد؛ سایت‌های دیگر قبل و بعد یکسان. بکاپ: `/root/impyar-setup-imp-<اسم>-20261212-*`.
  کار مالک: اجرای دو .bat برای رمزها (تا آن موقع کسی نمی‌تواند وارد شود). رمز هر نقش جدا (ورود از روی رمز نقش را پیدا می‌کند؛ تصمیم مالک).
  هر deploy به production همان build را به همه‌ی `imp-*` هم می‌دهد (`deploy-production.sh`، بکاپ و چک داده‌ی هر کدام جدا).
  کلید بکاپ (C6) هنوز در کد است، پس دانلود بکاپ این کلینیک‌ها هم با همان کلید مشترک باز است تا C6 عوض شود.
- سایت‌های دیگر (روشنطلب 8801، باصری 8802، سایر 8805، رازان) و alavi: خارج از این پروژه — **دست نزن**.

## سورس: سه مخزن در `Desktop\IMPYar\repos\` (از 2026-12-04)
- impyar-backend (این)، impyar-frontend و impyar-tablet. جداشده از مخزن قدیمی `IMPYar main project` (شاخه‌ی `hotco/restructure`) با تاریخچه.
  bundle با `../impyar-frontend` دقیقاً همان md5 نسخه‌ی 1.0.1 است. هنوز روی GitHub نرفته (public/private: تصمیم مالک).
- شاخه‌ها: `main`، `dev`، `staging`، `demo`، `production`. محیط dev = dev.impyar.ir (test.impyar.ir بازنشسته، 2026-12-04).
- ساختار feature: `backend/src/<feature>/`، `impyar-frontend/src/js/<feature>/` (`docs/STRUCTURE.md`، نقشه `docs/MODULES.md`).
- `npm test` = ۱۰ مجموعه با `tests/sec` (موازی، حدود ۴ دقیقه)؛ آخرین اجرا EVERY SUITE ALL OK. `npm run leak-check` → OK.
- golden: `tests/golden/snap.mjs` و `cmp.mjs` (دو اجرای پشت‌سرهم یکسان).

## کارهای باز (به ترتیب پیشنهاد)
0. **مخزن‌ها public هستند (تصمیم مالک، 2026-12-04، «مثل yazd»)** → اصلاحات لازم، به ترتیب:
   - کلید بکاپ (C6): هش در سورس و در تاریخچه (`backend/src/core/role-permissions.js`، `dist/`) public است → کلید روی سرور **عوض** شود،
     مقدار به env سرور برود و از سورس حذف شود (با اجازه‌ی مالک؛ به سرور دست می‌زند).
   - IP و پورت SSH سرور در `HOT-CO.md`، `docs/HANDOFF.md`، `deploy/deploy.ps1`، `deploy/backup-desktop.ps1` (و تاریخچه) → در فایل‌ها با
     placeholder یا متغیر محیطی/GitHub secret عوض شود (مثل yazd)، و روی سرور: فقط کلید، fail2ban یا محدودیت IP برای SSH.
   - ایرادهای باز `docs/SECURITY-REPORT.md` (۵ بالا) حالا برای همه دیده می‌شوند → اول همین‌ها رفع شوند (با تست مالی).
   - `dist/worker-demo-*.mjs` در مخزن: نسخه‌های ساخته‌شده با همان هش C6 → بعد از تعویض کلید بی‌خطر است.
1. مشاهده (به من مربوط نیست، دست نزدم): worker سایت `sayer` ساعت 18:39 روز 2026-12-01 عوض شد؛ پورت 8788 (implant-staging) شنونده ندارد.
2. بقیه‌ی موارد `docs/SECURITY-REPORT.md` (۵ بالا، ۱۸ متوسط): بیشترشان مالی‌اند یا رفتار نقش‌ها را عوض می‌کنند → هر کدام با تأیید مالک + تست مالی.
   کلید بکاپ (C6) باید از سورس به env سرور برود (تغییر روی سرور). nginx production باید `CF-Connecting-IP` را خودش بگذارد (P2).
3. مرحله‌ی لایه و نام‌گذاری: انجام شد (3.0.0؛ `docs/STRUCTURE.md`، `docs/RENAMES.md`).
4. DNS `staging` در آروان → `deploy/server/setup-staging.sh` و `cert-staging.sh` (با اجازه). staging نباید رمزهای production را داشته باشد (C24).
5. GitHub خصوصی + CI (build --check، npm test، leak-check) + شاخه‌ی production محافظت‌شده (وقتی مالک مخزن بسازد).
6. تست کاربر روی dev.impyar.ir؛ صفحه‌های راهنمای شروع (dm9) منتظر توضیح تغییر.

## تاریخچه
- 2026-12-23 · **3.0.0 آماده روی شاخه‌ی `standard-structure` (هر دو مخزن)، منتشر و push نشده.** فایل‌ها و تابع‌ها نام استاندارد دارند، لایه‌ها و جفت‌های Core یکی شدند، جدول‌های داده در محل تعریف کامل‌اند.
  تست روی bundle `84c46e4d…`: npm test ۱۰/۱۰ · بازپخش و دسترسی‌ها بدون تفاوت · golden در برابر 2.0.0: متن، درخواست و دیتابیس یکسان · بازبینی مستقل ۰ ایراد باز.
  کارهای جدا (تصمیم مالک): `submitSessionWithLabOrder` در صفحه فراخواننده ندارد؛ نام جدول‌های داخلی صفحه (A6CAT، PR2، …) هنوز کوتاه است.
- 2026-11-28 · ابزار build/test روی ویندوز (fileURLToPath، مسیر Chrome). md5 بدون تغییر.
- 2026-11-30 · پروفایل HOT-CO.md · بررسی امنیتی کامل (۴۴ قطعی) → `docs/SECURITY-REPORT.md`.
- 2026-12-01 · انتشار 1.0.1: staging 12:32 و production 20:07، هر دو MONEY SAME، health ok، ۰ خطا در لاگ.
- 2026-12-01 · sec1: حذف فیلدهای `_` مرورگر در ورودی (C1/C4/C20/_auto) + تست · deploy امن‌تر (پوشه‌ی خصوصی، BLOCK با برگشت کد+دیتابیس) ·
  leak-check · build `--check` · جابه‌جایی ۲۷۲ فایل به پوشه‌های feature (خروجی بایت‌به‌بایت یکسان) · golden · مستندات.
