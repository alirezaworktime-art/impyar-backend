# انتشار IMPYar با GitHub Actions (پیش‌نویس · 2026-12-04)

## محیط‌ها
| شاخه | محیط | آدرس | نمونه روی سرور | پورت | می‌پذیرد از |
|---|---|---|---|---|---|
| `main` | — (فقط CI) | — | — | — | شاخه‌های کار |
| `dev` | dev | dev.impyar.ir (test.impyar.ir از 2026-12-04 بازنشسته) | `dev` (تا 2026-12-04: `demo`) | 8806 | `main` |
| `staging` | staging | staging.impyar.ir | `staging` (تا 2026-12-04: `demostg`) | 8807 | `dev` |
| `demo` | demo | demo.impyar.ir (نمونه ندارد تا مالک `setup-demo-run` را بزند) | `demo` (تازه) | 8808 | `staging` |
| `production` | production | **impyar.ir** (روت دامنه؛ الان سایت لندینگ آنجاست). تصمیم مالک 2026-12-04: نمونه **بعد از رفتن لندینگ به landing.impyar.ir** ساخته می‌شود، دیتابیس اول = **کپی staging** | `production` (هنوز نیست) | تعیین می‌شود | `staging` |

| `production` (همان) | کلینیک taj | taj.impyar.ir | `imp-taj` (تازه، دیتابیس خالی) | 8811 | همان build که production می‌گیرد |
| `production` (همان) | کلینیک روشن‌طلب (نسخه‌ی IMPYar) | roshantalab.impyar.ir | `imp-roshantalab` (تازه، دیتابیس خالی) | 8812 | همان build که production می‌گیرد |

`main` هیچ ساب‌دامنه‌ای ندارد (فقط CI). `landing.impyar.ir` و `sayer.impyar.ir` مخزن و انتشار خودشان را دارند (اینجا نیستند).
سرور: Azardata (همان سرور فعلی). هر محیط پوشه، سرویس `clinic@<نمونه>`، پورت، دیتابیس و secret خودش را دارد و به هیچ نمونه‌ی دیگری دست نمی‌زند.

## چه چیزی کجا اجرا می‌شود
- **CI** (`ci.yml`، هر push و PR، در هر سه مخزن، مثل yazd): backend و frontend ساخت با شاخه‌ی هم‌نام هر دو مخزن، همه‌ی مجموعه‌تست‌ها، leak-check؛ tablet چک‌های اپ و leak-check.
- **Guard** (`guard.yml`): PR به dev فقط از main، به staging فقط از dev، به demo و production فقط از staging (همان مخزن).
- **Deploy** (`deploy.yml` در backend؛ مثل yazd، `deploy.yml` در frontend و tablet همان را از شاخه‌ی هم‌نام backend صدا می‌زند):
  هر push به dev/staging/demo/production در هر کدام از سه مخزن. باندل سایت فقط از backend و frontend ساخته می‌شود (tablet در آن نیست؛
  push در tablet همان فایل را می‌سازد و سرور چیزی عوض نمی‌کند). ترتیب push: **اول backend**، بعد frontend و tablet.
  1. ساخت از همان شاخه‌ی هر دو مخزن و md5. staging/demo/production فقط نسخه‌ی ثبت‌شده (`releases/<ver>.json` با همان md5).
  2. تست‌ها و leak-check باید سبز باشند.
  3. آپلود به پوشه‌ی خصوصی `/root/impyar-up/<run>` (700، نه /tmp).
  4. `deploy/server/deploy.sh` (با `lib.sh`)، جدا از اتصال اجرا می‌شود تا قطع شدن ssh کار نیمه‌کاره نگذارد. مثل yazd:
     - انتشار فقط **کد** را نصب می‌کند و هیچ‌وقت در دیتابیس نمی‌نویسد. جدول/ستون تازه را خود برنامه موقع شروع می‌سازد
       (`CREATE TABLE IF NOT EXISTS` / `ADD COLUMN`). انتشار دیتابیس را فقط **می‌خواند**: بکاپ قبل، چک بعد.
     - نمونه باید نشان همین محیط را داشته باشد (`/opt/clinics/<نمونه>/deploy/ENV`)؛ demo و production فقط md5ی را می‌پذیرند که الان روی staging است.
     - دیتابیس گم یا ناگهان خالی: نسخه‌ی نجات، سرویس از شروع منع می‌شود (drop-in در systemd)، BLOCKED، چیزی نصب نمی‌شود.
     - جای خالی، بکاپ آنلاین دیتابیس (quick_check، کامل)، بکاپ کد.
     - نصب → `/health` با 200 و `ok` (تا ۴۰ ثانیه) → md5 زنده → ۰ خطا در لاگ سرویس از لحظه‌ی شروع. ناسالم → کد برمی‌گردد و چک داده هم انجام می‌شود.
     - **چک داده:** هر ردیف بکاپ (با کلید اصلی) باید در دیتابیس زنده باشد. هیچ ردیف مالی (هر جدول با ستون مبلغ، و cash و fin_*) گم نشده
       یا بدون عوض شدن مُهر ویرایش (`upd`) تغییر نکرده باشد (مبلغ یا وضعیت، مثل حذف نرم `st`)؛ هیچ طرحِ دارای پرداخت گم نشده باشد.
       ثبت‌های عادی کاربر در همان دقیقه (ردیف تازه، ویرایش با مُهر تازه) هشدار نمی‌سازند.
     - اگر چک داده رد شود: کد برمی‌گردد، بکاپ با اسم `keep-*` نگه داشته می‌شود و انتشارهای بعدی BLOCKED می‌شوند تا مالک نگاه کند.
       دیتابیس **خودکار برنگردانده نمی‌شود** (هیچ ثبتی که کاربر در این فاصله کرده پاک نمی‌شود)؛ برگرداندن دیتابیس فقط با دکمه‌ی `rollback-all`.
     - فقط ۱۰ بکاپ آخر همان نمونه نگه داشته می‌شود. لاگ عمومی GitHub عدد ندارد؛ عددها در `deploy/deploy-<زمان>.private` روی سرورند.
  5. demo و production بسته‌اند تا مالک باز کند: متغیر `ENABLED=yes` در environment آن‌ها، و نمونه‌ی نشان‌دار روی سرور.
- **دکمه‌ی Run workflow**: `preflight` (چیزی را عوض نمی‌کند) · `rollback-code` · `rollback-all` (دیتابیس هم برمی‌گردد؛ باید `ROLLBACK` تایپ شود، و اول نسخه‌ی نجات گرفته می‌شود).
- **ساخت demo (یک بار، با بله‌ی مالک)**: روی شاخه‌ی demo، Run workflow → `setup-demo-check` (چیزی عوض نمی‌شود) و بعد `setup-demo-run` با تایپ `SETUP`
  (`deploy/server/setup-demo.sh`؛ قبل از `ENABLED=yes` هم کار می‌کند). نمونه‌ی `demo` = کپی staging (دیتابیس با بکاپ آنلاین، staging فقط خوانده می‌شود)،
  پورت 8808، سرویس `clinic@demo`، فایل nginx تازه‌ی `clinic-demo` فقط برای demo.impyar.ir (noindex) با گواهی مشترک impyar.ir (با openssl چک می‌شود
  که demo را پوشش می‌دهد؛ عوض نمی‌شود). impyar.ir و www دست نمی‌خورند: اگر `impyar-root` اسم demo.impyar.ir را هم دارد فقط همان اسم از
  server_name برداشته می‌شود (بکاپ، و چک که بقیه‌ی فایل یکسان است). فایل قدیمی و غیرفعال `clinic-demo` کنار گذاشته می‌شود. هر خطا → همه برمی‌گردد.
  بعد مالک `ENABLED=yes` را در environment demo می‌گذارد؛ از آن به بعد PR از staging به demo منتشر می‌کند (فقط md5ی که روی staging است).
- **یک کلینیک تازه (یک بار برای هر کلینیک، با بله‌ی مالک؛ تصمیم 2026-12-12)**: روی شاخه‌ی production، Run workflow → `setup-clinic-check`
  با `clinic` = اسم ساب‌دامنه (مثلاً `taj`) و `port` (مثلاً 8811)، بعد `setup-clinic-run` با تایپ `SETUP` (`deploy/server/setup-clinic.sh`).
  نمونه‌ی `imp-<اسم>` = کد production (همان md5 که staging تمام کرده)، **دیتابیس خالی** (جدول‌ها و تعرفه‌ی پیش‌فرض را خود برنامه می‌سازد)،
  **بدون هیچ رمز و حساب** (کد رمز داخلی ندارد؛ چک می‌شود)، env خودش با secretهای تازه که روی سرور ساخته می‌شوند (چاپ نمی‌شوند)، سرویس
  `clinic@imp-<اسم>`، فایل nginx خودش `clinic-imp-<اسم>` (noindex)، گواهی Let's Encrypt خودش (`certbot certonly --nginx`؛ اگر گواهی معتبر هست
  همان). سایت‌های دیگر دست نمی‌خورند (کد https آن‌ها قبل و بعد مقایسه می‌شود). اگر یک فایل nginx قدیمیِ فعال همین اسم را سرو کند
  check می‌ایستد؛ فقط با بله‌ی مالک `SETUP-TAKEOVER`: فقط لینک sites-enabled آن به پوشه‌ی بکاپ می‌رود (فایلش، نمونه، دیتا و سرویسش
  دست نمی‌خورند). پیش‌نیاز: رکورد A در آروان. هر خطا → همه برمی‌گردد (پوشه کنار گذاشته می‌شود، پاک نمی‌شود).
  رمزها: فقط مالک، با `.bat` همان کلینیک در `Desktop\Clinics\_tools` (`رمز-تاج.bat`، `رمز-روشن‌طلب-impyar.bat`) که
  `/opt/clinics/tools/impyar-setpw.sh imp-<اسم>` را اجرا می‌کند (رمز مدیر، منشی، پزشک، مشاور لازم؛ بقیه اختیاری؛ PBKDF2 مثل خود برنامه).
  **هر deploy به production** (`deploy-production.sh`) بعد از سبز شدن production همان build را به همه‌ی `imp-*` هم می‌دهد، هر کدام با قفل،
  بکاپ، health، چک داده، برگشت و BLOCKED خودش؛ خطای یک کلینیک به production و کلینیک‌های دیگر کاری ندارد ولی run قرمز می‌شود.
- **بدون Actions**: `deploy\deploy.ps1 dev|staging|demo` همان اسکریپت سرور را اجرا می‌کند.
- **اپ اندروید** (`android.yml` در tablet، مثل yazd ولی با کلید امضای ثابت): Run workflow روی main → APK امضاشده در GitHub Release
  (`app-v<نسخه>-<شماره>`)؛ ورودی: نسخه و سایتی که اپ باز می‌کند (پیش‌فرض `https://staging.impyar.ir/`، تصمیم مالک 2026-12-04). چیزی در مخزن commit نمی‌شود.

## secretها و متغیرها (مالک وارد می‌کند؛ Claude هیچ‌وقت کلید را نمی‌بیند)
برای **هر** محیط (`dev`، `staging`، `demo`، `production`) در **هر سه** مخزن `impyar-backend`، `impyar-frontend` و `impyar-tablet` (مثل yazd):
- secretهای `SSH_KEY`، `SSH_HOST`، `SSH_PORT`، `KNOWN_HOSTS` (secret، تا در لاگ عمومی پوشانده شوند)
- متغیر `URL_HOST` (مثلاً `dev.impyar.ir`)؛ برای demo و production هم `ENABLED` (فقط وقتی مالک بازشان کند: `yes`)

هیچ secretی در سطح مخزن گذاشته نمی‌شود.

کلید انتشار (ساخته شد 2026-12-04، ed25519، فقط برای انتشار) در `impyar-backend\deploy\keys\impyar-deploy` است (gitignored؛ مسیرها در
`deploy\.env`). از پوشه‌ی `impyar-backend` (مقدار HOST و PORT را خودت در `$h` و `$p` بگذار؛ هیچ‌جا نوشته نمی‌شوند):
```powershell
ssh-keyscan -p $p $h 2>$null | Out-File -Encoding ascii deploy\keys\known_hosts
```
```powershell
foreach ($r in 'impyar-backend','impyar-frontend','impyar-tablet') { foreach ($e in 'dev','staging','demo','production') { gh api -X PUT "repos/alirezaworktime-art/$r/environments/$e" | Out-Null; Get-Content deploy\keys\impyar-deploy -Raw | gh secret set SSH_KEY -R "alirezaworktime-art/$r" --env $e; Get-Content deploy\keys\known_hosts -Raw | gh secret set KNOWN_HOSTS -R "alirezaworktime-art/$r" --env $e; $h | gh secret set SSH_HOST -R "alirezaworktime-art/$r" --env $e; $p | gh secret set SSH_PORT -R "alirezaworktime-art/$r" --env $e } }
```
متغیرها (مقدار عمومی‌اند):
```powershell
$u = @{dev='dev.impyar.ir'; staging='staging.impyar.ir'; demo='demo.impyar.ir'; production='impyar.ir'}; foreach ($r in 'impyar-backend','impyar-frontend','impyar-tablet') { foreach ($e in $u.Keys) { gh variable set URL_HOST -R "alirezaworktime-art/$r" --env $e --body $u[$e] } }
```
کلید عمومی (`deploy\keys\impyar-deploy.pub`) باید یک بار با بله‌ی مالک به `authorized_keys` سرور اضافه شود. بعد از آن خود Actions دسترسی دارد.

**امضای اپ اندروید** (فقط `impyar-tablet`، environment `android` محدود به شاخه‌ی main). یک بار کلید را خودت بساز و جای امن نگه دار
(گم شدنش یعنی کلینیک‌ها باید اپ را پاک و دوباره نصب کنند):
```powershell
keytool -genkeypair -v -keystore $HOME\impyar-android.jks -alias impyar -keyalg RSA -keysize 4096 -validity 10000
```
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\impyar-android.jks")) | gh secret set ANDROID_KEYSTORE -R alirezaworktime-art/impyar-tablet --env android
```
و `ANDROID_KEYSTORE_PASSWORD`، `ANDROID_KEY_ALIAS` (`impyar`)، `ANDROID_KEY_PASSWORD` را با `gh secret set <NAME> -R alirezaworktime-art/impyar-tablet --env android` (مقدار را خودت تایپ کن).

## برگشت (rollback)
- **از GitHub:** Actions → Deploy → Run workflow → شاخه‌ی محیط → `rollback-code` یا `rollback-all` (با `ROLLBACK`).
- **روی سرور:**
  - فایل‌ها: `/opt/clinics/<نمونه>/backups/worker-before-<ver>-<زمان>.js` و `deploy-<ver>-<زمان>.db`؛ بکاپ نگه‌داشته‌ی یک چک ردشده: `keep-<ver>-<زمان>.db`.
  - نقطه‌ی برگشت: `/opt/clinics/<نمونه>/deploy/last-deploy.env`؛ تاریخچه: `deploy/deploy.log`؛ مانع: `deploy/BLOCKED`.
  - `rollback-all` اول سرویس را می‌ایستاند و از دیتابیس فعلی نسخه‌ی امن (`before-rollback-*.db`، هیچ‌وقت خودکار پاک نمی‌شود) می‌گیرد.

## تست محلی اسکریپت‌ها
`bash tests/deploy/run.sh`: همه‌ی مسیرهای deploy / rollback / preflight / تغییر نام روی یک سرور ساختگی در پوشه‌ی موقت
(sqlite و systemd ساختگی؛ به هیچ سرور و شبکه‌ای جز 127.0.0.1 وصل نمی‌شود). باید `DEPLOY TESTS ALL OK` بدهد.

## کارهای قبل از اولین اجرا (هر کدام با بله‌ی مالک)
1. **DNS:** `dev.impyar.ir` و `staging.impyar.ir` در Arvan.
2. **تغییر نام روی سرور — انجام شد (2026-12-04 19:24، با بله‌ی مالک):**
   - `demo` → `dev`، `demostg` → `staging`؛ داده یکسان، health درست، هر دو با گواهی خودشان (dev.impyar.ir تازه، staging.impyar.ir همان گواهی قبلی).
   - test.impyar.ir ری‌دایرکت نشد (تصمیم مالک) و همان روز بازنشسته شد (nginx و DNS حذف شد)؛ دمو فقط dev.impyar.ir است.
   - بکاپ‌ها: `/opt/clinics/{dev,staging}/backups/before-rename-20261204-192356.db`. دوباره اجرا نکنید.
   - `deploy/backup-desktop.ps1` اسم‌های تازه را می‌خواند؛ `setup-staging.sh` و `cert-staging.sh` فقط تاریخچه‌اند (اجرا نمی‌شوند).
3. **کلید انتشار:** ساختن کلید و گذاشتن کلید عمومی‌اش روی سرور.
4. **روی GitHub (به همین ترتیب):**
   - **قبل از همه: بازنویسی تاریخچه** (IP و پورت در commitهای قدیمی). تا آن انجام نشود leak-check در CI و deploy قرمز است و هیچ انتشاری راه نمی‌افتد.
   - اول همه‌ی شاخه‌ها (main/dev/staging/demo/production) در هر سه مخزن همین workflowها را بگیرند (push).
     **backend اول و روی هر چهار شاخه:** deploy.yml فرانت و تبلت هر چهار `deploy.yml@<شاخه>` بک‌اند را هنگام خواندن فایل چک می‌کند؛
     اگر حتی یکی نباشد کل اجرا خطا می‌دهد (حتی job درست هم اجرا نمی‌شود).
   - بعد environmentها، هر کدام محدود به شاخه‌ی هم‌نام.
   - آخر rulesetهای dev/staging/demo/production: فقط PR، چک اجباری `source branch`، بدون push مستقیم، force یا حذف.
     اگر ruleset قبل از رسیدن guard.yml به آن شاخه ساخته شود، اولین PR برای همیشه منتظر چک می‌ماند.
5. **اجرای اول فقط روی staging** و مقایسه با `deploy.ps1` (همان md5، همان چک‌ها). بعد dev، و demo بعد از `setup-demo-run`.

## برای بعد (تصمیم مالک: «فعلاً مثل yazd»)
- مخزن‌ها خصوصی شوند؛ برای protection روی مخزن خصوصی GitHub Pro لازم است.
- کاربر ssh جدا و غیر root برای انتشار، نه root.
