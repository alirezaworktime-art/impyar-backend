/* ---- fix7e (2026-11-04): walker rv5 on the fix7d chain — task undo, prosthesis-only flag on re-referral, reviving a lost patient's surgery booking, stock move count.
   Wrappers only (binding reassigned): invMove, confirm. taskDone (lab/017), queueReopen (finance/021) and apptSet (surgery/007) were folded into their base definitions in step2 batch 6. ---- */
const FX7E_BK = ['surg', 'tooth', 'soft'];
/* fix7e: a stock move with a wrong count is refused before the item is looked up (no empty item is created) */
{ const _im7e = invMove; invMove = async function (db, req) {
  const type = ['in', 'out', 'adj', 'ret', 'waste'].includes(req && req.type) ? req.type : '';
  if (type && req && !req.item && req.spec) { const n = parseInt(toEnD(req.n), 10); if (!isFinite(n) || n < 0 || n > 100000 || (type !== 'adj' && n === 0)) return { ok: false, error: 'تعداد را درست وارد کنید.' }; }
  return _im7e.apply(this, arguments); }; }
/* fix7e: the consultant confirms (again) a plan of a patient who is already in the surgery room — no surgery booking task / «surgery today» appointment */
{ const _cf7e = confirm; confirm = async function (db, req) {
  const rec = req && req.record, o = rec && rec.id ? await getRow(db, String(rec.id)) : null;
  if (o && o.queue === 'surgery' && req.next) req = Object.assign({}, req, { next: '' });
  return _cf7e.call(this, db, req); }; }
