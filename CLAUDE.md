# impyar-backend — سرور IMPYar، سایت طرح درمان کلینیک (محصول تجاری؛ دمو: dev.impyar.ir)

## قوانین (همیشه)
- اول `HOT-CO.md` (پروفایل hot co این پروژه) و اسکیل hot co را رعایت کن.
- فارسی و کوتاه جواب بده. قبل از هر تغییر/انتشار سؤال چندگزینه‌ای همراه با پیشنهاد بپرس.
- هیچ رمز/کلید/داده‌ی بیمار را تایپ، چاپ یا کپی نکن. بدون اجازه فایلی را پاک/جابه‌جا/overwrite نکن.
- مبالغ نباید گم شوند: هر تغییر مالی با تست مالی چک شود و قبل از انتشار `npm test` باید EVERY SUITE ALL OK بدهد.
- فقط این پروژه. به روشنطلب، باصری، سایر، implant-staging، alavi و سرور زنده دست نزن مگر با اجازه‌ی صریح.

## روش کار (بدون پچ، روی شاخه)
کد را **مستقیم** در `backend/src/<section>/` یا `impyar-frontend/src/` ویرایش کن؛ فایل patch ساخته نمی‌شود (پچ‌های قدیمی فقط در آرشیو دسکتاپ: `Desktop/IMPYar/archive`).
1. شاخه → ویرایش سورس (+ تست) → 2. `npm run build` → 3. `npm test` (EVERY SUITE ALL OK) → 4. برای تغییرهای بزرگ:
   golden قبل/بعد (`tests/golden`) → 5. `npm run leak-check` → 6. VERSION و CHANGELOG → 7. `npm run release` (md5) →
8. انتشار: `docs/DEPLOY.md` (GitHub Actions؛ پشتیبان: `deploy\deploy.ps1 dev|staging|demo`). demo/production فقط همان md5 که روی staging است.
   هر تغییر در `deploy/server/` → `bash tests/deploy/run.sh` = DEPLOY TESTS ALL OK.
تغییر ساختاری (جابه‌جایی فایل) باید `node tools/build.mjs --check <مرجع>` = `same` بدهد.

## ساختار
- `backend/src/<section>/<کار-فایل>.js`: بخش‌های سرور؛ ترتیب فقط در `backend/parts.json`. نام‌های قدیم ← جدید: `docs/RENAMES.md`.
- **استاندارد نام (اجباری؛ `npm test` بررسی می‌کند):** پوشه = بخش؛ فایل = ۲ تا ۵ کلمه‌ی انگلیسی kebab-case، بدون شماره و کد تیکت؛ تابع = انگلیسی camelCase با فعل در اول.
  هر تابع یک بار و در فایل موضوع خودش؛ برای تغییر، همان تابع ویرایش می‌شود (نه پوشش، نه تعریف دوم، نه `name__1`). جدول داده هم همان‌جا که تعریف شده کامل است.
  نام جدول‌های دیتابیس و نام درخواست‌های سرور (`action`) عوض نمی‌شود.
- (مخزن impyar-frontend کنار این مخزن) `impyar-frontend/src/index.html` + `impyar-frontend/src/{css,js/<feature>}` و `impyar-frontend/public`: صفحه و فایل‌های ثابت.
- `tools/`: build (`--check`) / test-all / release / leak-check / modules. `tests/`: تست‌ها؛ `tests/golden`: تور ایمنی.
- `deploy/`: انتشار و بکاپ. `docs/`: STRUCTURE، MODULES (ساخته‌ی ابزار)، گزارش امنیتی، HANDOFF. `releases/`: رکورد هر نسخه.

## پیش‌نیاز
Node 22+ (روی این ویندوز 26)، `npm install` (فقط playwright-core)، Chrome برای تست‌ها (مسیر در tests/ex.mjs).
دیتابیس‌ها و کلیدها در این مخزن نیستند.

## شروع کار
اول `docs/HANDOFF.md` و `docs/SECURITY-REPORT.md` را بخوان.
