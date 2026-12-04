# معماری
- هر سایت = یک فایل bundle (`worker-demo-<ver>.mjs`) که توسط `server.mjs` (Node + node:sqlite) روی سرور اجرا می‌شود.
- bundle = کد سرور (از `backend/src` به ترتیب) + `const ASSETS={...}` شامل صفحه‌ی HTML و فایل‌های ثابت (از مخزن `impyar-frontend` کنار این مخزن، با `tools/assets.mjs` آن).
- `tools/build.mjs` این دو را ادغام می‌کند؛ خروجی با نسخه‌ی زنده بایت‌به‌بایت برابر بررسی شده است.
- سرور: `/opt/clinics/<key>/{app,data,backups}`، سرویس `clinic@<key>`، nginx `clinic-<key>`.
- dev: key=`dev`، پورت 8806، dev.impyar.ir (تا 2026-12-04 `demo` / test.impyar.ir). staging: key=`staging`، پورت 8807، staging.impyar.ir (تا 2026-12-04 `demostg`).
- امنیت و نقاط پیشنهادی: `SECURITY-REPORT.md`.
