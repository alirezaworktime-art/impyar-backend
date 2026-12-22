/* ---------- m40 (owner, 2026-11-17): a plain lab employee (not supervisor, not reception, not the shared password) reaches only the orders that were
   referred to him: a step assigned to him, started by him or finished by him. He sees the sheet, files and steps of those orders without the customer
   account and money; lists, search, reports, definitions-editing, ledger and settings answer «دسترسی ندارید». Checked here, not only hidden in the page. ---------- */
const m40Plain = me => !!(me && me.id && me.id !== 'shared' && !me.sup && !me.recep);
const M40_NO = { ok: false, error: 'این بخش برای حساب شما باز نیست. فقط کارهایی که به شما ارجاع شده در دسترس است.', m40: 1 };
const M40_NOT = { ok: false, error: 'این کار به شما ارجاع نشده است.', m40: 1 };
async function isLabOrderReferredTo(db, me, lid) { if (!lid) return false;
  return !!(await db.prepare('SELECT 1 AS y FROM lab_step WHERE lab=? AND (asg=? OR acc_by=? OR done_by=?) LIMIT 1').bind(String(lid), me.id, me.id, me.id).first()); }
function hideLabMoneyFields(d) { if (!d || typeof d !== 'object') return d; const o = {}; for (const k of Object.keys(d)) if (!/^(acct|acctName|pay|price|cost|inv|fac|plist|disc)/.test(k)) o[k] = d[k]; return o; }
const m40Log = L => (Array.isArray(L) ? L : []).filter(e => !/تومان|مبلغ|قیمت|فاکتور|صورت.?حساب|تعرفه/.test(JSON.stringify(e)));
async function getPlainLabEmployee(db, req) { if (!req || req._role !== 'lab') return null; const me = await getLabActor(db, req); return m40Plain(me) ? me : null; }
/* handle: the m40 work-list layer was folded into core/022-xl3.js */
/* the rest of the lab operations */
const M40_OPS = { perf: 1, seen: 1 };
