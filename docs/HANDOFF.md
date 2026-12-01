# تحویل کار — IMPYar · به‌روز 2026-12-01

## وضعیت فعلی
- محصول تجاری مستقل (فروش به کلینیک‌ها)؛ هاست Azardata، دامنه impyar.ir. پروفایل hot co: `HOT-CO.md`.
- سایت دمو: **https://test.impyar.ir** — هنوز نسخه‌ی 1.0.0 (md5 `9f890fc78598e1f45da47f5888a16904`)؛ **رفع امنیتی هنوز منتشر نشده**.
  - سرور SERVER_IP (ssh پورت 2060، فقط کلید)، key=`demo`، پورت 8806، سرویس `clinic@demo`، nginx `clinic-test`.
- demo.impyar.ir: قرار است دمو برای کلینیک‌ها شود، ولی الان مال `implant-staging` (پورت 8788) است — **دست نزن** تا مالک بگوید.
- staging دمو: key=`demostg`، پورت 8807، سرویس خاموش، `staging.impyar.ir` — DNS بعداً (مالک).
- سایت‌های دیگر (روشنطلب 8801، باصری 8802، سایر 8805، رازان) و alavi: خارج از این پروژه — **دست نزن**.

## سورس (شاخه‌ی `hotco/restructure`، فقط git محلی؛ master دست نخورده)
- ساختار feature: `backend/src/<feature>/`، `frontend/src/js/<feature>/` (`docs/STRUCTURE.md`، نقشه `docs/MODULES.md`).
- `npm test` = ۹ مجموعه (+ امنیت `tests/sec`)؛ آخرین اجرا EVERY SUITE ALL OK. `npm run leak-check` → OK.
- golden: `tests/golden/snap.mjs` و `cmp.mjs` (دو اجرای پشت‌سرهم یکسان).

## کارهای باز (به ترتیب پیشنهاد)
1. **انتشار رفع امنیتی بحرانی** (C1: هر کاربر واردشده می‌تواند رمز نقش‌ها و قفل روزهای مالی را پاک کند) — نیاز به VERSION 1.0.1،
   release، staging (که DNS ندارد) یا تصمیم مالک برای مسیر دیگر.
2. بقیه‌ی موارد `docs/SECURITY-REPORT.md` (۵ بالا، ۱۸ متوسط): بیشترشان مالی‌اند یا رفتار نقش‌ها را عوض می‌کنند → هر کدام با تأیید مالک + تست مالی.
   کلید بکاپ (C6) باید از سورس به env سرور برود (تغییر روی سرور). nginx production باید `CF-Connecting-IP` را خودش بگذارد (P2).
3. مرحله‌ی لایه (hot co §5.3): ادغام لایه‌های تکراری (wrapperهای پشت‌سرهم) و شکستن `js/core/001-perf1.js` با golden قبل/بعد و ۳ بازبین.
4. DNS `staging` در آروان → `deploy/server/setup-staging.sh` و `cert-staging.sh` (با اجازه). staging نباید رمزهای production را داشته باشد (C24).
5. GitHub خصوصی + CI (build --check، npm test، leak-check) + شاخه‌ی production محافظت‌شده (وقتی مالک مخزن بسازد).
6. تست کاربر روی test.impyar.ir؛ صفحه‌های راهنمای شروع (dm9) منتظر توضیح تغییر.

## تاریخچه
- 2026-11-28 · ابزار build/test روی ویندوز (fileURLToPath، مسیر Chrome). md5 بدون تغییر.
- 2026-11-30 · پروفایل HOT-CO.md · بررسی امنیتی کامل (۴۴ قطعی) → `docs/SECURITY-REPORT.md`.
- 2026-12-01 · sec1: حذف فیلدهای `_` مرورگر در ورودی (C1/C4/C20/_auto) + تست · deploy امن‌تر (پوشه‌ی خصوصی، BLOCK با برگشت کد+دیتابیس) ·
  leak-check · build `--check` · جابه‌جایی ۲۷۲ فایل به پوشه‌های feature (خروجی بایت‌به‌بایت یکسان) · golden · مستندات.
