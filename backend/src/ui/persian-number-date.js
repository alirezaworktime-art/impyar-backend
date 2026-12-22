/* ---- ux5: amounts and dates written for people (Persian digits, separators, Jalali) ---- */
const ux2N = n => { const v = Math.round(Number(n) || 0); try { return v.toLocaleString('fa-IR'); } catch (e) { return String(v); } };
const ux2J = d => { try { return isDay(d) ? pr2J(d) : String(d || ''); } catch (e) { return String(d || ''); } };
