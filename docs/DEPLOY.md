# انتشار IMPYar با GitHub Actions (پیش‌نویس · 2026-12-04)

## محیط‌ها
| شاخه | محیط | آدرس | نمونه روی سرور | پورت | می‌پذیرد از |
|---|---|---|---|---|---|
| `main` | — (فقط CI) | — | — | — | شاخه‌های کار |
| `dev` | dev | dev.impyar.ir (اسم تازه‌ی test.impyar.ir) | `dev` (الان `demo`) | 8806 | `main` |
| `staging` | staging | staging.impyar.ir | `staging` (الان `demostg`) | 8807 | `dev` |
| `demo` | demo | demo.impyar.ir (الان مال implant-staging؛ تا مالک نگوید ساخته نمی‌شود) | `demo` (تازه) | 8808 | `staging` |
| `production` | production | **impyar.ir** (دامنه‌ی اصلی؛ الان سایت لندینگ آنجاست → اول لندینگ به landing.impyar.ir می‌رود) | تعیین می‌شود | تعیین می‌شود | `staging` |

`main` هیچ ساب‌دامنه‌ای ندارد (فقط CI). `landing.impyar.ir` و `sayer.impyar.ir` مخزن و انتشار خودشان را دارند (اینجا نیستند).
سرور: Azardata (همان سرور فعلی). هر محیط پوشه، سرویس `clinic@<نمونه>`، پورت، دیتابیس و secret خودش را دارد و به هیچ نمونه‌ی دیگری دست نمی‌زند.

## چه چیزی کجا اجرا می‌شود
- **CI** (`ci.yml`، هر push و PR، در backend و frontend): ساخت با شاخه‌ی هم‌نام هر دو مخزن، همه‌ی مجموعه‌تست‌ها، leak-check. tablet فقط چک و leak-check.
- **Guard** (`guard.yml`): PR به dev فقط از main، به staging فقط از dev، به demo و production فقط از staging (همان مخزن).
- **Deploy** (`deploy.yml` در backend؛ frontend همان را صدا می‌زند): هر push به dev/staging/demo/production:
  1. ساخت از همان شاخه‌ی هر دو مخزن و md5. staging/demo/production فقط نسخه‌ی ثبت‌شده (`releases/<ver>.json` با همان md5).
  2. تست‌ها و leak-check باید سبز باشند.
  3. آپلود به پوشه‌ی خصوصی `/root/impyar-up/<run>` (700، نه /tmp).
  4. `deploy/server/deploy.sh`، جدا از اتصال اجرا می‌شود تا قطع شدن ssh کار نیمه‌کاره نگذارد:
     - demo و production فقط md5ی را می‌پذیرند که الان روی staging است.
     - دیتابیس سالم است، جای خالی کافی هست، بکاپ دیتابیس (چک‌شده) و بکاپ کد گرفته می‌شود.
     - نصب، سپس چک سلامت: health، md5 زنده، ۰ خطا در لاگ.
     - چک **MONEY SAME**. اگر فرق کند، کد **و** دیتابیس برمی‌گردند، یک نسخه‌ی نجات نگه داشته می‌شود و انتشار BLOCK می‌شود.
     - دیتابیس گم یا خالی: سرویس متوقف و BLOCK.
     - فقط ۱۰ بکاپ آخر همان نمونه نگه داشته می‌شود. لاگ عمومی GitHub عدد ندارد؛ عددها در `backups/deploy-<زمان>.log` روی سرور‌اند.
- **دکمه‌ی Run workflow**: `preflight` (چیزی را عوض نمی‌کند) · `rollback-code` · `rollback-all` (دیتابیس هم برمی‌گردد؛ باید `ROLLBACK` تایپ شود، و اول نسخه‌ی نجات گرفته می‌شود).
- **بدون Actions**: `deploy\deploy.ps1 dev|staging|demo` همان اسکریپت سرور را اجرا می‌کند.

## secretها و متغیرها (مالک وارد می‌کند؛ Claude هیچ‌وقت کلید را نمی‌بیند)
برای **هر** محیط (`dev`، `staging`، `demo`) در **هر دو** مخزن `impyar-backend` و `impyar-frontend`:
- secret `SSH_KEY`
- متغیرهای `SSH_HOST`، `SSH_PORT`، `KNOWN_HOSTS`، `URL_HOST` (مثلاً `dev.impyar.ir`)

هیچ secretی در سطح مخزن گذاشته نمی‌شود.

```powershell
Get-Content $HOME\.ssh\impyar-deploy -Raw | gh secret set SSH_KEY -R alirezaworktime-art/impyar-backend --env dev
```
همین را برای `staging` و `demo` و برای `impyar-frontend` تکرار کن. کلید پیشنهادی یک کلید تازه و فقط برای انتشار است، نه کلید شخصی لپ‌تاپ.

## برگشت (rollback)
- **از GitHub:** Actions → Deploy → Run workflow → شاخه‌ی محیط → `rollback-code` یا `rollback-all` (با `ROLLBACK`).
- **روی سرور:**
  - فایل‌ها: `/opt/clinics/<نمونه>/backups/worker.before-<ver>-<زمان>.js` و `before-<ver>-<زمان>.db`.
  - تاریخچه: `deploy.log` همان پوشه.

## کارهای قبل از اولین اجرا (هر کدام با بله‌ی مالک)
1. **DNS:** `dev.impyar.ir` و `staging.impyar.ir` در Arvan.
2. **تغییر نام روی سرور:**
   - `demo` → `dev` (test.impyar.ir فعلاً به dev.impyar.ir ری‌دایرکت شود).
   - `demostg` → `staging`.
   - همه با بکاپ و چک MONEY SAME. قبلش یک نگاه فقط‌خواندنی به nginx و گواهی‌ها لازم است.
   - روی لپ‌تاپ فقط `deploy/backup-desktop.ps1` (حلقه‌ی `demo`،`demostg`) و `deploy/server/setup-staging.sh` باید با اسم‌های تازه هماهنگ شوند (`ClinicsSync` از 2026-12-04 دیگر demo/demostg را نمی‌کشد).
3. **کلید انتشار:** ساختن کلید و گذاشتن کلید عمومی‌اش روی سرور.
4. **روی GitHub:**
   - ساختن environmentها، هر کدام محدود به شاخه‌ی هم‌نام.
   - ساختن rulesetهای dev/staging/demo/production: فقط PR، چک اجباری `source branch`، بدون push مستقیم، force یا حذف.
5. **اجرای اول فقط روی staging** و مقایسه با `deploy.ps1` (همان md5، همان چک‌ها). بعد dev، و demo وقتی demo.impyar.ir آزاد شد.

## برای بعد (تصمیم مالک: «فعلاً مثل yazd»)
- مخزن‌ها خصوصی شوند؛ برای protection روی مخزن خصوصی GitHub Pro لازم است.
- کاربر ssh جدا و غیر root برای انتشار، نه root.
- ساخت و امضای APK تبلت در Actions، با کلید امضای دائمی در یک environment secret.
