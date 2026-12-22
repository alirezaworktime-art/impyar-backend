/* ---- ux5: amounts and dates written for people (Persian digits, separators, Jalali) ---- */
const formatPersianNumber = n => { const v = Math.round(Number(n) || 0); try { return v.toLocaleString('fa-IR'); } catch (e) { return String(v); } };
const formatJalaliDayOrText = d => { try { return isDay(d) ? formatJalaliDay(d) : String(d || ''); } catch (e) { return String(d || ''); } };
