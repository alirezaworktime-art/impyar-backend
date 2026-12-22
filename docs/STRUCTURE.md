# ساختار کد (hot co §4–§5)

## پوشه‌ها
| مسیر | چیست |
|---|---|
| `backend/src/<section>/<what-it-does>.js` | بخش‌های سرور. ترتیب ادغام و اجرا = `backend/parts.json` (نه نام پوشه). `@ASSETS` جای فایل‌های صفحه در بسته است. |
| `impyar-frontend/src/index.html` | قالب صفحه و تنها فهرست ترتیب: `@@INCLUDE html/…@@`، `css/…` و `js/…`. چند `@@INCLUDE` داخل یک `<script>` یک اسکریپت می‌شوند (یک فضای سراسری). |
| `impyar-frontend/src/{js,css,html}/<section>/` | اسکریپت، استایل و نشانه‌گذاری صفحه، هر فایل یک موضوع. |
| `impyar-frontend/public/`, `impyar-frontend/assets.json` | فایل‌های ثابت (p.html و f.html = صفحه‌های بیمار، pdf، فونت، sw). |
| `tools/` | `build.mjs` (+`--check`)، `test-all.mjs`، `structure-check.mjs` (هر تابع یک بار؛ نام فایل‌ها خوانا)، `contract-gen.mjs` (قرارداد API)، `release.mjs`، `leak-check.mjs`، `modules.mjs`، `redef.mjs`، `separated-check.mjs`. |
| `tests/` | مجموعه‌تست‌ها (`npm test`)، `tests/sec` امنیت، `tests/perm` دسترسی نقش‌ها، `tests/replay` بازپخش درخواست‌ها، `tests/golden` تور ایمنی. |

## بخش‌ها (sectionها)
- هر دو مخزن: core · security · reception · plan · consultant · surgery · prosthesis · lab · appointments · finance · inventory ·
  manager · archive · other-clinics · tasks · ui.
- فقط بک‌اند: excel · portal. فقط فرانت: auth (ورود) · pdf · start-guide.

نقشه: `docs/MODULES.md`. هر تابع یک بار و در فایل موضوع خودش نوشته می‌شود؛ نام‌های قدیم (مثل m22 یا fix7b) ← جدید: `docs/RENAMES.md`.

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
