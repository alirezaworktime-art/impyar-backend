/* ---- arc13 (owner, 2026-11-09): paper files — one field «مراحل پروتز» (kind 'pros': ty = step type, teeth with role a=پایه / p=پونتیک, redo = free,
   cem = cement brand for «چسب مجدد»; one amount per session typed by hand) and «پایه ایمپلنت» per session: new / re-implant 1 / re-implant 2 (ri; free) ---- */
const A13_TY = { impr: 1, rscr: 1, rabt: 1, deliv: 1, cem: 1, fix: 1, ng: 1, essix: 1, pmma: 1, sgd: 1, pmmail: 1, crimpr: 1 /* arc14 */, deliv2: 1 /* m22 */ };
const A13_TEETH = { impr: 1, rscr: 1, rabt: 1, deliv: 1, crimpr: 1 /* arc14 */, deliv2: 1 /* m22 */, pmma: 1, pmmail: 1 /* m43d */ }, A13_CEM = { kerr: 1, gc: 1, pc: 1 };
const isFreeProsthesisRedo = x => (x.k === 'pros' && !!x.redo && !!A13_TEETH[x.ty]); /* arc16: re-implant keeps its typed tariff */
function paperProsthesisStepError(x) {
  /* m43d: a PMMA step saved before m43d has no teeth; it can still be saved again */
  if (x && x.k === 'pros' && (x.ty === 'pmma' || x.ty === 'pmmail') && !(Array.isArray(x.teeth) && x.teeth.length)) return '';
  if (x.k !== 'pros') return '';
  if (!A13_TY[x.ty]) return 'مراحل پروتز: نوع کار را انتخاب کنید.';
  if (A13_TEETH[x.ty] && !(Array.isArray(x.teeth) && x.teeth.length)) return 'مراحل پروتز: شماره‌ی پایه و پونتیک را روی شکل دندان‌ها بزنید.';
  if (x.ty === 'cem' && !A13_CEM[x.cem]) return 'مراحل پروتز: نوع چسب (Kerr، GC یا PC) را انتخاب کنید.';
  return '';
}
function paperLineExtraFields(x) {
  if (x.k === 'imp') { const ri = Number(x.ri); const r = ri === 1 || ri === 2 ? { ri } : {};
    /* m34 (owner, 2026-11-16): «پایه ایمپلنت» lines keep grp (the tabs «جدید / کاشت مجدد اول / دوم» of one session) */
    try { if (x && x.k === 'imp' && /^[\w-]{4,40}$/.test(String(x.grp || ''))) return Object.assign({}, r, { grp: String(x.grp) }); } catch (e) { }
    return r; }
  if (x.k !== 'pros') return {};
  const pt = {}; (Array.isArray(x.teeth) ? x.teeth : []).map(String).filter(k => /^(UR|UL|LL|LR)[1-8]$/.test(k)).forEach(t => { pt[t] = x.pt && x.pt[t] === 'p' ? 'p' : 'a'; });
  const o = Object.assign({ ty: x.ty, pt, redo: !!x.redo && !!A13_TEETH[x.ty] ? 1 : 0 }, x.ty === 'cem' ? { cem: x.cem } : {});
  /* arc15 (owner, 2026-11-09): «مراحل پروتز» notes up to 1000 characters (other lines keep 200) */
  return Object.assign({}, o, { note: tcut(String(x.note || '').trim(), 1000) });
}
