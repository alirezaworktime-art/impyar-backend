# ساختار کد (hot co §4–§5)

## پوشه‌ها
| مسیر | چیست |
|---|---|
| `backend/src/<feature>/NNN-name.js` | بخش‌های سرور. ترتیب ادغام و اجرا = `backend/parts.json` (نه نام پوشه). `@ASSETS` جای فایل‌های صفحه در بسته است. |
| `impyar-frontend/src/index.html` | قالب صفحه؛ هر `@@INCLUDE js/<feature>/NNN.js@@` یک `<script>` جدا (یک فضای سراسری). |
| `impyar-frontend/src/js/<feature>/`, `impyar-frontend/src/css/` | اسکریپت‌ها و استایل صفحه. `js/core/001-perf1.js` (۱.۴ مگ) هنوز یکپارچه است. |
| `impyar-frontend/public/`, `impyar-frontend/assets.json` | فایل‌های ثابت (p.html و f.html = صفحه‌های بیمار، pdf، فونت، sw). |
| `tools/` | `build.mjs` (+`--check`)، `test-all.mjs`، `release.mjs`، `leak-check.mjs`، `modules.mjs`. |
| `tests/` | مجموعه‌تست‌ها (`npm test`)، `tests/sec` امنیت، `tests/golden` تور ایمنی. |

## featureها
core · security · reception · plan · consultant · surgery · prosthesis · lab · appointments · finance · inventory ·
manager · archive · excel · other-clinics · portal · pdf · ui · start-guide · tasks.
دسته‌بندی ۲۷۲ فایل از روی خود کد انجام شد (نام‌هایی مثل m22 یا fix7b برچسب نسخه‌اند، نه feature). نقشه: `docs/MODULES.md`.

## قانون‌ها
- جابه‌جایی فایل (مرحله‌ی ساختار) باید خروجی بایت‌به‌بایت یکسان بدهد: `node tools/build.mjs --check <bundle مرجع>` → `same`.
- افزودن/حذف/جابه‌جایی بخش: `backend/parts.json` یا `index.html` را عوض کن، بعد `node tools/modules.mjs`.
- build هر فایل اضافه یا جاافتاده را خطا می‌دهد (فایل در پوشه ولی نه در فهرست، یا برعکس، یا دوبار).
- `.gitattributes` همه را LF نگه می‌دارد تا کلون تازه همان md5 را بسازد.

## تور ایمنی (golden)
`WORKER=<bundle> node tests/golden/snap.mjs <label> [roles]` روی داده‌ی ساختگی با ساعت ثابت (۲۰۲۶-۱۱-۱۵) و ترتیب تصادفی ثابت:
هر نقش × دسکتاپ/موبایل × هر کاشی (+ ۴ ردیف اول): عکس، درخواست‌ها، خطاها و exceptionهای گرفته‌شده (CDP)، و در پایان کل دیتابیس.
`node tests/golden/cmp.mjs <A> <B>`: مقایسه + گزارش کنار‌به‌کنار HTML. فقط id/زمان/توکن/هش نرمال می‌شود، **مبلغ هرگز**.
پیش از هر تغییر رفتاری بزرگ: golden قبل و بعد، همان روز.
