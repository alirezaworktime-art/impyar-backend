// patch-dm5 (owner, 2026-11-24): demo.impyar.ir only — logic gaps found by the full scenario test (t-dm5.mjs):
// 1. a patient who is no longer «انصراف» (انصراف برگردانده شد / دوباره به پزشک / تلفنی پذیرفت / طرح دوباره تأیید شد) kept the open task
//    «پول بیمار منصرف» (paylost) for reception → it is closed.
// 2. the same patient with an OPEN refund (ثبت‌شده ولی پرداخت‌نشده): the balance showed nothing to do, and after the refund was paid the patient
//    suddenly owed the money → reception gets one task that says so (حسابداری استرداد را لغو کند یا بپردازد). No amount is changed.
//    When that refund is cancelled the task closes by itself.
// Server only (two small additions before «export default»); the page is not touched. Usage: node patch-dm5.mjs <dm4 bundle> <out>
import fs from 'node:fs';
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.log('usage: node patch-dm5.mjs <dm4 bundle> <out>'); process.exit(1); }
if (fs.existsSync(out)) { console.log('output exists, not overwriting: ' + out); process.exit(1); }
const NL = String.fromCharCode(10);
const SRV = `
/* ---- dm5 (owner, 2026-11-24): a patient who came back from «انصراف» — no stale «paylost» task, and an open refund is not forgotten ---- */
async function dm5Unlost(db, id) { const o = await getRow(db, String(id || '')); if (!o || o.queue === 'lost') return;
  await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='بیمار برگشت' WHERE plan=? AND kind='paylost' AND done=0").bind(nowIso(), o.id), bump(db)]);
  const rf = await db.prepare("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE plan=? AND st='open'").bind(o.id).first();
  if (rf && Number(rf.s) > 0) await fx3Collect(db, o.id, 'بیمار برگشته ولی استرداد باز ' + Number(rf.s) + ' تومان دارد؛ حسابداری استرداد را لغو کند یا بپردازد'); }
{ const _h5 = handle; handle = async function (req, env) { const a = String(req && req.action || ''); let pid = '', was = '';
  if (env && env.DB && (a === 'bookUndo' || a === 'queueReopen' || a === 'undecidedSet' || a === 'confirm')) { pid = String((req && (req.id || (req.record && req.record.id))) || '').slice(0, 80);
    if (pid) { try { const o = await getRow(env.DB, pid); was = o ? (o.queue || '') : ''; } catch (e) { was = ''; } } }
  const r = await _h5.apply(this, arguments);
  if (pid && was === 'lost' && r && r.ok !== false) { try { await dm5Unlost(env.DB, pid); } catch (e) { console.error('dm5 unlost', e && e.message); } }
  if (a === 'fx4RefundCancel' && r && r.ok && r.plan && env && env.DB) { try { const db = env.DB; if (!(await db.prepare("SELECT id FROM refunds WHERE plan=? AND st='open'").bind(String(r.plan)).first()))
    await db.batch([db.prepare("UPDATE tasks SET done=1, doneAt=?, note='استرداد لغو شد' WHERE plan=? AND kind='collect' AND done=0 AND info LIKE 'بیمار برگشته ولی استرداد باز%'").bind(nowIso(), String(r.plan)), bump(db)]); } catch (e) { console.error('dm5 rfc', e && e.message); } }
  return r; }; }
`;
const lines = fs.readFileSync(inp, 'utf8').split(NL);
const ai = lines.findIndex(l => l.startsWith('const ASSETS=')); if (ai < 0) throw new Error('ASSETS line');
if (!lines[ai].includes('dm4Nav')) throw new Error('input is not dm4');
if (lines.some((l, i) => i !== ai && l.includes('dm5Unlost'))) throw new Error('already dm5');
const ei = lines.map((l, i) => l === 'export default {' ? i : -1).filter(i => i >= 0 && i !== ai);
if (ei.length !== 1) throw new Error('anchor export default: ' + ei.length);
if (!lines.some((l, i) => i !== ai && l.startsWith('async function fx3Collect(')) || !lines.some((l, i) => i !== ai && l.startsWith('async function handle(req, env)'))) throw new Error('anchor server functions');
lines.splice(ei[0], 0, ...SRV.split(NL));
fs.writeFileSync(out, lines.join(NL));
console.log('dm5 patched ok');
