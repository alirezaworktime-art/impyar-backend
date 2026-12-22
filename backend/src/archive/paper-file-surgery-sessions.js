/* ---- arc3: a paper (archive) file is entered like the surgery day — several dated surgery sessions, each with its works, implants, surgeon and assistants ---- */
const ARC3_SEC = /^[a-z0-9_]{1,16}$/i;
function cleanSessionStaffNames(o) { const r = {}; if (o && typeof o === 'object' && !Array.isArray(o)) Object.keys(o).slice(0, 40).forEach(k => { if (ARC3_SEC.test(k) && typeof o[k] === 'string' && o[k].trim()) r[k] = tcut(o[k], 80); }); return r; }
function cleanPaperImplantRow(m) { m = m && typeof m === 'object' ? m : {};
  return { b: tcut(m.b, 60) || '', sys: tcut(m.sys, 60) || '', g: ['ir', 'ko', 'it', 'sw', 'rt'].includes(m.g) ? m.g : '', d: tcut(normalizeDigitsAndTrim(m.d), 8) || '', l: tcut(normalizeDigitsAndTrim(m.l), 8) || '', ht: ['cover', 'heal', 'chl'].includes(m.ht) ? m.ht : '', hs: tcut(m.hs, 12) || '', rs: tcut(m.rs, 12) || 'new', note: tcut(m.note, 120) || 'پرونده‌ی کاغذی' }; }
/* null = old client (sessions built from the implant rows); an array (maybe empty) = the sessions as entered; {error} = refused */
function buildPaperSurgerySessions(a, td, now, hdoc) {
  if (!Array.isArray(a.ses)) return null;
  if (a.ses.length > 30) return { error: 'تعداد جلسه‌های جراحی بیش از حد است (حداکثر ۳۰).' };
  const out = [];
  for (let i = 0; i < a.ses.length; i++) { const x = a.ses[i], L = 'جلسه‌ی ' + toPersianDigits(i + 1) + ': ';
    if (!x || typeof x !== 'object') return { error: L + 'اطلاعات جلسه نامعتبر است.' };
    const day = isDay(x.day) ? x.day : ''; if (!day) return { error: L + 'تاریخ جلسه را درست وارد کنید.' }; if (day > td) return { error: L + 'تاریخ جلسه نمی‌تواند بعد از امروز باشد.' };
    const s = x.s && typeof x.s === 'object' && !Array.isArray(x.s) ? x.s : {}; if (JSON.stringify(s).length > 80000) return { error: L + 'اطلاعات جلسه بیش از حد بزرگ است.' };
    const S = {}; Object.keys(s).slice(0, 60).forEach(k => { if (ARC3_SEC.test(k) && s[k] && typeof s[k] === 'object') S[k] = s[k]; });
    const imp = {}; if (x.imp && typeof x.imp === 'object') Object.keys(x.imp).slice(0, 40).forEach(k => { if (/^[UL][RL][1-8]$/.test(k)) imp[k] = cleanPaperImplantRow(x.imp[k]); });
    const by = tcut(x.by, 60) || ''; if (!by) return { error: L + 'نام جراح را بنویسید.' };
    const ses = { n: 0, at: day + 'T10:00:00+03:30', jalali: formatJalaliDay(day), savedAt: now, by, asst: tcut(x.asst, 60) || '', sa: cleanSessionStaffNames(x.sa), sa2: cleanSessionStaffNames(x.sa2), s: S, imp, fu: [], uncN: Math.max(0, Math.min(40, parseInt(x.uncN, 10) || 0)), note: tcut(x.note, 300) || ((parseInt(x.uncN, 10) > 0 ? 'انکاوری ' + toPersianDigits(Math.min(40, parseInt(x.uncN, 10))) + ' عدد — ' : '') + 'از پرونده‌ی کاغذی (بایگانی)'), arc: 1 };
    const st = cleanSessionStageData(x.st); if (Object.keys(st).length) ses.st = st;
    out.push(ses); }
  out.sort((p, q) => p.at < q.at ? -1 : p.at > q.at ? 1 : 0).forEach((x, i) => { x.n = i + 1; });
  return out;
}
