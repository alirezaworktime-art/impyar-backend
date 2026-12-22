/* ---- pros2: prosthesis workflow v2 — work types, test outcomes (تأیید/اصلاح), lab remakes, implant failure, patient pause, repair after delivery ---- */
const PR2_TYPES = ['fix', 'aox', 'ovd', 'tmp1'];
const PR2_PATH = { fix: ['heal', 'impr', 'lab', 'rabt', 'frame', 'tryin', 'deliv', 'done'], tmp1: ['tmpd', 'heal', 'impr', 'lab', 'rabt', 'frame', 'tryin', 'deliv', 'done'], aox: ['tmpx', 'heal', 'impr', 'jig', 'lab', 'frame', 'tryin', 'deliv', 'done'], ovd: ['heal', 'impr', 'lab', 'bite', 'lab', 'tryin', 'deliv', 'done'] };
const PR2_TEST = ['rabt', 'frame', 'jig', 'bite', 'tryin'];
const PR2_OPT = { fix: ['rabt', 'frame'], tmp1: ['rabt', 'frame'], aox: [], ovd: [] };
const PR2_AK = { tmpx: 'deliv', impr: 'impr', jig: 'tryin', rabt: 'rabt', frame: 'tryin', bite: 'tryin', tryin: 'tryin', deliv: 'deliv', repair: 'rpr', fail: 'rmv', reimp: 'surg' };
const PR2_APK = ['impr', 'tryin', 'rabt', 'deliv', 'rscr', 'rpr'];
const PR2_FOR = ['tryin', 'rabt', 'deliv', 'frame', 'bite', 'jig', 'abut', 'tmp']; /* tmp: fix7c A2, temporary */
const PR2_REP = { screw: 'شل شدن پیچ', chip: 'پریدگی یا شکستگی', peri: 'التهاب اطراف ایمپلنت', other: 'سایر' };
const PR2_METH = { open: 'تری باز', closed: 'تری بسته', scan: 'اسکن دیجیتال' };
const PR2_TL = { fix: 'تک‌واحد و بریج', aox: 'All-on-X با موقت فوری', ovd: 'اوردنچر', tmp1: 'روکش موقت فوری تک‌واحد' };
const getProsthesisType = pr => PR2_TYPES.includes(pr && pr.type) ? pr.type : 'fix';
const getProsthesisPath = t => PR2_PATH[PR2_TYPES.includes(t) ? t : 'fix'];
const getProsthesisStageLabel = s => EV_PR[s] || s;
const toPersianDigits = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const formatJalaliDay = d => { try { return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z')); } catch (e) { return d; } };
/* the step after a stage on the path; a «lab» step carries what the lab builds next. After an approved (or skipped) test the next piece is always made by the lab */
function nextProsthesisStep(t, st) {
  const P = getProsthesisPath(t), i = P.indexOf(st); if (i < 0) return null;
  const n = P[i + 1];
  if (n === 'lab') { let j = i + 2; while (j < P.length - 1 && (PR2_OPT[t] || []).includes(P[j])) j++; return { st: 'lab', for: P[j] }; } /* optional steps are skipped by default */
  if (!PR2_TEST.includes(st) || n === 'done') return { st: n };
  let j = i + 1; while (j < P.length - 1 && (P[j] === 'lab' || (F6_DEFSKIP[t] || []).includes(P[j]))) j++;
  return { st: 'lab', for: P[j] };
}
function detectProsthesisType(o, ses) {
  const d = parse(o && o.data, {}) || {}, s = d.s || {}, on = k => { const v = s[k]; return !!(v && v.sel && Object.values(v.sel).some(Boolean)); };
  if (on('aox')) return 'aox'; if (on('ovd')) return 'ovd';
  const sg = parse(o && o.surg, null) || {};
  return (ses && ses.tmp) || (sg.sessions || []).some(x => x && x.tmp) ? 'tmp1' : 'fix';
}
function createProsthesisState(o, ses, ready, by, note) {
  const t = detectProsthesisType(o, ses), st = getProsthesisPath(t)[0], at = nowIso();
  const N = { tmpx: 'پایان جراحی؛ موقت فوری All-on-X باید ظرف ۷۲ ساعت تحویل شود', tmpd: 'پایان جراحی؛ روکش موقت فوری تحویل شد' };
  return { type: t, stage: st, at, ready, log: [{ k: st, at, by: tcut(by, 60), note: N[st] || note }] };
}
// the default lab work after an impression or a step that goes «via lab»
const getDefaultLabTarget = (t, st) => { const n = nextProsthesisStep(t, st); return n && n.st === 'lab' ? n.for : (n ? n.st : 'tryin'); };
// open prosthesis tasks to suspend (pause) or close (failure)
const listOpenProsthesisTasks = (db, plan) => db.prepare(`SELECT id, kind, info FROM tasks WHERE plan=? AND done=0 AND (kind IN ('impr','uncover','labready','repair') OR (kind='reno' AND info IN ('impr','tryin','rabt','deliv','rscr','rpr','rmv','uncover')))`).bind(plan).all();
const listUpcomingProsthesisAppts = (db, plan) => db.prepare(`SELECT id FROM appts WHERE plan=? AND st='set' AND day>=? AND kind IN ('impr','tryin','rabt','deliv','rscr','rpr','uncover','rmv')`).bind(plan, tehranDay()).all();
const buildTodayApptsDoneUpdate = (db, plan) => db.prepare(`UPDATE appts SET st='done' WHERE plan=? AND st='set' AND day=? AND kind IN ('impr','tryin','rabt','deliv','rscr','rpr')`).bind(plan, tehranDay());