# گزارش امنیتی — بررسی کامل ۲۰۲۶-۱۱-۳۰ (نسخه‌ی کد 1.0.0)

> محل‌ها با نام فایل‌های قبل از 3.0.0 نوشته شده‌اند؛ نام تازه: `docs/RENAMES.md` (هر مخزن).

روش: ۱۲ بخش مستقل خواندند (بک‌اند ۸ قسمت، نقشه‌ی دسترسی نقش‌ها، صفحه‌های بدون ورود، XSS فرانت، deploy و رمزها)؛ هر یافته را ۲ بررسی‌کننده‌ی مستقل
روی کد واقعی رد یا تأیید کردند. 44 قطعی، 3 محتمل، 15 رد شد. هیچ مقدار رمزی در این گزارش نیست.
💰 = به مبلغ یا داده مربوط است (رفعش فقط با تست مالی و تأیید مالک).

## اصلاح گزارش قبلی
- CSP و HSTS «ندارد» درست نبود: فایل‌های صفحه `frame-ancestors` و `Strict-Transport-Security` دارند (`core/140-entry.js`)؛ پاسخ‌های JSON ندارند.
- قوت‌ها همچنان درست است: PBKDF2 با salt، قفل ۲۰ تلاش در ۱۵ دقیقه، سقف ۲MB، lockDay. ولی ببینید C7 (برچسب ۲۴بیتی کنار هش).

## فهرست (به ترتیب خطر)
| # | خطر | 💰 | وضعیت | محل | موضوع |
|---|---|---|---|---|---|
| 1 | بحرانی (قطعی) | 💰 | ✅ رفع شد (sec1، نسخه‌ی بعدی) | `027-fx5.js:30` | Client-supplied internal field `_fx4ok` lets any caller delete any row of the kv table (settings, finSet/lockDay, role passwords, pwoff, login-fail counters) |
| 2 | بالا (قطعی) | 💰 | ⬜ باز | `015-lab5.js:222` | Lab supervisor (or anyone with the shared lab password) can reset the password of a multi-role account and log in as manager |
| 3 | بالا (قطعی) | 💰 | ⬜ باز | `062-ex1.js:18` | Doctor / surgery / reception roles can waive a patient's whole outstanding balance through the ex1 'waive' path (and the money-hidden roles are told the amount) |
| 4 | بالا (قطعی) | 💰 | ✅ رفع شد (sec1، نسخه‌ی بعدی) | `110-m42d.js:19` | Surgery login can forge the surgery-session snapshot through the client-supplied req._m42dEdit, then use surgEdit to delete refunds, clear a pending settlement and reverse stock |
| 5 | بالا (قطعی) | 💰 | ⬜ باز | `js/001-perf1.js:942` | Raw login password kept in localStorage ('implantApi') and sent with every request, so it works as a session that never expires |
| 6 | بالا (قطعی) | 💰 | ⬜ باز | `001-core2.js:1` | Backup-endpoint key hash is hard-coded in tracked source and in the tracked dist bundle; it uses a fast SHA-256 with a fixed prefix and controls a full-database export |
| 7 | بالا (محتمل) | 💰 | ✅ رفع شد (sec1، نسخه‌ی بعدی) | `110-m42d.js:19` | Surgery role can plant a forged 'before' snapshot through client-supplied `_m42dEdit`; surgEdit then writes attacker values into plans/refunds/tasks/appts |
| 8 | متوسط (قطعی) | 💰 | ⬜ باز | `003-fix5.js:143` | An unsalted 24-bit SHA-256 'tag' stored next to each PBKDF2 hash removes most of the cost of offline cracking |
| 9 | متوسط (قطعی) | 💰 | ⬜ باز | `001-core2.js:1` | Backup key verifier is a single unsalted SHA-256 committed in source, and successful full-DB backups are not audited |
| 10 | متوسط (قطعی) | 💰 | ⬜ باز | `003-fix5.js:468` | Surgery cost difference (settlement) is computed from a client-supplied 'actual' amount |
| 11 | متوسط (قطعی) | 💰 | ⬜ باز | `005-inv3.js:67` | inv3 write ops (loan return, consignment receipt, loan out) have no idempotency guard; a retry or double-click double-counts stock |
| 12 | متوسط (قطعی) | 💰 | ⬜ باز | `010-lab2.js:53` | Shared lab password is treated as lab supervisor, so it can create personal accounts that outlive a password change |
| 13 | متوسط (قطعی) | 💰 | ⬜ باز | `021-pros2.js:337` | Plan total taken from the client with no sign or range check (negative totals accepted on confirm and save) |
| 14 | متوسط (قطعی) | 💰 | ⬜ باز | `022-xl3.js:87` | Manager login gets patients' national IDs and phone numbers through the Excel sheets and form, although every other manager view hides them |
| 15 | متوسط (قطعی) | 💰 | ⬜ باز | `026-fx4.js:154` | Paper-file edits can change the patient's total (arc.cost) without the closed-period check or the money-change note |
| 16 | متوسط (قطعی) | 💰 | ⬜ باز | `036-arc6.js:220` | Plan-doctor login can read a paper file's money through queueOpen (cost, discounts, net, remaining debt, line prices) |
| 17 | متوسط (قطعی) | 💰 | ⬜ باز | `059-pl10.js:28` | Reception sets a confirmed plan's total to any value it sends (pl10Brand / q7Plan trust the client's total) |
| 18 | متوسط (قطعی) | 💰 | ⬜ باز | `123-m50b.js:15` | Reception or consultant can set a confirmed plan's total to any value through m50PayMode (client-sent total; cash mode only checks total <= old, and plan mode has no bound) |
| 19 | متوسط (قطعی) | 💰 | ⬜ باز | `138-dm6.js:59` | The two-person cash hand-over check can be bypassed with a shared password, because 'by' is client-supplied |
| 20 | متوسط (قطعی) | 💰 | ⬜ باز | `001-core2.js:1` | The backup key's SHA-256 is committed in the source, which allows offline guessing of the key that exports the whole database |
| 21 | متوسط (قطعی) | 💰 | ✅ رفع شد (sec1، نسخه‌ی بعدی) | `038-fix7b.js:126` | Other internal fields (`_fx7acks`, `_role`, `_user`) are accepted from the client: forged history events/tasks and forged audit entries, reachable without login via a patient/intake link |
| 22 | متوسط (قطعی) | 💰 | ⬜ باز | `021-pros2.js:497` | Signed consent text stored for the intake is taken from the patient's request, not from clinic settings |
| 23 | متوسط (قطعی) | 💰 | ⬜ باز | `js/001-perf1.js:946` | 'Remember password' stores plaintext passwords per role in localStorage ('implantPw'), defaults to ON, and pre-fills the login form after logout |
| 24 | متوسط (قطعی) | 💰 | ✅ رفع شد در اسکریپت (روی سرور اجرا نشده) | `deploy/deploy.ps1:12` | Deploy and backup run as root through the predictable world-writable /tmp/up: it executes a script from there, installs the worker from there and drops patient-DB copies there |
| 25 | متوسط (قطعی) | 💰 | ⬜ باز | `deploy/server/setup-staging.sh:15` | Staging is a public copy of the demo production database with the same accounts, passwords and backup key |
| 26 | متوسط (محتمل) | 💰 | 🟡 بخشی: قالب nginx staging؛ nginx production روی سرور باید عوض شود | `140-entry.js:20` | Login, backup and import lockouts are keyed on the client-supplied CF-Connecting-IP header, and nginx neither sets nor strips it |
| 27 | پایین (قطعی) | 💰 | ⬜ باز | `003-fix5.js:47` | 'by' attribution on money and clinical records is client-supplied for shared-role logins |
| 28 | پایین (قطعی) | 💰 | ⬜ باز | `003-fix5.js:389` | Patient portal link tokens never expire |
| 29 | پایین (قطعی) |  | ⬜ باز | `003-fix5.js:4` | Intake rate-limit counter rows (failik:*) are never purged |
| 30 | پایین (قطعی) | 💰 | ⬜ باز | `005-inv3.js:39` | Consignment settle and asset/consignment prices accept negative or unbounded values, so the consignment balance can be corrupted |
| 31 | پایین (قطعی) | 💰 | ⬜ باز | `001-core2.js:1` | Backup-key hash is committed in the worker source (unsalted single SHA-256) |
| 32 | پایین (قطعی) | 💰 | ⬜ باز | `001-core2.js:1` | Single unsalted SHA-256 of the backup key is committed in source |
| 33 | پایین (قطعی) |  | ⬜ باز | `003-fix5.js:142` | Password-uniqueness check works as an oracle for valid login passwords |
| 34 | پایین (قطعی) | 💰 | ⬜ باز | `016-lab6.js:270` | Lab ledger payments are not idempotent (double-post on retry) |
| 35 | پایین (قطعی) |  | ⬜ باز | `010-lab2.js:206` | Lab file upload size is not tied to the declared size (about 290MB per file) |
| 36 | پایین (قطعی) | 💰 | ⬜ باز | `021-pros2.js:965` | Issued-cheque void, bounce and undo skip the accounting-period lock |
| 37 | پایین (قطعی) | 💰 | ⬜ باز | `023-fx1.js:61` | Any staff, doctor, surgery, consultant or accountant login can edit or delete anyone's clinical note |
| 38 | پایین (قطعی) | 💰 | ⬜ باز | `022-xl3.js:191` | 'Who did it' fields on shared-password logins come from the client-supplied req.by |
| 39 | پایین (قطعی) | 💰 | ⬜ باز | `036-arc6.js:102` | Accountant can rewrite a paper file's patient identity and treatment lines, not only its money |
| 40 | پایین (قطعی) | 💰 | ⬜ باز | `100-m33.js:62` | 'Full file delete' (ptDel) removes payments and accounting vouchers in closed periods and cash days, and they are hard-purged after 30 days |
| 41 | پایین (قطعی) |  | ⬜ باز | `140-entry.js:19` | Request body is read fully into memory before the size limit is checked (unauthenticated) |
| 42 | پایین (قطعی) | 💰 | ⬜ باز | `138-dm6.js:64` | Financial-document upload (dm6 docAdd) allows about 5.7 GB of base64 blobs from low-privilege logins, with no rate limit |
| 43 | پایین (قطعی) | 💰 | ⬜ باز | `131-m54a.js:65` | Closed-file tick builds an IN list with up to 5000 bound parameters, past D1's limit; overdue-cheque follow-up stops once more than about 100 files are closed |
| 44 | پایین (قطعی) | 💰 | ⬜ باز | `003-fix5.js:390` | Patient portal token (/p#) never expires |
| 45 | پایین (قطعی) | 💰 | ⬜ باز | `js/001-perf1.js:937` | Patient data (plan drafts, outbox payloads, surgery drafts) stays in localStorage after logout |
| 46 | پایین (قطعی) | 💰 | 🟡 بخشی رفع شد: بازگشت خودکار کد+دیتابیس و BLOCK، آدرس درست | `deploy/server/deploy.sh:28` | Deploy safety gaps: a DB-changing release is not rolled back, 'MONEY DIFFERS' does not stop the deploy, and the post-deploy check hits another project's URL |
| 47 | پایین (محتمل) | 💰 | ⬜ باز | `022-xl3.js:188` | Login cache is per isolate, so a deactivated account keeps working on other isolates |

## جزئیات و پیشنهاد رفع

### 1. Client-supplied internal field `_fx4ok` lets any caller delete any row of the kv table (settings, finSet/lockDay, role passwords, pwoff, login-fail counters)
- محل: `backend/src/027-fx5.js:30` · خطر: بحرانی · قطعی · ✅ رفع شد (sec1، نسخه‌ی بعدی)
- سناریو: The request body is parsed straight into `req`, and nothing removes `_fx4ok` (107-m40.js:14 deletes only `_m40in`). fx5After runs on every response where ok !== false, and that includes the public actions handled before login. Example: someone holding a patient link sends {action:'patient', tok:<own token>, _fx4ok:'finSet'}. Any logged-in role can do the same with {action:'ping', password:..., _fx4ok:...}, and so can anyone with an intake link via intakeGet. The server then deletes that kv key. Effects: (a) 'finSet' resets lockDay to '' (FIN_SET0), which reopens every closed accounting period, so locked days can be edited again; it also resets VAT and payroll rates. (b) 'settings' wipes clinic settings and the price list. (c) 'pw:manager', 'pw:consultant' and the other role keys remove shared role passwords (lockout). Once pw:manager is gone and no manager user exists, a consultant can set a new manager password (001-core2.js:78), so this becomes a manager takeover. (d) 'pwoff' turns back on shared passwords the manager switched off (109-m42.js). (e) 'fail:<ip>:<window>' and 'fail:all:<window>' are predictable (021-pros2.js:458,461), so an attacker can reset the brute-force lockout after every guess. (f) One-time migration flags such as 'fix5a' and 'm41bArc' can be cleared, so money-repair migrations run again.
- رفع پیشنهادی: In the entry, before handle(), delete every key that starts with '_' from the parsed request (or copy only whitelisted fields), then set _ip. Better still, keep server-only state in a separate context object that is never merged with client JSON. In fx5After, also check that _fx4ok matches /^fx4ok:[^:]+:(surg|dis|deliv)$/.

### 2. Lab supervisor (or anyone with the shared lab password) can reset the password of a multi-role account and log in as manager
- محل: `backend/src/015-lab5.js:222` · خطر: بالا · قطعی · ⬜ باز
- سناریو: The manager gives one person several roles, for example lab plus manager or accountant. m42 stores that row with users.role='lab' and roles=[...,'manager']. A lab supervisor, or anyone using the shared lab password (l2Me returns sup:1 for it, see 010-lab2.js:53), calls action lab5 op 'labDefs'/get to get the user id (l2Defs lists every users row with role='lab', 010-lab2.js:41). They then call lab5 op 'staffSave' with x.id=<that id> and x.pw=<new password>. The query at line 222 matches because role='lab'. userSave overwrites ph/pk with the attacker's password, and because no `roles` field is passed, m42 leaves roles unchanged. The attacker logs in with the new password and sends as:'manager'. They now hold the manager cartable: users, settings, reports and fin* actions. The real owner is locked out.
- رفع پیشنهادی: In staffSave, refuse when the target user's m42 roles hold any non-lab role (or only allow a manager to change those users). Do not let the shared lab login use staffSave at all. Also do not let a lab supervisor reset another supervisor's password.

### 3. Doctor / surgery / reception roles can waive a patient's whole outstanding balance through the ex1 'waive' path (and the money-hidden roles are told the amount)
- محل: `backend/src/062-ex1.js:18` · خطر: بالا · قطعی · ⬜ باز
- سناریو: In 022-xl3.js the ONLY map allows prosAct for ['doctor','surgery','staff','consultant'], and surgStop for ['staff']. None of the prosAct wrappers (029, 039, 060, 092, 093, 135) check the role for op 'stop'. 1) A user logged in as surgery (or doctor) calls {action:'prosAct', op:'stop', id:<plan whose prosthesis is paused>}. 2) The server replies 'EX1|<amount owed>|<patient name>'. Money is otherwise hidden from these roles by hideMoney/get(), so this reply leaks it. 3) The user sends the same request again with ex1:{mode:'waive', note:'x'}. ex1Apply adds the full owe to surg.waived, so the debt disappears from fx4Bal. No manager, consultant or accountant takes part, and nothing restricts who may pick waive rather than collect. Reception can do the same with surgStop on a 'surgpart' plan (lines 13-17). Result: an unauthorized write-off of patient debt, and amounts shown to roles that are not meant to see money.
- رفع پیشنهادی: In ex1Apply, or before accepting ex1.mode==='waive', allow waive only for the roles the owner names (for example consultant/manager/accountant, using req._role or req._r5). Other roles may only choose 'collect'. For doctor/surgery, do not put the amount in the EX1 error, or force mode 'collect' for them on the server.

### 4. Surgery login can forge the surgery-session snapshot through the client-supplied req._m42dEdit, then use surgEdit to delete refunds, clear a pending settlement and reverse stock
- محل: `backend/src/110-m42d.js:19` · خطر: بالا · قطعی · ✅ رفع شد (sec1، نسخه‌ی بعدی)
- سناریو: 1) Logged in as surgery (the shared password works), the attacker records a session today with sendId S, so a surg_snap row (pid, n) now exists. 2) They send the same surgSave again with the same sendId S and add the field _m42dEdit:{n:n, before:{plan:{queue:'done', settle:'', surg:'{}', pros:null}, refunds:[], tasks:[], appts:[], moves:[]}}. once() (021-pros2.js:381) returns the cached ok result without running the save, so surgN stays n. The m42d wrapper sees r.ok, role surgery and the client _m42dEdit, and writes the forged 'before' into surg_snap. 3) They call surgEdit {id, n, session, actual}. The checks pass (same day, surgN===n, queue unchanged). Plan queue and settle are reset from the forged values, so a pending surgery-cost settlement disappears. Every refund, task or appointment row that has not changed since the session is DELETED, which includes open refunds owed to the patient. Every inventory move of the patient that is not in the forged moves list is reversed, so stock is returned. The re-save then records the attacker's 'actual' amount.
- رفع پیشنهادی: Never read underscore-prefixed control fields from the client: at the start of handle(), delete every req key that starts with '_' (or at least _m42dEdit, _prev, _role, _user, _r5, _ip) before any wrapper runs. Also, in the m42d wrapper, only take the edit path when m42dEdit itself set a server-side marker, for example a WeakSet or a non-enumerable symbol.

### 5. Raw login password kept in localStorage ('implantApi') and sent with every request, so it works as a session that never expires
- محل: `frontend/src/js/001-perf1.js:942` · خطر: بالا · قطعی · ⬜ باز
- سناریو: On every successful login, enter() calls saveApi(), which writes the whole API object, including the cleartext password in API.pw, to localStorage key 'implantApi'. The 'remember password' checkbox (lgSave) does not change this. On reload, boot code at line 7770 logs the user back in from that stored password. There is no session token. The password goes in the JSON body of every API call (lines 511, 638, 642), so the backend authenticates every request by password. Anyone or anything that can read this origin's localStorage gets a reusable credential that only a password change can revoke: a future XSS (the page has no CSP, known item 2), a malicious browser extension, malware, or a person using an unlocked shared clinic PC/tablet. Shared role passwords (doctor, consultant, staff, manager) mean one leaked value exposes a whole role's patient and financial data. docs/SECURITY-REPORT.md item 5 describes this as a 'session token in header/browser storage'. It is actually the raw password, which is worse than the report says.
- رفع پیشنهادی: Never persist API.pw. At login, swap the password for a random server-issued session token with an expiry and server-side revocation. Store only that token, preferably in an HttpOnly, Secure, SameSite cookie, or at least in sessionStorage. Send the token instead of the password, remove 'pw' from what saveApi stores, and on load clear any old 'implantApi'.pw value.

### 6. Backup-endpoint key hash is hard-coded in tracked source and in the tracked dist bundle; it uses a fast SHA-256 with a fixed prefix and controls a full-database export
- محل: `backend/src/001-core2.js:1` · خطر: بالا · قطعی · ⬜ باز
- سناریو: Anyone who gets the repo, a zip from backup-desktop.ps1, or the .git-old-100819 copy can see the hash. It is a single unsalted SHA-256 with a known constant prefix, so the backup key can be guessed offline at GPU speed without touching the server's 20-try limit. With the key, a POST {action:'backup'} (or part:'files') returns the whole clinic database and patient files from production, and from staging too, because both run the same bundle.
- رفع پیشنهادی: Remove the constant from source. Read the hash from the env file (/etc/clinics/<k>.env, which already has a BACKUP_HASH= slot) and store it as PBKDF2 or scrypt with a salt. Rotate the backup key, because the current hash should be treated as public. Remove the hash from git history before any push.

### 7. Surgery role can plant a forged 'before' snapshot through client-supplied `_m42dEdit`; surgEdit then writes attacker values into plans/refunds/tasks/appts
- محل: `backend/src/110-m42d.js:19` · خطر: بالا · محتمل · ✅ رفع شد (sec1، نسخه‌ی بعدی)
- سناریو: `_m42dEdit` should only be set inside m42dEdit (line 81), but it is read from the client body as-is. A surgery login sends a normal surgSave for patient P with `_m42dEdit:{n:<a session recorded today>, before:{plan:{settle:'done',queue:..., surg:'{...}'}, refunds:[{id:<open refund id>, amount:0, st:'paid'}], tasks:[...]}}`. The wrapper stores this forged 'before' in surg_snap. A later surgEdit for that session restores from B. That writes plans.settle/queue/surg from attacker JSON (line 56) and overwrites refunds/tasks/appts columns with attacker values for rows that have not changed since (line 59-62). The result is tampered refund amounts or states, a forged settlement flag, and a wrong stock return.
- رفع پیشنهادی: Strip '_'-prefixed fields from the incoming request (same fix as the kv finding). In the wrapper, only honour _m42dEdit when m42dEdit set it, for example with a Symbol or WeakSet marker instead of a plain JSON-reachable property.

### 8. An unsalted 24-bit SHA-256 'tag' stored next to each PBKDF2 hash removes most of the cost of offline cracking
- محل: `backend/src/003-fix5.js:143` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: Each user row stores pk, the first 6 hex characters of a fixed-prefix, unsalted SHA-256 of the password, next to the PBKDF2 hash (ph). Anyone who gets the users table (backup dump, server copy, the backup endpoint) can test a large wordlist with fast SHA-256 against pk. Only about 1 in 16.7 million candidates survives, and only those need the 100k-iteration PBKDF2 check. This removes almost all the protection PBKDF2 gives personal account passwords.
- رفع پیشنهادی: Stop deriving the lookup tag from the password. Look users up by a username or login id, or derive the tag with a server-side secret (HMAC with a key outside the DB) and accept the loss of salting. Then clear the pk values already stored.

### 9. Backup key verifier is a single unsalted SHA-256 committed in source, and successful full-DB backups are not audited
- محل: `backend/src/001-core2.js:1` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: A SHA-256 verifier for the backup key is in the repository (001-core2.js:1, value redacted). Anyone with repo access can brute-force the key offline at GPU speed because there is no salt and no slow KDF. A recovered key returns every patient record and file through action 'backup' without a login. The backup branch returns before req._role is set, and 'backup' is in AUDIT_SKIP, so a successful export leaves no audit row. Combined with the CF-Connecting-IP issue, the online counter can also be bypassed.
- رفع پیشنهادی: Remove the constant from source and load it from the environment (the env file already has a BACKUP_HASH= slot). Store it as PBKDF2 with a salt, or compare against a high-entropy random key. Write an audit or event row for every backup call, successful or failed.

### 10. Surgery cost difference (settlement) is computed from a client-supplied 'actual' amount
- محل: `backend/src/003-fix5.js:468` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: The surgery role is deliberately kept from seeing money (get/list zero total and pays), yet surgSave lets that same role send any 'actual' value from 0 to 1e13. The server stores it and computes diff = actual - planned, which sets settle='pending' and the amount to collect or refund. A surgery-assistant login (a shared password) can send actual=0 to create a large negative difference (money owed back to the patient), or an inflated value. Nothing on the server recomputes the amount from the implants and procedures recorded in the session.
- رفع پیشنهادی: Compute 'actual' on the server from ses.imp and the procedures, using the price settings, or at least check it against that computation. Reject or flag large differences for consultant or accountant approval. Cover this with a money test.

### 11. inv3 write ops (loan return, consignment receipt, loan out) have no idempotency guard; a retry or double-click double-counts stock
- محل: `backend/src/005-inv3.js:67` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: The storekeeper records a loan return of 5 units and the request is resent (network retry, double tap), or two tabs submit at once. Both requests read inv_loan.ret=0 before either writes, both pass the n <= l.n - l.ret check, and both insert an 'in' move of +5 and add +5 to inv_items.qty and val. inv_loan ends with ret=5 / closed, but stock is now inflated by 5 and value by 5 x avg. 'cin' (consignment receipt, line 28) and 'loan' (line 58) have the same problem: a duplicate request doubles the consigned qty/cq or the stock taken out. invMove/invRecv/invCount get the once() sendId dedupe in the router for exactly this reason, but inv3 does not, and the loanret check is read-then-write with no conditional UPDATE.
- رفع پیشنهادی: In 022-xl3.js route the inv3 write ops (cin, cset, loan, loanret, kitOut, kitIn, assetSave, genNew) through once(db, req.sendId, ...). In loanret, make the update conditional (UPDATE inv_loan SET ret=ret+? WHERE id=? AND ret+?<=n) and check meta.changes before writing the stock moves, or put the condition in the same batch.

### 12. Shared lab password is treated as lab supervisor, so it can create personal accounts that outlive a password change
- محل: `backend/src/010-lab2.js:53` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: Everyone who knows the shared lab password gets full supervisor rights in lab5 and lab6. That covers staffSave (create lab accounts with passwords and the sup flag), invoice void and invSet, mset (set an invoice sum directly), pay and payDel, facMake and facDel, and order del/undel. A former employee can quietly create a personal lab account. When the manager later rotates the shared password or turns it off (m42 pwShared), that personal account keeps working.
- رفع پیشنهادی: Give the shared lab login sup:0, or limit it to non-destructive operations. Require a personal supervisor account or the manager for staffSave and for money operations (inv/invSet/pay/payDel/fac*/mset).

### 13. Plan total taken from the client with no sign or range check (negative totals accepted on confirm and save)
- محل: `backend/src/021-pros2.js:337` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: A consultant session (the only role routed to 'confirm'; consultant has no action allowlist in handle) sends confirm with record.total = -50000000, or a doctor sends save on a plan that is not yet confirmed (handle 022-xl3.js:197 pins the total only for confirmed/modified plans). The server stores a negative plan total, and the S/P money split is derived from it (s2 and T0 - s2 become negative). Debt and credit lists (fx4Lists), the doctor-value report in perf() (x.value += Number(o.total)) and the settlement and refund flows that compare paid against total then see the patient as owed money. Nothing on the server recomputes or bounds the total, and other amount paths in this file clamp with pAmt or Math.max(0, ...).
- رفع پیشنهادی: Clamp on the server: const T = Number(rec.total); if (!Number.isFinite(T) || T < 0 || T > 1e13) return error. Apply this in both confirm() and save(), and preferably recompute or check the total against the stored prices and discount rules.

### 14. Manager login gets patients' national IDs and phone numbers through the Excel sheets and form, although every other manager view hides them
- محل: `backend/src/022-xl3.js:87` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: The code hides phone and national ID from the manager role everywhere else: queue0 (001:163 it.phone='';it.nid=''), get (001:233), list (001:216), finSuggest (022:132), apptList and prosList (022:276,299), and fx4Lists (026:118). A manager calls {action:'finXlSheet', kind:'bank'} and gets name, file no, national ID and phone for every patient in one call. kind 'docs' or 'pats' (022:97) also returns nid and phone for each invoice line. finXlForm (022:79) returns patient.nid and patient.phone, and its inv rows come from SELECT * on fin_inv, which has nid and phone columns (022:161), so they are returned too. The comment sec8 XL1 on line 71 shows manager was handled specially here but these fields were missed.
- رفع پیشنهادی: In finXlSheet and finXlForm, take role and blank nid/phone (rows, patient, and each inv row's nid/phone) when role==='manager', the same way finSuggest does on line 132. Add a regression test for the manager role.

### 15. Paper-file edits can change the patient's total (arc.cost) without the closed-period check or the money-change note
- محل: `backend/src/026-fx4.js:154` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: The comment on 026:147 says paper-file money edits never happen inside a closed period and are written into the history. A staff or consultant user sends fxArc with the existing id, the same visits and a new arc.cost (for example 1). fx4ArcCheck sees no change, so it skips the lockDay check and does not return the money text. fxArc0 then overwrites plans.total with the client value. The patient's debt (fx4BalCalc uses o.total) is cut or raised, even for a period the accountant has closed, and r.money (the before/after amounts) is never set.
- رفع پیشنهادی: Include the old and new total (or arc.cost) in fx4ArcCheck's change detection. Apply the lockDay rule and add it to the money text when it changes. Consider making a total change on a paper file need consultant or accountant approval.

### 16. Plan-doctor login can read a paper file's money through queueOpen (cost, discounts, net, remaining debt, line prices)
- محل: `backend/src/036-arc6.js:220` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: A user logged in with the plan-doctor role sends {action:'queueOpen', id:'arc-<id of any paper file>'}. queueOpen does not check that the plan is in the doctor's queue. The UPDATE changes nothing, but the function still returns the full data. hideMoney deletes only data.pay. fx4Post/fx4Strip delete only arc.vt and the visit costs. arc6After removes the v6 money fields only for the actions 'get' and 'pdfFull', so for 'queueOpen' the response still carries data.arc.cost, net, dc, dd (the clinic and doctor discount split), rem, settled, imp, disc and every line's price and amt. The code's own policy (arc6After and the get() stripping at 001-core2.js:223-232) says the doctor must not see these.
- رفع پیشنهادی: In arc6After, add 'queueOpen' (and 'queue', in case a paper file ever comes back to the waiting queue) to the action list that strips arc v6 money for doctor and surgery. A simpler option is to move the v6 stripping into fx4Strip so every doctor/surgery path goes through it. Also consider having queueOpen return data only when the plan is in the caller's queue.

### 17. Reception sets a confirmed plan's total to any value it sends (pl10Brand / q7Plan trust the client's total)
- محل: `backend/src/059-pl10.js:28` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: pl10Brand is added to STAFF_ACTIONS (line 38) and allows role staff. A receptionist opens a confirmed plan that waits for a brand choice (pay.blater && brand==='ref'). They send {action:'pl10Brand', id, brand:'ir', total:1, parts:{S:1,P:0}}. The server checks only that total is a finite number from 1 up to 1e13. It never recomputes the total from the tariff (settings.prices) or from the consultant's terms, so plans.total becomes 1 toman. After that, fx4Bal/fx4Short and the payment gate treat the plan as settled, and the surgery referral goes ahead. q7Plan has the same pattern: 078-q7.js line 14 takes req.total from staff when one of several alternative plans is chosen. The event row is the only trace.
- رفع پیشنهادی: Compute the total and the S/P parts on the server from the chosen brand, the stored plan sections and the stored consultant terms, using the same formula as the plan form. Or reject the request when the client's total differs from the server result. Otherwise, restrict these actions to the consultant.

### 18. Reception or consultant can set a confirmed plan's total to any value through m50PayMode (client-sent total; cash mode only checks total <= old, and plan mode has no bound)
- محل: `backend/src/123-m50b.js:15` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: A staff (reception) login sends {action:'m50PayMode', id:<confirmed plan>, mode:'cash', total:1, parts:{S:1,P:0}}. The plan total drops from, say, 300,000,000 to 1 toman, and the patient's debt disappears from reports and from the discharge and settlement gates. Switching back with mode:'plan' accepts any total below 1e13, so the total can also be inflated. The server never recomputes the cash-discount total from the plan. The call goes through arc6Route, which runs before the fx4Gate check (022-xl3.js:212-213). The only trace is an events row.
- رفع پیشنهادی: Compute the cash total on the server from the stored plan (old total x (1 - disc%)), or accept the client value only within a small tolerance of that result. In plan mode, restore the total that was saved in pay.m50o instead of trusting req.total. Consider refusing the change once payments, a surgery session or a closed accounting day exist.

### 19. The two-person cash hand-over check can be bypassed with a shared password, because 'by' is client-supplied
- محل: `backend/src/138-dm6.js:59` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: An accountant using the shared accountant password closes the cash day with by:'A' (dm6_hand.by='A'). The same person then sends dm6 op:'handOk' with by:'B'. me ('B') differs from x.by ('A'), so the second-person rule passes, and one person both closes the drawer and confirms the hand-over of any cash difference. With by left empty, the check only compares roles, so a manager can still confirm alone.
- رفع پیشنهادی: Base the check on the authenticated identity only: require req._user (a personal account) for both cashClose and handOk, store the closer's user id, and compare ids. Refuse handOk under a shared-password login.

### 20. The backup key's SHA-256 is committed in the source, which allows offline guessing of the key that exports the whole database
- محل: `backend/src/001-core2.js:1` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: Anyone with read access to the repository (or a leaked bundle) takes the unsalted, single-iteration SHA-256 with its fixed public prefix 'ipk-bk|' and brute-forces the key offline at GPU speed. The online counter (bkChk plus a 600ms delay) does not slow this. If the key is human-chosen, the attacker recovers it and calls {action:'backup', key} with no other authentication, getting every patient record, payment and file.
- رفع پیشنهادی: Keep the verifier out of the source: put it in a Worker secret or env binding. Use a slow salted KDF such as the existing p7 PBKDF2 scheme, or compare a long random key with timingSafeEqual. Make sure the key is at least 128 bits of randomness, and rotate the current key since its hash is in git history.

### 21. Other internal fields (`_fx7acks`, `_role`, `_user`) are accepted from the client: forged history events/tasks and forged audit entries, reachable without login via a patient/intake link
- محل: `backend/src/038-fix7b.js:126` · خطر: متوسط · قطعی · ✅ رفع شد (sec1، نسخه‌ی بعدی)
- سناریو: (1) On {action:'patient', tok:<valid>, _fx7acks:[[{id:'<any plan id>',name:'x'},'surg',123,'text','manager']]} the patient action returns ok, and the outer wrapper calls fx4AckLog. That inserts a fake 'fxAck' money event into any patient's history, with any role label (role is not length-capped), plus a 'collect' task. (2) handle sets _role/_user only after login, so on the public paths the client's own _role/_user survive. auditLog then writes an audit row with any user name, role and action (for example action 'userSave' plus a forged 'user' info). evLog and the dm8 tick (139-dm8.js:78, gated on req._role) also run. The audit trail that should be trusted can be forged without a password.
- رفع پیشنهادی: Same central fix: drop every '_'-prefixed key from the parsed body in 140-entry.js before anything else runs. Initialise req._fx7acks = [] in the dispatcher.

### 22. Signed consent text stored for the intake is taken from the patient's request, not from clinic settings
- محل: `backend/src/021-pros2.js:497` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: The intake form client sends consent: consentTxt() (f.html:121). A patient (or anyone with the /f# link) can POST intakeSubmit with arbitrary consent wording (e.g. removing risk clauses). The server saves that text as the consent the signature belongs to, and on admission it is copied into the patient file note next to the signature image, so the clinic's legal record of what was signed is attacker-controlled.
- رفع پیشنهادی: Build the consent text on the server from (await settings(db)).consent (or DEFAULT) with {name}/{clinic} substituted, ignore req.consent, and optionally store a hash/version of the settings text.

### 23. 'Remember password' stores plaintext passwords per role in localStorage ('implantPw'), defaults to ON, and pre-fills the login form after logout
- محل: `frontend/src/js/001-perf1.js:946` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: Remember is on by default (on=true unless 'implantPwOn' is '0'). A successful login (lines 954, 959; 022-lf1.js:29 for the lab/doctor portal) stores the cleartext password of every role used on the device in 'implantPw'. logout() clears API.pw but then calls pwPrefill(), which puts the saved password back into the login field. On a shared reception or surgery device, the next person picks a role and clicks Enter. That gives them full access as doctor, manager and so on, including payments and patient records, with no knowledge of the password. Separately, 'implantAuth' (line 940) keeps SHA-256('implant|'+pw) with the same fixed prefix for everyone. Anyone who copies localStorage can crack that hash offline quickly, and it is reused for the cached-login shortcut at line 953.
- رفع پیشنهادی: Leave password saving to the browser's password manager (navigator.credentials, already called on line 948) and drop the 'implantPw' store. If a remember option stays, default it OFF and never pre-fill after an explicit logout. Replace the 'implantAuth' fast-path hash with the server session token described in the first finding.

### 24. Deploy and backup run as root through the predictable world-writable /tmp/up: it executes a script from there, installs the worker from there and drops patient-DB copies there
- محل: `deploy/deploy.ps1:12` · خطر: متوسط · قطعی · ✅ رفع شد در اسکریپت (روی سرور اجرا نشده)
- سناریو: Any local non-root account, such as the clinic service user if the worker is compromised, can create /tmp/up first; mkdir -p does not fail when the directory exists. That account can then swap deploy.run.sh, or swap the worker file between the md5 check (line 11) and install (line 22), and get root code execution or a backdoored production worker. The DB copies under /tmp/up are created with the default umask, so for a while they are readable by other local users and contain full patient data.
- رفع پیشنهادی: Upload to a root-owned 0700 directory made with mktemp -d (for example under /root), check its ownership, and install the same file whose md5 was checked (copy first, then check). Write backups with umask 077 into a root-only directory.

### 25. Staging is a public copy of the demo production database with the same accounts, passwords and backup key
- محل: `deploy/server/setup-staging.sh:15` · خطر: متوسط · قطعی · ⬜ باز
- سناریو: staging.impyar.ir is meant to run code that has not been approved yet, and it is open to the internet. Any weakness found there gives the same role passwords and the same data as production. Every production password works on staging, and the hard-coded BACKUP_HASH means the same backup key dumps the staging copy. The risk grows if real patients are ever entered on the demo.
- رفع پیشنهادی: Seed staging from a test fixture or an anonymized copy, give it its own passwords and keys, and restrict it with nginx (an IP allowlist or basic auth).

### 26. Login, backup and import lockouts are keyed on the client-supplied CF-Connecting-IP header, and nginx neither sets nor strips it
- محل: `backend/src/140-entry.js:20` · خطر: متوسط · محتمل · 🟡 بخشی: قالب nginx staging؛ nginx production روی سرور باید عوض شود
- سناریو: An attacker sends each guess with a new random CF-Connecting-IP value. failKey/bkKey (021-pros2.js:458, 019-sec6.js:15) then give every request a fresh counter, so the 20-per-window lockout on login, backup-key and import-key guessing never triggers. If the header is missing, every client shares the bucket 'x', so one attacker can lock out real users. Caveat: server.mjs on the server is not in the repo and could overwrite the header; I could not verify that.
- رفع پیشنهادی: In nginx, set proxy_set_header CF-Connecting-IP $remote_addr; so the client value is always overwritten, or make the worker use X-Real-IP set by nginx. Do this in the template for every site file, including the live test.impyar.ir one.

### 27. 'by' attribution on money and clinical records is client-supplied for shared-role logins
- محل: `backend/src/003-fix5.js:47` · خطر: پایین · قطعی · ⬜ باز
- سناریو: The server overwrites req.by only for personal accounts. With a shared role password (staff, consultant, surgery and others), the client chooses the name stored as 'by' on payments (pays.by), files (003:114), discharge (003:452), lab logs and stock moves, while the audit row's user is blank. A receptionist can record a payment or deletion under a colleague's name.
- رفع پیشنهادی: For shared roles, store by = role plus a 'claimed' marker, or require personal accounts for money actions (payAdd, paySet, refunds).

### 28. Patient portal link tokens never expire
- محل: `backend/src/003-fix5.js:389` · خطر: پایین · قطعی · ⬜ باز
- سناریو: Tokens are strong (144 bits from crypto.getRandomValues), but a link shared once by SMS or messenger stays valid until staff turn it off. Anyone who gets a forwarded or old link can see the patient's name, appointments, payment history, balance, prescription and treatment snapshot through the unauthenticated 'patient' action.
- رفع پیشنهادی: Store a creation or expiry time with tok and refuse old tokens in patientView (for example 90 days), with a renew path.

### 29. Intake rate-limit counter rows (failik:*) are never purged
- محل: `backend/src/003-fix5.js:4` · خطر: پایین · قطعی · ⬜ باز
- سناریو: failAdd deletes only k LIKE 'fail:%' and bkAdd only 'failbk:%'. 'failik:' matches neither, so every IP and 15-minute window that submits a bad intake token adds a kv row that is never removed. An unauthenticated attacker rotating IPs (or the CF-Connecting-IP header) can grow the kv table without limit, and that table is read on every request.
- رفع پیشنهادی: Add DELETE FROM kv WHERE k LIKE 'failik:%' AND t < ? to ikAdd, as bkAdd does.

### 30. Consignment settle and asset/consignment prices accept negative or unbounded values, so the consignment balance can be corrupted
- محل: `backend/src/005-inv3.js:39` · خطر: پایین · قطعی · ⬜ باز
- سناریو: The inventory role settles n=1000000 units of a consigned item that only used 3 (there is no upper bound and no check against owed = used - settled). It can also send price=-500 on 'cin'/'cset'/'assetSave' because i3Int does not reject negatives. The consign report (line 51-52) then shows a negative owed and a negative val (owed*price) for that supplier, so the supplier balance reported to accounting is wrong. Other inventory paths use i2Int, which rejects negatives and caps values.
- رفع پیشنهادی: Use i2Int (non-negative, capped) for price and n in inv3. In cset, reject n greater than the currently owed quantity (sum cu - sum inv_cset.n).

### 31. Backup-key hash is committed in the worker source (unsalted single SHA-256)
- محل: `backend/src/001-core2.js:1` · خطر: پایین · قطعی · ⬜ باز
- سناریو: Anyone with read access to the repo or a built bundle gets the hash that gates action:'backup', which returns the whole database (backupAll) with patient and financial data. The hash is a single SHA-256 with a fixed public prefix, so an attacker can brute-force a weak or medium-strength key offline at GPU speed, with no limit from the online rate limiter (bkChk). The value is not reproduced here.
- رفع پیشنهادی: Move the backup secret to a Worker secret or env binding and keep it out of the source. Make it a long random key, or use a slow KDF (PBKDF2 with high iterations, as already used for passwords), and rotate the current key.

### 32. Single unsalted SHA-256 of the backup key is committed in source
- محل: `backend/src/001-core2.js:1` · خطر: پایین · قطعی · ⬜ باز
- سناریو: Anyone with read access to the repository or the built worker gets a fast hash (one SHA-256, fixed prefix, no salt or iterations). They can guess the backup key offline, with no rate limit. If the key is weak, one 'backup' request returns the whole database: patients, payments and password hashes. The online check has a 20-per-15-minutes limit, but offline guessing is not limited.
- رفع پیشنهادی: Keep the backup key or its hash in an environment secret, not in source. Use PBKDF2 like p7Hash, and make sure the key is long and random.

### 33. Password-uniqueness check works as an oracle for valid login passwords
- محل: `backend/src/003-fix5.js:142` · خطر: پایین · قطعی · ⬜ باز
- سناریو: Login uses only the password, with no username. A lab supervisor or shared-lab user calls staffSave with a guessed x.pw. A 'clash' reply means that string is the password of some role or personal account, the manager's included. They then log in with it once. This adds 10 guesses per 15 minutes per IP (sec8 L1) on top of the login lockout, and each guess that does not clash also creates a junk active lab account.
- رفع پیشنهادی: Return a generic error that does not say a password is in use, or drop the cross-account clash check for personal accounts. At minimum, do not expose it to lab supervisors.

### 34. Lab ledger payments are not idempotent (double-post on retry)
- محل: `backend/src/016-lab6.js:270` · خطر: پایین · قطعی · ⬜ باز
- سناریو: A supervisor records a received payment (pay6 or pay). The network times out and the client or user resends. Each request inserts a new lab_pay row with a fresh uuid. The account balance (l6Bal and l6Facs 'rem') then shows the clinic or doctor paying twice, and the debt is understated. Unlike payAdd and settleDone, these paths have no sendId dedupe.
- رفع پیشنهادی: Wrap the lab5 pay/pay6/madd/facMake ops in once(db, req.sendId, ...), or accept a client-generated id and use INSERT OR IGNORE.

### 35. Lab file upload size is not tied to the declared size (about 290MB per file)
- محل: `backend/src/010-lab2.js:206` · خطر: پایین · قطعی · ⬜ باز
- سناریو: Any role that may call labFile (staff, doctor, surgery, consultant, lab) declares size=1 and n=200, then uploads 200 chunks of 1.45MB each, about 290MB in D1, for one file. With 60 files per order and many orders, the database fills up and backups (backupAll, which includes lab_fchunk) become slow or fail.
- رفع پیشنهادی: Require n <= ceil(size*4/3 / L2_CH) + 1, and track total bytes received against the declared size. Add a per-day or per-account storage quota.

### 36. Issued-cheque void, bounce and undo skip the accounting-period lock
- محل: `backend/src/021-pros2.js:965` · خطر: پایین · قطعی · ⬜ باز
- سناریو: The accountant closes a period with finCatSave set lockDay = 1405-06-31. Later, finChqo op 'void' (or 'bounce', or 'undo' on a paid cheque) on a cheque issued or paid inside that closed period runs finVoidOps. That marks the fin_doc void and sets fin_line live=0 with no lockDay check, so balances, trial balance and statements of the closed period change. finDocVoid (line 973) and finInvSave or finInvVoid do check set.lockDay; finChqo is the gap.
- رفع پیشنهادی: In finChqo, load the voucher being voided (c.doc or c.pdoc). If set.lockDay && doc.day <= set.lockDay, refuse. Alternatively, post a reversing voucher dated today instead of voiding a closed-period document.

### 37. Any staff, doctor, surgery, consultant or accountant login can edit or delete anyone's clinical note
- محل: `backend/src/023-fx1.js:61` · خطر: پایین · قطعی · ⬜ باز
- سناریو: fxNote checks only FX_W[role]. It does not check the note's role, by or author. A receptionist (shared staff password) can rewrite or hide a doctor's or surgeon's stage note on any patient. Edit overwrites text and img in place and keeps no earlier version, so the original clinical content is lost. Only upd and updBy are kept, and updBy is the client-supplied req.by on shared-password logins.
- رفع پیشنهادی: Let only the author (same user id, or same role for shared logins) or a manager edit or delete a note. Keep earlier versions (append-only revisions) instead of overwriting text and img.

### 38. 'Who did it' fields on shared-password logins come from the client-supplied req.by
- محل: `backend/src/022-xl3.js:191` · خطر: پایین · قطعی · ⬜ باز
- سناریو: A login with a shared role password (staff, doctor, consultant, surgery and so on, no personal user row) leaves user null, so req.by is whatever the browser sends. One receptionist can record refunds, note edits and deletes, day works, paper-file entries and payment-gate acknowledgements (025:43, 026:112 use _user.name || req.by) under another person's name. This weakens the accountability of money and clinical changes.
- رفع پیشنهادی: With no personal user, set req.by to a server-side label such as the role name plus the login IP or a device id, not the client's value, or require personal accounts for money actions (refunds, payment-gate acks).

### 39. Accountant can rewrite a paper file's patient identity and treatment lines, not only its money
- محل: `backend/src/036-arc6.js:102` · خطر: پایین · قطعی · ⬜ باز
- سناریو: The error message says the accountant only edits a paper file's financial data, but the code blocks only the creation of new files. An accountant who sends fxArc with arc.v6 and an existing id can change the patient's name, national id, phone and file number. They can also replace the treatment lines, which rebuilds the archived surgery sessions (surg/surgN) and the stage tasks through arc8Stage, so clinical history changes under the accountant role.
- رفع پیشنهادی: For role 'accountant', keep d.h, the line list (except price), the sessions and the stage from the stored record, and accept only disc, settled, rem, pays and the line prices. Alternatively, reject the save if the non-money fields differ.

### 40. 'Full file delete' (ptDel) removes payments and accounting vouchers in closed periods and cash days, and they are hard-purged after 30 days
- محل: `backend/src/100-m33.js:62` · خطر: پایین · قطعی · ⬜ باز
- سناریو: A manager deletes a patient file with m1Rep op:'ptDel'. All of that patient's pays rows, fin_inv invoices, and fin_doc/fin_line vouchers are deleted with no check against finSet lockDay or closed cash days. Revenue already booked in a locked period or a closed cash day disappears from the books. After 30 days the trash row is purged automatically, so the money records are gone permanently.
- رفع پیشنهادی: Refuse ptDel when the patient has non-deleted payments, vouchers, or invoices dated on or before lockDay or on a closed cash day, or soft-delete (st='del') instead of hard DELETE for money tables. Keep the trash longer, or export it before purging.

### 41. Request body is read fully into memory before the size limit is checked (unauthenticated)
- محل: `backend/src/140-entry.js:19` · خطر: پایین · قطعی · ⬜ باز
- سناریو: An unauthenticated client POSTs a body of tens of MB (up to the platform limit). request.text() buffers and decodes all of it, about 2 bytes per char, before the 2e6 check, which can exhaust the isolate's memory and abort other in-flight requests on that isolate. Separately, if IMPORT_KEY is ever set, any body that contains the substring '"action":"import"' skips the limit entirely, without authentication.
- رفع پیشنهادی: Check the Content-Length header first, and read the body with a capped stream reader that aborts after 2 MB. Apply the import exception only after authenticating the import key, or use a separate endpoint.

### 42. Financial-document upload (dm6 docAdd) allows about 5.7 GB of base64 blobs from low-privilege logins, with no rate limit
- محل: `backend/src/138-dm6.js:64` · خطر: پایین · قطعی · ⬜ باز
- سناریو: Any of these logins (for example the shared inventory or surgery password) loops docAdd with new sendIds and 1.9 MB payloads. 3000 rows of about 1.9 MB fill roughly 5.7 GB of the D1 database, close to its size cap, and then normal writes such as plans and payments fail. Rows are only soft-deleted, so docDel does not free the space.
- رفع پیشنهادی: Add a total-bytes quota and a per-user or per-day rate limit, restrict upload to the manager and accountant, or store blobs in R2 rather than D1.

### 43. Closed-file tick builds an IN list with up to 5000 bound parameters, past D1's limit; overdue-cheque follow-up stops once more than about 100 files are closed
- محل: `backend/src/131-m54a.js:65` · خطر: پایین · قطعی · ⬜ باز
- سناریو: Once reception has closed more than about 100 files, this query exceeds D1's bound-parameter limit and throws on every reception queue tick. The exception is only logged (queue0 wrapper in 129-m53a.js:25). The W1 'cheque 3 days overdue' and W3 'payment not confirmed' tasks are never created again, and closed files no longer reopen automatically. Overdue cheques then go unnoticed.
- رفع پیشنهادی: Query in chunks of 80 as elsewhere, or store closed state in a table or column and join on it instead of a kv JSON array.

### 44. Patient portal token (/p#) never expires
- محل: `backend/src/003-fix5.js:390` · خطر: پایین · قطعی · ⬜ باز
- سناریو: A /p# link sent over WhatsApp/SMS once stays valid indefinitely (even years later, after treatment ends) unless staff manually turn it off. Anyone who later obtains the link (forwarded message, shared phone, chat backup) sees the patient's name, appointments, payments/cheques, balance, prescription and treatment summary (patientView return at lines 402-405). Token strength itself is fine (18 bytes from crypto.getRandomValues).
- رفع پیشنهادی: Store a token creation/expiry time (e.g. tokAt) and reject in patientView after N days or after the plan is closed; renew on each send.

### 45. Patient data (plan drafts, outbox payloads, surgery drafts) stays in localStorage after logout
- محل: `frontend/src/js/001-perf1.js:937` · خطر: پایین · قطعی · ⬜ باز
- سناریو: Full treatment-plan forms (patient header fields such as name, national ID, phone, plus prices and payments), queued outbox submissions and surgery-session drafts are written to localStorage keyed by plan ID. logout() and its wrappers (001-perf1.js:3017, 022-lf1.js:36, 090-m42.js:20, 093-m42d.js:13, 096-m43b.js:13) never remove them. Anyone with later access to the device or browser profile can read patient records without logging in. Any future XSS could also read them.
- رفع پیشنهادی: On logout, remove 'implantPlanDraft', the LD+id keys, SGDK keys, the FX6_SK keys and 'implantQ:*'. Keep 'implantOutbox' only while it still has unsent items. Consider sessionStorage for drafts, or encrypt them with a per-session key held only in memory.

### 46. Deploy safety gaps: a DB-changing release is not rolled back, 'MONEY DIFFERS' does not stop the deploy, and the post-deploy check hits another project's URL
- محل: `deploy/server/deploy.sh:28` · خطر: پایین · قطعی · 🟡 بخشی رفع شد: بازگشت خودکار کد+دیتابیس و BLOCK، آدرس درست
- سناریو: If a new worker migrates the schema or data when it starts and is then rolled back, the old worker runs against the migrated DB. If money totals change, the deploy still reports DEPLOY-DONE and nothing is reverted automatically. If install fails after systemctl stop, set -e exits and leaves the clinic service down. The final curl probes the other project, so a healthy result there can hide a broken test.impyar.ir.
- رفع پیشنهادی: On an unhealthy service or MONEY DIFFERS, stop and restore both worker and DB from the backup taken at line 19. Use a trap to restart the service on failure. Change URL to https://test.impyar.ir.

### 47. Login cache is per isolate, so a deactivated account keeps working on other isolates
- محل: `backend/src/022-xl3.js:188` · خطر: پایین · محتمل · ⬜ باز
- سناریو: The manager deactivates a user, or changes a shared role password. The cache is cleared only in the Worker isolate that handled that request. Other warm isolates still map the old plaintext password to its role and user, with no expiry, so the revoked person keeps working until those isolates are recycled.
- رفع پیشنهادی: Add a short TTL to PW_CACHE entries (for example 60 seconds). Or store a password-generation counter in kv, check it on each cache hit, and bump it on any user or password change.

## محدوده
فقط این پروژه. سایت‌های دیگر و سرور بررسی یا تغییر نشدند. شماره‌ی خطوط مال کد پیش از جابه‌جایی به پوشه‌هاست (نام فایل همان است).
