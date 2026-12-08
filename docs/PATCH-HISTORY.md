# Patch history — comments of patch files removed when their layers were folded into the base definitions

## archive/066-nt2.js

/* ---- nt2: notes with date, writer and recipients — paper-file notes (data.arc.msgs: day + by typed by hand, recipients) and stage notes (fx_note: date automatic, writer + recipients by hand) ---- */

## lab/071-lf2.js

/* ---- lf2 (owner, 2026-11-09): «تعامل لابراتوار و پزشک» — each tooth of a new case is an abutment or a pontic (data.pt {tooth: 'a'|'p'});
   the lab's root cause «سایر» needs the cause typed (entry.causeTxt, case.causeTxt) ---- */

## archive/072-arc15.js

/* ---- arc15 (owner, 2026-11-09): «مراحل پروتز» notes up to 1000 characters (other lines keep 200) ---- */

## archive/101-m34.js

/* ---- m34 (owner, 2026-11-16): paper files — «پایه ایمپلنت» lines keep grp (the tabs «جدید / کاشت مجدد اول / دوم» of one session) ---- */

## lab/065-up2.js

/* ---- up2: intraoral scans kept in the patient file (lab_file rows with lab='' + plan), listed, attached to a lab order without a new upload ---- */

## prosthesis/119-m47a.js

/* ---------- m47a (owner, 2026-11-17): prosthesis session — «ارسال کار برای لابراتوار» opens the work order with no mandatory field.
   The page marks such an order with order.m47 = 1. For that order: the sheet fields (implant / type / material), the teeth and the base-pontic map are not required,
   a missing «ساخت برای» becomes the first step that fits the patient's route, missing teeth come from the teeth of the session, a missing date = 10 days (labNew).
   Route rules (f7cForErr: paused, All-on-X temporary first, impression first) stay. Other order paths (reception, the lab's own order) are unchanged. ---------- */

## surgery/106-m38.js

/* ---------- m38 (owner, 2026-11-17): a surgery appointment marked «نیامد» / «لغو» while its patient still waits in the surgery cartable (referred, no
   session recorded) takes the patient back to booking, exactly like «امروز جراحی نشد». Only for the appointment(s) that this referral itself closed. ---------- */
(step2 batch 6: its only code, the apptSet0 wrapper, was folded into apptSet0 in core/003-fix5.js)

## manager/061-pf1.js

/* ---- pf1 (owner, 2026-11-06): speed for 10,000 files without changing results —
   (1) the file-number check uses its index (SQLite does not pick the partial JSON index by itself: 220 ms → 0 ms);
   (2) the manager dashboard gets compact data: payments summed per day, only waiting cheques that are late (plus one total),
   only open lab orders, plan rows as arrays with a string table; appointments / tasks (unused by the dashboard) are dropped.
   The client rebuilds the old shape, so the dashboard code and its numbers stay exactly the same. ---- */
(step2 batch 7: its only code, the stats replacement, became the body of stats in core/003-fix5.js)

## manager/121-m49a.js

/* ---------- m49a (owner, 2026-11-18): manager report «ایمپلنت‌های مصرفی» — each row carries the file id and the kind of the fixture
   (rs: new = placed, redo = re-implant, fail = early failure), read from the surgery session of that tooth (plans.surg; paper files have sessions too).
   The second fixture placed in the same session after an early failure counts as placed. ---------- */
(step2 batch 7: its only code, the m1Rep wrapper, was folded into m1Rep in finance/084-m5.js)

## tasks/130-m53b.js

/* ---------- m53b (owner, 2026-11-18): tidy-up of m53a after the second audit:
   the «nodis» task also closes by itself 60 days after the last surgery day (when no cost difference is open) — nobody discharges that late;
   «pweek» (call one week after delivery) closes when it is 30 days overdue, like «numb» and «week». ---------- */
(step2 batch 7: its only code, the m53Tick wrapper, was folded into m53Tick in tasks/129-m53a.js)

## surgery/099-m31.js

/* ---- m31 (owner, 2026-11-16, before the surgery part goes live): «سایر درمان‌ها» of a surgery session — session.oth = [{ t: name, amt: toman }] (max 20 rows); the page adds the
   amounts to the «actual» cost of the surgery. («فیل اولیه» needs no server change: it is the existing implant reason rs:'fail'.) ---- */
(step2 batch 8: its only code, the m31 wrapper of surgSave, was folded into surgSave in surgery/007-pa5.js)

## surgery/111-m42e.js

/* ---------- m42e (surgery-day audit, item 3; 2026-11-17): the time of a surgery session came from the tablet clock, so a tablet with a wrong date put
   the session, its invoice and its accounting voucher on a wrong day. A session time in the future (more than 10 minutes) or older than 7 days is
   replaced by the server time; the tablet's value is kept in «clk». Sessions waiting in the tablet's offline queue (hours, a few days) keep their time. ---------- */
(step2 batch 8: its only code, the m42e wrapper of surgSave, was folded into surgSave in surgery/007-pa5.js)

## surgery/118-m46c.js

/* ---------- m46c (owner, 2026-11-17): «سایر خدمات» of a surgery session — beside name and amount (session.oth, m31) every row can carry teeth, a count
   and the doctor who did it: session.othx = [{ teeth, n, doc }], row i of othx belongs to row i of oth. ---------- */
(step2 batch 8: its only code, the m46c wrapper of surgSave, was folded into surgSave in surgery/007-pa5.js)

## finance/104-m35.js

/* ---- m35: the manager edits every tariff — the accounting services and doctor tariffs too (finCatSave; other accounting writes stay with the accountant) ---- */
(step2 batch 9: its only code, the m35 wrapper of finHandle, was folded into finHandle in core/022-xl3.js)

## reception/056-pl9.js

/* ---- pl9: reception sees who still owes the surgery part (deposit only) on the booking list and the surgery appointment ---- */
(step2 batch 9: its only code, a wrapper of queue0, was folded into queue0 in core/001-core2.js)

## reception/085-m10.js

/* ---- m10 (owner, 2026-11-11): reception sees what is left of the prosthesis part on try-in / delivery appointments ---- */
(step2 batch 9: its only code, a wrapper of queue0, was folded into queue0 in core/001-core2.js)

## consultant/087-m12.js

/* ---- m12 (owner, 2026-11-11): cheques saved with a total different from what was left are marked «(مغایرت)»; the patient card shows it until the file is settled ---- */
(step2 batch 9: its only code, a wrapper of queue0, was folded into queue0 in core/001-core2.js)

## consultant/132-m54b.js

/* ---------- m54b (owner, 2026-11-18): patients whose surgery cost difference waits for settlement belong to reception's cartable, not the consultant's:
   the consultant's queue no longer carries them (unless the patient is in the consultant's own queue for a plan). Reception already has the list
   «تسویه‌ی اختلاف جراحی» and the full settlement form (m50a). ---------- */
(step2 batch 9: its only code, a wrapper of queue0, was folded into queue0 in core/001-core2.js)

## archive/133-m54c.js

/* ---------- m54c (owner, 2026-11-18): the extra fields of m54a are not needed: m54Pat «set» and m54Surg are refused, and «get» gives only the
   closed state of the file (kv m54p: / m54s: are no longer read or written). Closing a file (m54Close) stays. ---------- */
(step2 batch 9: its only code, the m54c wrapper of arc6Route, was folded into arc6Route (arc6RouteCore) in archive/036-arc6.js)

## finance/041-r12.js

/* ---- R12 + B3: an earlier-dated payment of a normal patient is cash/POS money of that day (not 3103); a closed day is the accountant's ---- */
(step2 batch 10: its only code, the R12 wrapper of arc6PastPay, was folded into arc6PastPay in archive/036-arc6.js; the arc6 base is now arc6PastPayPaper)

## archive/042-m1.js

/* ---- M1 + B1: the implied earlier payment of a paper file is fixed from the payments made before the file was entered;
   payments made later lower the debt (a settled file then shows a credit) ---- */
(step2 batch 10: its code was the M1 replacement of arc6Sync (superseded by m41b; folded into arc6Sync in archive/036-arc6.js) and the fix7d M7 amount-check wrapper of arc6Save (folded into arc6SaveBase in archive/083-m2.js))

## finance/045-w2.js

/* ---- W2: deleting / bouncing a payment that a refund relies on: warn, then cancel the open refund by the same amount ---- */
(step2 batch 11: its only code was the W2 wrapper of fx4PaySet; folded into fx4PaySet in finance/026-fx4.js, the old body kept as fx4PaySetCore)

## finance/047-m5.js

/* ---- M5: the doctors' discount is shared only over lines with a doctor share; the remainder goes to the last of those ---- */
/* step2 batch 11: the M5 cache reset of fx4InvVoid was folded into finance/026-fx4.js */
(step2 batch 12: its only code was the M5 wrappers of finInvCalc (doctor discount spread), finInvSave (fix7d amount / closed-day / card checks, payment mapping, cache reset, transfer fix) and finInvVoid (cache reset); folded into finance/021-pros2.js — finInvSave and finInvVoid keep the old bodies as finInvSaveCore / finInvVoidCore)

## finance/049-m7.js

/* ---- M7 for the cash box and expenses; B4: «سایر کلینیک‌ها» cheque status must be one of the three ---- */
/* oc: the B4 cheque-status check was folded into other-clinics/032-oc1.js */
(step2 batch 12: its only code was the M7 amount checks of cashClose and expAdd; folded into finance/021-pros2.js)

## finance/044-w2.js

/* ---- W2: a refund is paid only from money the patient still has with the clinic; closed day (M2) ---- */
/* step2 batch 11: the W2 amount check of fx4Refund was folded into finance/026-fx4.js */

## finance/086-m11.js

/* ---- m11 (owner, 2026-11-11): pontics on the surgery day are the surgeon's (never split to assistants) and get a «پوینتیک» line on the visit bill ---- */

## other-clinics/090-m19.js

/* ---- m19 (owner, 2026-11-12) «سایر کلینیک‌ها» plan: what the doctor marks is no longer dropped on save — the «رضایت‌نامه» card, options with a long name (key cut at 12 letters), the implant «موارد خاص» rows and the All on X long-type description ---- */

## lab/094-m25.js

/* ---- m25 (owner, 2026-11-13): lab cartable like the lab's own site (Hani), order lists: (1) «مرجوع سفارش» — a sent / delivered order is marked as returned by the doctor, free or with a cost paid by the account or by the lab; (2) «سفارشات تجدیدشده» as Hani's table: one row per renewal with its date and who renewed it ---- */

## lab/091-m20.js

/* ---- m20 (owner, 2026-11-12) «تعامل لابراتوار و پزشک»: (1) the lab can also open a case — an issue it has with the doctor's work (data.from = 'lab', starts at «منتظر پاسخ پزشک», its own list of issue kinds LF_L.labIssues); (2) a third login, user «Nazer» (role lfnazer, «ناظر»): sees every case and the report, changes nothing. Until the manager sets its password, the observer's password is the first password of user «doctor» of this section (no new secret in the code). ---- */
/* p7Login: the observer login folded into security/020-sec7a.js */
/* members batch 2: LF_L.labIssues, LF_NAME.lfnazer and P7_KV lfnazer were folded into lab/067-lf1.js and security/020-sec7a.js */

## archive/068-arc11.js

/* ---- arc11 (owner, 2026-11-09): paper files — «جراحی GBR*» (gbr4, GBR tariff, count) and «ایمپلنت مجدد» (reimp: teeth + brand/size, price typed by the clinic;
   in the surgery sessions built from the file it is an implant with rs='redo'; it is not a new implant unit) ---- */

## archive/070-arc14.js

/* ---- arc14 (owner, 2026-11-09): «مراحل پروتز» — new step crimpr «قالب‌گیری روکش دندانی» (teeth + redo like impr) ---- */

## archive/097-m29.js

/* ---- m29 (owner, 2026-11-14): paper files («پرونده‌ی جا مانده») — (1) treatment «فیلد شدن ایمپلنت» (kind 'ifail': date, doctor, teeth, free) with «کاشت مجدد N ماه بعد»:
   a reception task (book / reimp) on that date; (2) sub-stages «معاینه» and «پیگیری» as the patient's next step: a dated reception task (aexam / afup), the main
   treatment stage (plans.pros) is not touched; stored as data.arc.sub ---- */
/* m29Tooth, M29_SUB and the a6Lines / arc6Save layers: folded into archive/083-m2.js (a6Lines, arc6SaveM29) */

## lab/098-m30.js

/* ---- m30 (owner, 2026-11-14, test of the published version): (1) a «فیلد شدن ایمپلنت» line is not a service of the fee table — it no longer shows in the doctors' work report as an
   unmatched service; (2) a department with «ارسال برای تست»: when a finished step is opened again, a NEW «ارسال جهت تست» is needed before it can be completed (labs.data.reop[<step>] = time of the reopening) ---- */
/* members batch 3: m29's M1_ARC.ifail (deleted again here) is no longer added: M1_ARC in finance/082-m1.js never has ifail; ARC6_K.ifail is in archive/036-arc6.js */

## security/051-ux6.js

/* ---- ux6 (owner, 2026-11-04): consultant has no cash box (cashDay: manager + accountant, cashClose: accountant — the manager's rights unchanged);
   the plan doctor no longer sends to surgery (toSurgery out of DOC_ACTIONS); client-side removals are in the page (marker «ux6:»). ---- */

## archive/073-arc16.js

/* ---- arc16 (owner, 2026-11-09): re-implant sessions (imp.ri 1/2) keep the typed tariff (per implant, default 0); only a «مجدد» prosthesis step is free ---- */

## surgery/117-m45b.js

/* ---------- m45b (owner, 2026-11-17): discharge has no 60-day limit any more (four places above were changed in place); pr2InDis keeps day 60 so
   prosthesis rows of a never-discharged patient still appear after two months. ---------- */

/* m46a: page only — the referral uses the existing toSurgery action and its checks */

/* m46b: page only */

## plan/120-m48a.js

/* ---------- m48a (owner, 2026-11-18): page only — money separators, general-dentist consult flag, larger «درمان‌های انتخاب نشده», comments in the PDFs, «نتیجه‌ی مشاوره» asked again after an error. No server change. ---------- */

## surgery/124-m50c.js

/* ---------- m50c (owner, 2026-11-18): page only — «فیل اولیه» moved to the end of the treatment row of the surgery sheet. No server change. ---------- */

## surgery/125-m50d.js

/* ---------- m50d (owner, 2026-11-18): page only — surgery day defaults («آخرین جلسه» ticked, «چک بی‌حسی» unticked). No server change. ---------- */

## surgery/126-m50e.js

/* ---------- m50e (owner, 2026-11-18): page only — the implant window of the surgery day keeps the last brand picked. No server change. ---------- */

## plan/134-m55a.js

/* ---------- m55a: page only (the plan price is computed in the page) ---------- */

