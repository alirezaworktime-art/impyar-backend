/* ---- pk4 (owner request, 2026-11-09): prosthesis session = the 12 step types of the paper file; teeth (abutment / pontic), «مجدد» free, cement brand, amount for accounting ---- */
const PK4_TY = { impr: 'قالب‌گیری ایمپلنت', crimpr: 'قالب‌گیری روکش دندانی', rscr: 'امتحان رزین پیچ‌شونده', rabt: 'امتحان رزین اباتمنت', deliv: 'تحویل روکش', cem: 'چسب مجدد', fix: 'اصلاح روکش', ng: 'قالب‌گیری نایت‌گارد', essix: 'قالب‌گیری Essix', pmma: 'قالب‌گیری PMMA', sgd: 'قالب‌گیری سرجیکال گاید', pmmail: 'قالب‌گیری PMMA ایمدیت لود', deliv2: 'تحویل مجدد روکش نهایی' /* m22 (L5_W gets it from the copy below) */ };
const PK4_TEETH = { impr: 1, crimpr: 1, rscr: 1, rabt: 1, deliv: 1 }, PK4_CEM = { kerr: 'Kerr', gc: 'GC', pc: 'PC' };
Object.keys(PK4_TY).forEach(k => { L5_W[k] = PK4_TY[k]; }); delete L5_W.other;
const parseSessionAmount = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[^\d.]/g, ''))); return Number.isFinite(n) && n > 0 && n <= 1e13 ? n : 0; };
const cleanToothRoleMap = pt => { const o = {}; if (pt && typeof pt === 'object') Object.keys(pt).slice(0, 40).forEach(k => { if (/^[UL][RL][1-8]$/.test(k) && (pt[k] === 'a' || pt[k] === 'p')) o[k] = pt[k]; }); return o; };
const describeToothRoles = pt => { const a = Object.keys(pt).filter(t => pt[t] === 'a'), p = Object.keys(pt).filter(t => pt[t] === 'p'); return (a.length ? 'پایه ' + a.join('، ') : '') + (a.length && p.length ? ' · ' : '') + (p.length ? 'پونتیک ' + p.join('، ') : ''); };
/* accounting: one line per typed session of the day (replaces the old impression / delivery / try-in lines of that day) */
const PK4_SVC = { impr: ['قالبگیری پایه', 'قالبگیری پوینتیک', 'قالبگیری مجدد پایه', 'قالبگیری مجدد پوینتیک'], deliv: ['تحویل پایه', 'تحویل پوینتیک', 'تحویل مجدد پایه', 'تحویل مجدد پوینتیک'], crimpr: ['قالبگیری روکش دندانی'], rscr: ['امتحان رزین'], rabt: ['امتحان رزین اباتمنت'], cem: ['چسب مجدد'], fix: ['اصلاحیه'], ng: ['قالبگیری نایت‌گارد'], essix: ['قالبگیری پایه ESSIX- PMMA'], pmma: ['قالبگیری پایه ESSIX- PMMA'], sgd: ['قالبگیری سرجیکال گاید'], pmmail: ['قالبگیری PMMA ایمدیت لود'] };
PK4_SVC.deliv2 = PK4_SVC.deliv; /* m22: «تحویل مجدد روکش نهایی» uses the delivery tariff lines */
async function ensureProsthesisService(db, name, cat, rule) { let s = await db.prepare('SELECT id, name FROM fin_svc WHERE name=?').bind(name).first(); if (s) return s;
  const id = 'svpk4' + Buffer.from(name).toString('hex').slice(0, 24); await db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,1)').bind(id, name, cat || 'p', 0, rule || 'doctor', 995).run(); return { id, name }; }












