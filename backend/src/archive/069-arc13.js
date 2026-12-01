/* ---- arc13 (owner, 2026-11-09): paper files — one field «مراحل پروتز» (kind 'pros': ty = step type, teeth with role a=پایه / p=پونتیک, redo = free,
   cem = cement brand for «چسب مجدد»; one amount per session typed by hand) and «پایه ایمپلنت» per session: new / re-implant 1 / re-implant 2 (ri; free) ---- */
ARC6_K.pros = 1;
const A13_TY = { impr: 1, rscr: 1, rabt: 1, deliv: 1, cem: 1, fix: 1, ng: 1, essix: 1, pmma: 1, sgd: 1, pmmail: 1 };
const A13_TEETH = { impr: 1, rscr: 1, rabt: 1, deliv: 1 }, A13_CEM = { kerr: 1, gc: 1, pc: 1 };
const a13Free = x => (x.k === 'pros' && !!x.redo && !!A13_TEETH[x.ty]); /* arc16: re-implant keeps its typed tariff */
function a13Chk(x) {
  if (x.k !== 'pros') return '';
  if (!A13_TY[x.ty]) return 'مراحل پروتز: نوع کار را انتخاب کنید.';
  if (A13_TEETH[x.ty] && !(Array.isArray(x.teeth) && x.teeth.length)) return 'مراحل پروتز: شماره‌ی پایه و پونتیک را روی شکل دندان‌ها بزنید.';
  if (x.ty === 'cem' && !A13_CEM[x.cem]) return 'مراحل پروتز: نوع چسب (Kerr، GC یا PC) را انتخاب کنید.';
  return '';
}
function a13X(x) {
  if (x.k === 'imp') { const ri = Number(x.ri); return ri === 1 || ri === 2 ? { ri } : {}; }
  if (x.k !== 'pros') return {};
  const pt = {}; (Array.isArray(x.teeth) ? x.teeth : []).map(String).filter(k => /^(UR|UL|LL|LR)[1-8]$/.test(k)).forEach(t => { pt[t] = x.pt && x.pt[t] === 'p' ? 'p' : 'a'; });
  return Object.assign({ ty: x.ty, pt, redo: !!x.redo && !!A13_TEETH[x.ty] ? 1 : 0 }, x.ty === 'cem' ? { cem: x.cem } : {});
}
