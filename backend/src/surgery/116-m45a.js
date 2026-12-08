/* ---------- m45a (owner, 2026-11-17): surgery day — (1) the session keeps the suture kind (ses.sut: no / abs / non); (2) a «سرجیکال گاید» row of
   «سایر درمان‌ها» without an amount (the surgery tablet does not know the tariffs) gets the manager's tariff × jaws, added to the session cost;
   (3) a finished surgery whose cost is far from the plan (more than 30% and more than 5,000,000) leaves a line in the patient's history. ---------- */
const M45_GD = 'سرجیکال گاید';
