# IMPYar — سایت طرح درمان کلینیک (دمو: test.impyar.ir)

## قوانین (همیشه)
- فارسی و کوتاه جواب بده. قبل از هر تغییر/انتشار سؤال چندگزینه‌ای فارسی همراه با پیشنهاد بپرس.
- هیچ رمز/کلید/داده‌ی بیمار را تایپ، چاپ یا کپی نکن. بدون اجازه فایلی را پاک/جابه‌جا/overwrite نکن.
- مبالغ نباید گم شوند: هر تغییر مالی با تست مالی چک شود و قبل از انتشار `npm test` باید EVERY SUITE ALL OK بدهد.
- فقط این پروژه (دمو). به روشنطلب، باصری، سایر، implant-staging و سرور زنده دست نزن مگر با اجازه‌ی صریح.

## روش کار (بدون پچ)
کد را **مستقیم** در `backend/src` یا `frontend/src` ویرایش کن؛ دیگر فایل patch ساخته نمی‌شود.
پچ‌های قدیمی فقط آرشیو تاریخی‌اند (`history/patches`).
1. ویرایش سورس → 2. `npm run build` → 3. `npm test` → 4. به‌روزکردن VERSION و CHANGELOG →
5. `npm run release` (ساخت بازتولیدپذیر + md5) → 6. `deploy\deploy.ps1 staging` → تست → `deploy\deploy.ps1 production`.
سرور فقط فایلی را به production می‌پذیرد که همان md5 روی staging باشد.

## ساختار
- `backend/src/NNN-*.js`: بخش‌های سرور به ترتیب ادغام (ترتیب نام فایل = ترتیب اجرا؛ نام را تغییر نده).
- `frontend/src/{css,js,index.html}` و `frontend/public`: صفحه و فایل‌های ثابت.
- `tools/`: build / test-all / release / import-bundle. `tests/`: مجموعه‌تست‌ها (Playwright).
- `deploy/`: اسکریپت‌های انتشار و بکاپ. `docs/`: معماری، گزارش امنیتی. `releases/`: رکورد هر نسخه.
- نقشه‌ی بخش‌ها: `docs/MODULES.md`.

## پیش‌نیاز
Node 22، `npm install` (فقط playwright-core)، Chrome برای تست‌ها (مسیر در tests/ex.mjs).
دیتابیس‌ها و کلیدها در این مخزن نیستند.

## ???? ?? ????
??? docs/HANDOFF.md ? docs/SECURITY-REPORT.md ?? ?????.
