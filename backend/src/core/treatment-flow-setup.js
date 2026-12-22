/* ---------- treatment-flow extensions: payments, prosthesis + lab, appointments, recall, undecided plans, consent, patient link, dashboard ---------- */
const CONS_KINDS = {};
const LAB_ST = ['new', 'recv', 'making', 'ready', 'redo', 'done', 'cancel'];
const PROS_ST = ['tmpd', 'tmpx', 'heal', 'impr', 'jig', 'lab', 'rabt', 'frame', 'bite', 'tryin', 'deliv', 'done', 'fail', 'pause'];
const APPT_KINDS = ['visit', 'postop', 'surg', 'uncover', 'impr', 'tryin', 'deliv', 'suture', 'check', 'other', 'tooth', 'soft', 'rscr', 'rabt', 'chks', 'chkp', 'rpr', 'rmv', 'pother']; const SURG_AK = ['surg', 'uncover', 'tooth', 'soft'];
const isDay = v => { v = String(v || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false; const d = new Date(v + 'T12:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === v; };
const addDays = (n, from) => tehranDay((from ? Date.parse(from + 'T12:00:00Z') : Date.now()) + n * 864e5);
const addMonths = (n, from) => { const [y, m, dd] = (from || tehranDay(Date.now())).split('-').map(Number); const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return tehranDay(Date.UTC(y, m - 1 + n, Math.min(dd, last), 12)); };
const lbump = db => kvSet(db, 'lver', String(Date.now()));
async function initTreatmentFlowTables(db) {
  for (const c of ['pros TEXT', 'sign TEXT', 'tok TEXT', 'snap TEXT', 'lost TEXT']) { try { await db.prepare('ALTER TABLE plans ADD COLUMN ' + c).run(); } catch (e) { } }
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS pays (id TEXT PRIMARY KEY, plan TEXT, name TEXT, kind TEXT, part TEXT, amount INTEGER, due TEXT, no TEXT, bank TEXT, st TEXT, at TEXT, by TEXT, note TEXT, upd TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS pays_plan ON pays(plan)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, plan TEXT, kind TEXT, name TEXT, mime TEXT, size INTEGER, thumb TEXT, data TEXT, note TEXT, at TEXT, by TEXT, del INTEGER DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS files_plan ON files(plan)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, role TEXT, ph TEXT UNIQUE, active INTEGER, created TEXT, upd TEXT, by TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS audit (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, user TEXT, role TEXT, action TEXT, target TEXT, info TEXT, ip TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS audit_at ON audit(at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS labs (id TEXT PRIMARY KEY, plan TEXT, name TEXT, st TEXT, data TEXT, due TEXT, created TEXT, upd TEXT, log TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS refunds (id TEXT PRIMARY KEY, plan TEXT, name TEXT, amount INTEGER, note TEXT, st TEXT, by TEXT, at TEXT, paidAt TEXT, paidBy TEXT, method TEXT, upd TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS labs_plan ON labs(plan)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS appts (id TEXT PRIMARY KEY, plan TEXT, name TEXT, phone TEXT, day TEXT, time TEXT, dur INTEGER, kind TEXT, doc TEXT, note TEXT, st TEXT, sms TEXT, created TEXT, by TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS appts_day ON appts(day)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS tasks_plan ON tasks(plan)`),
    db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS plans_tok ON plans(tok)`)
  ]);
  try { await db.prepare('ALTER TABLE pays ADD COLUMN pos TEXT').run(); } catch (e) { }
  try { await db.prepare('ALTER TABLE users ADD COLUMN pk TEXT').run(); } catch (e) { }
  try { await db.prepare('CREATE INDEX IF NOT EXISTS users_pk ON users(pk)').run(); } catch (e) { }
  try { await db.prepare('ALTER TABLE appts ADD COLUMN task TEXT').run(); } catch (e) { } try { await db.prepare('ALTER TABLE appts ADD COLUMN onl TEXT').run(); } catch (e) { } await initAppointmentReferral(db);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS intake (tok TEXT PRIMARY KEY, created TEXT, exp TEXT, st TEXT, name TEXT, phone TEXT, data TEXT, sign TEXT, plan TEXT, by TEXT, filledAt TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS rxlog (id TEXT PRIMARY KEY, plan TEXT, at TEXT, by TEXT, items TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, plan TEXT, at TEXT, user TEXT, role TEXT, kind TEXT, cat TEXT, title TEXT, detail TEXT, undo TEXT, undone INTEGER DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS events_plan ON events(plan, at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS rxlog_plan ON rxlog(plan)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS wb (id TEXT PRIMARY KEY, plan TEXT, kind TEXT, until TEXT, note TEXT, by TEXT, at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS att (id TEXT PRIMARY KEY, uid TEXT, name TEXT, role TEXT, day TEXT, inAt TEXT, outAt TEXT, inIp TEXT, outIp TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS att_day ON att(day)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS exp (id TEXT PRIMARY KEY, day TEXT, cat TEXT, amount INTEGER, pay TEXT, note TEXT, by TEXT, at TEXT, del INTEGER DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS exp_day ON exp(day)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cash (day TEXT PRIMARY KEY, cashIn INTEGER, cardIn INTEGER, chqN INTEGER, chqSum INTEGER, cashOut INTEGER, counted INTEGER, diff INTEGER, note TEXT, by TEXT, at TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS pays_at ON pays(at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS appts_plan ON appts(plan)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS plans_doneDay ON plans(doneDay)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS plans_settle ON plans(settle) WHERE settle='pending'`),
    db.prepare(`CREATE INDEX IF NOT EXISTS tasks_kind_done_due ON tasks(kind, done, due)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS pays_kind_st_due ON pays(kind, st, due)`)
  ]);
  try { await db.prepare(`CREATE INDEX IF NOT EXISTS plans_surg_lastDay ON plans(json_extract(surg,'$.lastDay')) WHERE queue IN ('surgdone','surgpart') AND json_valid(surg)`).run(); } catch (e) { }
  await createPlanIndexes(db); /* perf2 */
  try { await db.prepare('PRAGMA cache_size=-65536').run(); } catch (e) { }
  try { await rxAutoApprove(db); } catch (e) { }
  try { await repairCashDiscountSettlements(db); } catch (e) { }
  try { await repairManualPaymentVouchers(db); } catch (e) { }
  try { await backfillPatientEvents(db); } catch (e) { }
}