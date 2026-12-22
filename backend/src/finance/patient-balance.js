/* ---- fx4: one balance for every place (file, debtors / creditors, gate, refund cap), approvals, refunds, cheques ---- */
const FX4_ACK = { staff: 1, consultant: 1, manager: 1 };
const FX4_MONEYR = { staff: 1, consultant: 1, manager: 1, accountant: 1 };
const FX4_TREATQ = ['surgdone', 'surgpart'];
const fx4Treated = o => Number(o.surgN) > 0 || !!(o.pros && o.pros !== '' && !fx5PonlyNew(o.pros)) || FX4_TREATQ.includes(o.queue || '');
/* the patient's balance from the plan row, its payments and its refunds */
function calcPatientBalance(o, pays, rfs) {
  const d = typeof o.data === 'string' ? (parse(o.data, {}) || {}) : (o.data || {}), sg = parse(o.surg, {}) || {}, tr = fx4Treated(o);
  let T = d.fx4chg && d.ctot != null ? Number(d.ctot) || 0 : Number(o.total) || 0; /* fx5: a change not yet accepted is not owed */
  if (d.arc && d.fx4c && d.arc.vt != null) T += Number(d.arc.vt) || 0; /* a new plan confirmed on a paper file: the paper visits stay owed too */
  const diff = Number(sg.diff) || 0, waived = Number(sg.waived) || 0;
  let total = T + diff - waived;
  const lost = !tr && o.queue === 'lost', hold = !tr && !lost && !['confirmed', 'modified'].includes(o.status || ''); /* hold: not agreed yet, what was paid is a deposit */
  if (lost) total = 0;
  let ok = 0, wait = 0, bounce = 0, arcOk = 0;
  for (const p of pays || []) { const a = Number(p.amount) || 0; if (p.st === 'ok') { ok += a; if (p.kind === 'arc') arcOk += a; } else if (p.st === 'wait' && p.kind === 'chq') wait += a; else if (p.st === 'bounce') bounce += a; }
  let rfPaid = 0, rfOpen = 0; for (const r of rfs || []) { const a = Number(r.amount) || 0; if (r.st === 'paid') rfPaid += a; else if (r.st === 'open') rfOpen += a; }
  const paid = ok - rfPaid, rest = total - paid - wait;
  const r = { total, paid, wait, bounce, rest, credit: hold ? 0 : Math.max(0, paid - total - rfOpen), rfOpen, rfPaid, diff, waived, treated: tr ? 1 : 0, hold: hold ? 1 : 0, lost: lost ? 1 : 0, arcOk };
  /* M4: invoices for services outside the plan (FX7_X, finance/other-service-charges.js) are owed in the patient's file too */
  const x = (FX7_X && o && FX7_X[o.id]) || 0; if (!x) return r;
  if (o._fx7gate && o._fx7gate !== 'deliv') { const used = Math.min(Math.max(0, r.paid), x); r.paid -= used; r.rest = r.total - r.paid - r.wait; return r; } /* the plan's payment gate does not count money paid for other services */
  r.total += x; r.rest = r.total - r.paid - r.wait; r.credit = r.hold ? 0 : Math.max(0, r.paid - r.total - r.rfOpen); r.xtra = x; return r;
}
async function getPatientBalance(db, o) {
  await loadOtherServiceCharges(db); /* M4 */
  const [p, r] = await db.batch([db.prepare("SELECT kind, amount, st FROM pays WHERE plan=? AND st<>'del'").bind(o.id), db.prepare('SELECT amount, st FROM refunds WHERE plan=?').bind(o.id)]);
  return calcPatientBalance(o, p.results, r.results);
}
/* what has to be paid (or promised by cheque) before this step */
async function paymentShortageForStep(db, o, step) {
  /* pl10 opt 3: before surgery / discharge only the agreed % of the whole plan is asked for */
  try { if (o && step !== 'deliv') { const d = parse(o.data, {}) || {}; if (pl10Opt3(d)) { const b = await getPatientBalance(db, o), T = Math.max(0, Number(o.total) || 0), got = b.paid + b.wait, need = Math.min(T, Math.round(T * pl10Pct(d) / 100)); return Math.max(0, (step === 'dis' ? need + Math.max(0, (b.diff || 0) - (b.waived || 0)) : need) - got); } } } catch (e) { console.error('pl10 short', e && e.message); }
  /* M4: the plan's payment gate sees the step (calcPatientBalance leaves out money paid for other services) */
  const o2 = o ? Object.assign({}, o, { _fx7gate: step }) : o;
  /* fix6b A2: plans confirmed before fix6b — a rounding gap of up to 1,000,000 toman does not stop surgery / discharge */
  const s = await paymentShortageForStepCore(db, o2, step);
  if (s > 0 && s <= 1e6 && (step === 'surg' || step === 'dis')) { const d = parse(o2.data, {}) || {}; if (!d.fx6b) return 0; }
  return s;
}
/* paymentShortageForStep's own rule (called only by paymentShortageForStep) */
async function paymentShortageForStepCore(db, o, step) {
  const b = await getPatientBalance(db, o), d = parse(o.data, {}) || {}, pt = d.parts && typeof d.parts === 'object' ? d.parts : null, T = Math.max(0, Number(o.total) || 0);
  const got = b.paid + b.wait - (d.arc && d.fx4c && d.arc.vt != null && step !== 'deliv' ? Math.min(b.arcOk, Number(d.arc.vt) || 0) : 0); /* fx5: paper-file payments paid the paper visits */
  if (step === 'deliv') return Math.max(0, b.total - got);
  let S = pt ? Math.max(0, Number(pt.S) || 0) : T; /* plans confirmed before fx3 have no parts: the whole plan is asked for */
  if (pt && (Number(pt.S) || 0) + (Number(pt.P) || 0) > 0 && T) S = Math.round(S * T / ((Number(pt.S) || 0) + (Number(pt.P) || 0)));
  const need = step === 'dis' ? Math.max(0, S + b.diff - b.waived) : Math.min(S, T || S);
  return Math.max(0, need - got);
}