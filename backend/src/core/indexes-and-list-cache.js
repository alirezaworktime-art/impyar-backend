/* ---- perf2: indexes for the JSON filters, archive-list cache ---- */
const PERF2_IDX = [
  "CREATE INDEX IF NOT EXISTS plans_hfile ON plans(CAST(json_extract(data,'$.h.file') AS TEXT)) WHERE json_valid(data)",
  "CREATE INDEX IF NOT EXISTS plans_pstage ON plans(json_extract(pros,'$.stage')) WHERE pros IS NOT NULL AND json_valid(pros)",
  "CREATE INDEX IF NOT EXISTS plans_pwait ON plans((json_extract(pros,'$.wait') IS NOT NULL)) WHERE pros IS NOT NULL AND json_valid(pros)",
  "CREATE INDEX IF NOT EXISTS plans_prepair ON plans((json_extract(pros,'$.repair') IS NOT NULL)) WHERE pros IS NOT NULL AND json_valid(pros)",
  "CREATE INDEX IF NOT EXISTS plans_lsday ON plans(json_extract(pros,'$.lastSess.day')) WHERE pros IS NOT NULL AND json_valid(pros)",
  "CREATE INDEX IF NOT EXISTS plans_prefday ON plans(json_extract(pref,'$.day')) WHERE pref IS NOT NULL AND pref<>'' AND json_valid(pref)",
  "CREATE INDEX IF NOT EXISTS plans_sopen ON plans((json_extract(surg,'$.dis') IS NULL), json_extract(surg,'$.lastDay')) WHERE queue IN ('surgdone','surgpart') AND json_valid(surg)",
  "CREATE INDEX IF NOT EXISTS plans_upd ON plans(updatedAt)"];
async function createPlanIndexes(db) {
  for (const q of PERF2_IDX) { try { await db.prepare(q).run(); } catch (e) { console.error('perf2 index failed:', q.split(' ')[5], e && e.message); } }
}
/* archive list: rows cached until any write action (or 30 s, for writes made outside this process) */
let PERF2_LIST = { k: '', t: 0, r: null };
const PERF2_READ = { ping: 1, queue: 1, list: 1, get: 1, apptList: 1, prosList: 1, labList: 1, stats: 1, mgrReport: 1, accReport: 1, events: 1, invGet: 1, pdfFull: 1, winback: 1, refundList: 1, auditList: 1, cashDay: 1, fileGet: 1, rxGet: 1 };
function resetPlanListCacheOnWrite(req) { if (!PERF2_READ[req && req.action]) PERF2_LIST.t = 0; }
