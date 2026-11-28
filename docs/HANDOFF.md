# تحویل کار — IMPYar (دمو) · 2026-11-28

## وضعیت فعلی (درست و زنده)
- سایت دمو: **https://test.impyar.ir** — نسخه‌ی 1.0.0، md5 `9f890fc78598e1f45da47f5888a16904`.
  - سرور SERVER_IP (ssh پورت 2060، فقط کلید)، key=`demo`، پورت 8806، سرویس `clinic@demo`.
  - nginx: `/etc/nginx/sites-available/clinic-test` (گواهی جداگانه‌ی certbot برای test.impyar.ir).
  - بکاپ دیتابیس قبل از راه‌اندازی: `/opt/clinics/demo/backups/before-roshan-*.db`.
- آدرس demo.impyar.ir الان مال پروژه‌ی دیگر (`implant-staging`، پورت 8788) است — **دست نزن**.
- staging دمو: key=`demostg`، پورت 8807، سرویس `clinic@demostg` (الان خاموش)، nginx `clinic-demostg` با server_name `staging.impyar.ir` — رکورد DNS آن هنوز ساخته نشده.
- سایت‌های دیگر (روشنطلب 8801، باصری 8802، سایر 8805، رازان): خارج از این پروژه — **دست نزن**.

## سورس
- همین پوشه یک مخزن git است. ساخت (`npm run build`) با فایل زنده بایت‌به‌بایت برابر است.
- `npm test` = ۸ مجموعه‌تست (مالی، بیمار، لابراتوار، …)؛ آخرین اجرا: EVERY SUITE ALL OK.
- پچ‌ها همه داخل کد هستند؛ از این به بعد فقط مستقیم سورس ویرایش شود (قانون در CLAUDE.md).

## کارهای باز (به ترتیب پیشنهاد)
1. تست کاربر روی test.impyar.ir و جمع‌کردن ایرادها.
2. تنظیم تست‌ها برای اجرا روی ویندوز (مسیر Chrome در `tests/ex.mjs` برای لینوکس نوشته شده) — اول `npm install` و یک بار `npm run build` و مقایسه‌ی md5 با بالا.
3. ساخت DNS `staging` → SERVER_IP در آروان (ابر خاموش)، سپس `deploy/server/cert-staging.sh` روی سرور، و به‌روزکردن آدرس‌ها در `deploy/` (production الان test.impyar.ir است، نه demo).
4. موارد امنیتی `docs/SECURITY-REPORT.md` — هر کدام فقط با تأیید کاربر و تست مالی.
5. (اختیاری) تغییر نام فایل‌های `backend/src` به نام ماژول‌های معنادار — بدون تغییر ترتیب و با چک md5 خروجی.
6. صفحه‌های راهنمای شروع (dm9): کاربر گفته بود «اول تغییر می‌خواهم» ولی تغییر را هنوز نگفته.
