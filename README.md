# impyar-backend — سرور IMPYar (محصول تجاری؛ دمو فعلاً dev.impyar.ir)

این مخزن فقط مال IMPYar (دمو روی **dev.impyar.ir**؛ برنامه: demo.impyar.ir؛ test.impyar.ir از 2026-12-04 بازنشسته) است. هیچ سایت دیگری (یزد، روشن‌طلب، باصری، sayer، hani) از آن ساخته یا منتشر نمی‌شود.

## سه مخزن (کنار هم در `Desktop\IMPYar\repos\`)
| مخزن | چیست |
|---|---|
| **impyar-backend** (این) | کد سرور، ساخت bundle، تست‌ها، golden، نسخه‌ها، انتشار، مستندات |
| **impyar-frontend** | صفحه، استایل، اسکریپت، فایل‌های ثابت. build آن (`node tools/build.mjs`) پوشه‌ی `dist/` می‌سازد؛ build این مخزن فقط `dist/site-assets.json` را می‌خواند |
| **impyar-tablet** | اپ اندروید (پوسته‌ی WebView) برای تبلت و گوشی کلینیک |

ساخت، خروجی ساخت فرانت را می‌خواند: `node tools/build.mjs --site ../impyar-frontend/dist` (یا `IMPYAR_SITE`؛ بدون آن، ساخت فرانت را در `../impyar-frontend` اجرا می‌کند). شاخه‌ها در هر سه: `main`، `dev`، `staging`، `demo`، `production`.

## ساختار
| پوشه | چیست |
|---|---|
| `backend/src/<feature>/` | کد سرور، هر بخش یک فایل؛ ترتیب اجرا = `backend/parts.json` (جزئیات: `docs/STRUCTURE.md`) |
| `impyar-frontend/src/index.html` | (مخزن فرانت) قالب صفحه؛ هر `@@INCLUDE …@@` یک فایل از `css/` یا `js/` است |
| `impyar-frontend/src/css/`, `impyar-frontend/src/js/<feature>/` | (مخزن فرانت) استایل و اسکریپت‌های صفحه |
| `impyar-frontend/public/` | (مخزن فرانت) فایل‌های ثابت: آیکن‌ها، فونت، PDFخوان، مانیفست، sw.js |
| `tests/` | همه‌ی تست‌ها (مالی، سناریوی بیمار، صفحه‌ها) |
| `tools/` | ساخت، تست، ثبت نسخه |
| `releases/` | هر نسخه: شماره، md5، تاریخ، یادداشت |
| `dist/` | خروجی ساخت (منبع نیست؛ هر بار از نو ساخته می‌شود) |

سرور همچنان یک فایل `worker.js` اجرا می‌کند؛ `build` بک‌اند و فرانت‌اند را در همان یک فایل می‌گذارد. پس زیرساخت سرور که با سایت‌های دیگر مشترک است دست نمی‌خورد.

## روال هر تغییر
1. روی یک شاخه، تغییر در `backend/src/<feature>` یا `impyar-frontend/src` (نه پچ روی فایل ساخته‌شده) + تست.
2. `node tools/build.mjs` → `dist/worker.js`
3. `node tools/test-all.mjs` → باید «EVERY SUITE ALL OK» بدهد. تغییر مالی بدون تست مالی سبز جلو نمی‌رود. `npm run leak-check` → OK.
4. `VERSION` را بالا ببرید، یک بند در `CHANGELOG.md` بنویسید، `node tools/release.mjs "شرح"`.
5. انتشار روی **staging**؛ مالک نگاه می‌کند.
6. بعد از تأیید مالک، **همان فایل** (همان md5) روی سایت اصلی می‌رود. قبلش بکاپ دیتابیس و worker قبلی روی سرور، بعدش مقایسه‌ی مبالغ (MONEY SAME).
7. بکاپ کد + دیتابیس دمو روی دسکتاپ.

برگشت: فایل `worker.before-<نسخه>.js` در `backups/` سرور → `app/worker.js` و restart `clinic@dev` (یا `clinic@staging`). با GitHub Actions: دکمه‌ی rollback-code (`docs/DEPLOY.md`).

## نیازها
Node 22 یا بالاتر، `npm install` (برای تست‌ها: playwright-core) و Chrome.

## staging و انتشار
- **staging:** `https://staging.impyar.ir` — نسخه‌ی جدا روی همان سرور (پوشه `/opt/clinics/staging`، سرویس `clinic@staging`، دیتابیس جدا، گواهی جدا). موتور جست‌وجو آن را نمایه نمی‌کند.
- `deploy\deploy.ps1 staging` → نسخه‌ی ثبت‌شده روی staging می‌رود.
- `deploy\deploy.ps1 production` → همان فایل روی demo.impyar.ir می‌رود. سرور قبول نمی‌کند مگر staging همین حالا همان md5 را اجرا کند.
- اگر سرویس بعد از انتشار بالا نیاید، اسکریپت خودش به worker قبلی برمی‌گردد.
- `deploy\backup-desktop.ps1` → یک پوشه‌ی تاریخ‌دار تازه در `Desktop\Impyar-Demo-Backup` با زیپ کل منبع، فایل نسخه و کپی دیتابیس دمو و staging. چیزی رونویسی یا پاک نمی‌شود.
- راه‌اندازی یک‌باره‌ی staging: `deploy/server/setup-staging.sh` و بعد از رکورد DNS، `deploy/server/cert-staging.sh`. هر دو فقط فایل تازه می‌سازند.
