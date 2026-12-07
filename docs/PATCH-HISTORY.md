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
