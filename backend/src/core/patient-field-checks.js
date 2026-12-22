function cleanMed(m) {
  m = m || {}; const y = {}, tx = {};
  Object.keys(m.y || {}).slice(0, 40).forEach(k => { if (m.y[k]) y[String(k).slice(0, 20)] = 1; });
  Object.keys(m.t || {}).slice(0, 10).forEach(k => { if (y[k]) tx[String(k).slice(0, 20)] = String(m.t[k] || '').slice(0, 300); });
  return { y, t: tx, other: String(m.other || '').slice(0, 1000) };
}
const nidValid = v => String(v || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/\D/g, '').length === 10;
const phoneValid = v => /^09\d{9}$/.test(String(v || '').replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/\D/g, ''));
const patErr = p => { if (!p || p.nophone) return ''; const ph = toEnD(String(p.phone || '')).replace(/\D/g, ''); return /^09\d{9}$/.test(ph) ? '' : 'شماره موبایل بیمار را وارد کنید (۰۹ و ۹ رقم)؛ اگر موبایل ندارد، «موبایل ندارد» را بزنید.'; }; /* id1 */
function cleanPatient(p) { p = p || {}; return { name: tcut(p.name, 200), nid: tcut(p.nid, 30), date: tcut(p.date, 30), phone: tcut(p.phone, 30), nophone: p.nophone ? 1 : 0, age: tcut(p.age, 10), asst: tcut(p.asst, 100), city: tcut(p.city, 60), ref: tcut(p.ref, 100), note: tcut(p.note, 2000), med: cleanMed(p.med), pOnly: p.pOnly ? 1 : 0, iOnly: p.iOnly ? 1 : 0, oOnly: p.oOnly ? 1 : 0 }; }
