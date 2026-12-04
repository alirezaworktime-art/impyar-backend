# معماری
- هر سایت = یک فایل bundle (`worker-demo-<ver>.mjs`) که توسط `server.mjs` (Node + node:sqlite) روی سرور اجرا می‌شود.
- bundle = کد سرور (از `backend/src` به ترتیب) + `const ASSETS={...}` شامل صفحه‌ی HTML و فایل‌های ثابت (از مخزن `impyar-frontend` کنار این مخزن، با `tools/assets.mjs` آن).
- `tools/build.mjs` این دو را ادغام می‌کند؛ خروجی با نسخه‌ی زنده بایت‌به‌بایت برابر بررسی شده است.
- سرور: `/opt/clinics/<key>/{app,data,backups}`، سرویس `clinic@<key>`، nginx `clinic-<key>`.
- دمو: key=`demo`، پورت 8806، آدرس test.impyar.ir. استیجینگ: key=`demostg` (staging.impyar.ir، DNS هنوز ساخته نشده).
- امنیت و نقاط پیشنهادی: `SECURITY-REPORT.md`.
