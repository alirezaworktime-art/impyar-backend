# IMPYar — منبع یکپارچه (محصول تجاری؛ دمو فعلاً test.impyar.ir)

این پوشه فقط مال IMPYar (دمو روی **test.impyar.ir**؛ برنامه: demo.impyar.ir) است. هیچ سایت دیگری (یزد، روشن‌طلب، باصری، sayer، hani) از این پوشه ساخته یا منتشر نمی‌شود.

## ساختار
| پوشه | چیست |
|---|---|
| `backend/src/<feature>/` | کد سرور، هر بخش یک فایل؛ ترتیب اجرا = `backend/parts.json` (جزئیات: `docs/STRUCTURE.md`) |
| `frontend/src/index.html` | قالب صفحه؛ هر `@@INCLUDE …@@` یک فایل از `css/` یا `js/` است |
| `frontend/src/css/`, `frontend/src/js/<feature>/` | استایل و اسکریپت‌های صفحه، هر بخش یک فایل |
| `frontend/public/` | فایل‌های ثابت: آیکن‌ها، فونت، PDFخوان، مانیفست، sw.js |
| `tests/` | همه‌ی تست‌ها (مالی، سناریوی بیمار، صفحه‌ها) |
| `tools/` | ساخت، تست، ثبت نسخه |
| `releases/` | هر نسخه: شماره، md5، تاریخ، یادداشت |
| `history/patches/` | اسکریپت پچ‌های قدیمی (فقط سابقه) |
| `dist/` | خروجی ساخت (منبع نیست؛ هر بار از نو ساخته می‌شود) |

سرور همچنان یک فایل `worker.js` اجرا می‌کند؛ `build` بک‌اند و فرانت‌اند را در همان یک فایل می‌گذارد. پس زیرساخت سرور که با سایت‌های دیگر مشترک است دست نمی‌خورد.

## روال هر تغییر
1. روی یک شاخه، تغییر در `backend/src/<feature>` یا `frontend/src` (نه پچ روی فایل ساخته‌شده) + تست.
2. `node tools/build.mjs` → `dist/worker.js`
3. `node tools/test-all.mjs` → باید «EVERY SUITE ALL OK» بدهد. تغییر مالی بدون تست مالی سبز جلو نمی‌رود. `npm run leak-check` → OK.
4. `VERSION` را بالا ببرید، یک بند در `CHANGELOG.md` بنویسید، `node tools/release.mjs "شرح"`.
5. انتشار روی **staging**؛ مالک نگاه می‌کند.
6. بعد از تأیید مالک، **همان فایل** (همان md5) روی سایت اصلی می‌رود. قبلش بکاپ دیتابیس و worker قبلی روی سرور، بعدش مقایسه‌ی مبالغ (MONEY SAME).
7. بکاپ کد + دیتابیس دمو روی دسکتاپ.

برگشت: فایل `worker.before-<نسخه>.js` در `backups/` سرور → `app/worker.js` و restart `clinic@demo`.

## نیازها
Node 22 یا بالاتر، `npm install` (برای تست‌ها: playwright-core) و Chrome.

## staging و انتشار
- **staging:** `https://staging.impyar.ir` — نسخه‌ی جدا روی همان سرور (پوشه `/opt/clinics/demostg`، سرویس `clinic@demostg`، دیتابیس جدا، گواهی جدا). موتور جست‌وجو آن را نمایه نمی‌کند.
- `deploy\deploy.ps1 staging` → نسخه‌ی ثبت‌شده روی staging می‌رود.
- `deploy\deploy.ps1 production` → همان فایل روی demo.impyar.ir می‌رود. سرور قبول نمی‌کند مگر staging همین حالا همان md5 را اجرا کند.
- اگر سرویس بعد از انتشار بالا نیاید، اسکریپت خودش به worker قبلی برمی‌گردد.
- `deploy\backup-desktop.ps1` → یک پوشه‌ی تاریخ‌دار تازه در `Desktop\Impyar-Demo-Backup` با زیپ کل منبع، فایل نسخه و کپی دیتابیس دمو و staging. چیزی رونویسی یا پاک نمی‌شود.
- راه‌اندازی یک‌باره‌ی staging: `deploy/server/setup-staging.sh` و بعد از رکورد DNS، `deploy/server/cert-staging.sh`. هر دو فقط فایل تازه می‌سازند.
