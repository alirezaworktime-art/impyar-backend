/* ===== p6: full accounting (double entry) — accountant role ===== */
const FIN_ACC = [
  ['1', 'دارایی‌ها', 'A', ''], ['11', 'دارایی‌های جاری', 'A', '1'],
  ['1101', 'صندوق', 'A', '11'], ['1102', 'تنخواه‌گردان', 'A', '11'], ['1103', 'بانک‌ها', 'A', '11'], ['1104', 'کارتخوان‌ها (در راه بانک)', 'A', '11'],
  ['1105', 'اسناد دریافتنی (چک‌های بیماران)', 'A', '11'], ['1106', 'حساب‌های دریافتنی بیماران', 'A', '11'], ['1107', 'مساعده و پیش‌پرداخت پرسنل', 'A', '11'],
  ['1108', 'موجودی ایمپلنت و قطعات', 'A', '11'], ['1109', 'سایر دریافتنی‌ها', 'A', '11'],
  ['12', 'دارایی‌های ثابت', 'A', '1'], ['1201', 'تجهیزات پزشکی', 'A', '12'], ['1202', 'اثاثه و منصوبات', 'A', '12'], ['1203', 'استهلاک انباشته', 'A', '12'],
  ['2', 'بدهی‌ها', 'L', ''], ['21', 'بدهی‌های جاری', 'L', '2'],
  ['2101', 'حساب‌های پرداختنی (تأمین‌کنندگان)', 'L', '21'], ['2102', 'اسناد پرداختنی (چک‌های کلینیک)', 'L', '21'], ['2103', 'سهم پزشکان و همکاران پرداختنی', 'L', '21'],
  ['2104', 'حقوق پرداختنی', 'L', '21'], ['2105', 'حق بیمه‌ی پرداختنی', 'L', '21'], ['2106', 'مالیات حقوق پرداختنی', 'L', '21'], ['2107', 'مالیات بر ارزش افزوده‌ی پرداختنی', 'L', '21'],
  ['2108', 'پیش‌دریافت از بیماران', 'L', '21'], ['2109', 'سایر پرداختنی‌ها', 'L', '21'],
  ['3', 'حقوق صاحبان سرمایه', 'E', ''], ['3101', 'سرمایه', 'E', '3'], ['3102', 'برداشت شرکا', 'E', '3'], ['3103', 'سود (زیان) انباشته', 'E', '3'],
  ['4', 'درآمدها', 'I', ''], ['4101', 'درآمد خدمات جراحی', 'I', '4'], ['4102', 'درآمد خدمات پروتز', 'I', '4'], ['4103', 'فروش قطعات', 'I', '4'],
  ['4104', 'سایر درآمدها', 'I', '4'], ['4105', 'درآمد سایر خدمات', 'I', '4'], ['4201', 'تخفیفات اعطایی', 'I', '4'],
  ['5', 'بهای تمام‌شده‌ی خدمات', 'X', ''], ['5101', 'سهم پزشکان و همکاران', 'X', '5'], ['5102', 'ایمپلنت و قطعات مصرفی', 'X', '5'], ['5103', 'هزینه‌ی لابراتوار', 'X', '5'], ['5104', 'مواد مصرفی پزشکی', 'X', '5'],
  ['6', 'هزینه‌های عملیاتی', 'X', ''], ['6101', 'حقوق و دستمزد', 'X', '6'], ['6102', 'بیمه‌ی سهم کارفرما', 'X', '6'], ['6103', 'اجاره', 'X', '6'], ['6104', 'قبوض و شارژ', 'X', '6'],
  ['6105', 'تبلیغات', 'X', '6'], ['6106', 'تعمیرات و نگهداری', 'X', '6'], ['6107', 'کارمزد بانکی', 'X', '6'], ['6108', 'استهلاک', 'X', '6'], ['6109', 'سایر هزینه‌ها', 'X', '6'], ['6110', 'کسری و اضافه‌ی صندوق', 'X', '6']];
const EXP2ACC = { salary: '6101', rent: '6103', supply: '5104', lab: '5103', implant: '5102', ads: '6105', bills: '6104', equip: '6106', other: '6109' };
const FIN_SVC = [['GBR 1', 's', 0], ['GBR 2', 's', 0], ['GBR مجدد', 's', 0], ['هزینه جراحی ایتالیایی', 's', 0], ['پوینتیک', 's', 0], ['نسج سخت 1', 's', 0], ['نسج نرم 1', 's', 0],
  ['سینوس باز 1', 's', 0], ['سینوس بسته', 's', 0], ['ریج اسپلیت', 's', 0], ['آلوئولوپلاستی', 's', 0], ['آنکاوری', 's', 0], ['FGG', 's', 0], ['APF', 's', 0],
  ['قالبگیری پایه', 'p', 0], ['تحویل پایه', 'p', 0], ['قالبگیری پوینتیک', 'p', 0], ['تحویل پوینتیک', 'p', 0], ['قالبگیری مجدد پایه', 'p', 0, 'clinic'], ['قالبگیری مجدد پوینتیک', 'p', 0, 'clinic'],
  ['تحویل مجدد پایه', 'p', 0, 'clinic'], ['تحویل مجدد پوینتیک', 'p', 0, 'clinic'], ['قالبگیری سایر کلینیک ها', 'p', 0], ['مابه التفاوت هزینه قالبگیری پایه', 'p', 0], ['دندان نهفته', 's', 0], ['دندان عقل', 's', 0],
  ['قالبگیری پایه ESSIX- PMMA', 'p', 0], ['امتحان رزین', 'p', 0], ['EXT IMPLANT', 's', 0], ['هزینه هلینگ', 's', 0], ['چسب مجدد', 'p', 0], ['معاینه', 'o', 0], ['کاشت مجدد', 's', 0],
  ['سدیشن 1', 's', 0], ['سدیشن 2', 's', 0], ['اصلاحیه', 'p', 0], ['بیس و وکس', 'p', 0], ['کشیدن بخیه', 's', 0], ['خرید ژل', 'o', 0], ['متفرقه', 'o', 0], ['نسج سخت 2', 's', 0],
  ['نسج نرم 2', 's', 0], ['سینوس باز 2', 's', 0], ['بستن هیلینگ', 's', 0], ['هزینه جراحی کره ای', 's', 0], ['هزینه جراحی زایگوما', 's', 0], ['هزینه جراحی رووت', 's', 0], ['هزینه جراحی سویسی', 's', 0],
  ['هزینه روکش', 'p', 0], ['مابه التفاوت پوینتیک', 'p', 0]];
const FIN_PAYEE = [['کلینیک', 'clinic']];
// doctor share per service, from the clinic's Excel (service index → amount for the payees in FIN_PAYEE order)
const FIN_FEE_STD = {};
const FIN_FEE_PROS = {};
const FIN_SET0 = { vatRate: 10, vatCats: ['parts'], insEmp: 7, insEr: 23, taxFree: 0, taxRate: 10, stdHours: 176, otRate: 1.4, labUnit: 0, lockDay: '', posAcc: '1104', bankAcc: '', cashAcc: '1101' };
const nAmt = v => Math.max(-1e14, Math.min(1e14, Math.round(Number(String(v ?? '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d.-]/g, '')) || 0)));
const pAmt = v => Math.max(0, nAmt(v));
const normN = s => String(s || '').replace(/دکتر|^د\.|د\./g, '').replace(/[\s‌.]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک');
let FIN_INIT = false;
/* makes the accounting ready to use: tables and first rows, then the temporary prosthesis services */
async function finInit(db) {
  await createFinanceTables(db);
  /* temporary prosthesis services «روکش موقت Essix» / «روکش موقت دنچر» (once per process; tried again after an error) */
  if (!M43D_READY) { M43D_READY = true; try { const s = await settings(db), P = (s && s.prices) || {}, tmp = await db.prepare(`SELECT ord FROM fin_svc WHERE name=?`).bind(M1_ARC_NM.tmp).first(), ord = (tmp && Number(tmp.ord)) || 900;
    await db.batch([['svm43es', M43D_ES, 'tmp_es'], ['svm43dn', M43D_DN, 'tmp_dn']].map(([id, n, k]) => db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) SELECT ?,?,?,?,?,?,1 WHERE NOT EXISTS (SELECT 1 FROM fin_svc WHERE name=?)').bind(id, n, 'p', parseTariffDigits((P[k] || {}).price) || 0, 'doctor', ord, n))); } catch (e) { M43D_READY = false; console.error('m43d init', e && e.message); } }
}
/* creates the accounting tables and, in an empty database, their first rows (once per process) */
async function createFinanceTables(db) {
  if (FIN_INIT) return; FIN_INIT = true;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_acc (code TEXT PRIMARY KEY, name TEXT, type TEXT, parent TEXT, sys INTEGER DEFAULT 0, active INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_doc (id TEXT PRIMARY KEY, no INTEGER, day TEXT, desc TEXT, src TEXT, ref TEXT, sig TEXT, by TEXT, at TEXT, st TEXT, vby TEXT, vat TEXT, vnote TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS fin_doc_ref ON fin_doc(src, ref)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_doc_no ON fin_doc(no)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_doc_day ON fin_doc(day)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_line (id TEXT PRIMARY KEY, doc TEXT, day TEXT, acc TEXT, party TEXT, pname TEXT, dr INTEGER, cr INTEGER, note TEXT, live INTEGER DEFAULT 1, rec INTEGER DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS fin_line_acc ON fin_line(acc, day)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_line_day ON fin_line(day)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_line_doc ON fin_line(doc)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_line_party ON fin_line(party)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_svc (id TEXT PRIMARY KEY, name TEXT, cat TEXT, price INTEGER, rule TEXT, ord INTEGER, active INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_payee (id TEXT PRIMARY KEY, name TEXT, kind TEXT, ord INTEGER, active INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_fee (svc TEXT, payee TEXT, amount INTEGER, PRIMARY KEY (svc, payee))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_inv (id TEXT PRIMARY KEY, no INTEGER, day TEXT, plan TEXT, party TEXT, pname TEXT, nid TEXT, phone TEXT, pfile TEXT, lines TEXT, total INTEGER, discC INTEGER, discD INTEGER, parts INTEGER, net INTEGER, fees INTEGER, note TEXT, by TEXT, at TEXT, st TEXT, doc TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS fin_inv_day ON fin_inv(day)`), db.prepare(`CREATE INDEX IF NOT EXISTS fin_inv_party ON fin_inv(party)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_bank (id TEXT PRIMARY KEY, name TEXT, kind TEXT, accno TEXT, acc TEXT, active INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_chqo (id TEXT PRIMARY KEY, no TEXT, bank TEXT, payee TEXT, party TEXT, acc TEXT, amount INTEGER, day TEXT, due TEXT, st TEXT, note TEXT, by TEXT, at TEXT, doc TEXT, pdoc TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_emp (id TEXT PRIMARY KEY, name TEXT, uid TEXT, base INTEGER, hourly INTEGER, allow INTEGER, insured INTEGER DEFAULT 1, active INTEGER DEFAULT 1, note TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_payroll (id TEXT PRIMARY KEY, month TEXT, emp TEXT, data TEXT, gross INTEGER, net INTEGER, st TEXT, doc TEXT, at TEXT, by TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_budget (month TEXT, acc TEXT, amount INTEGER, PRIMARY KEY (month, acc))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fin_cost (k TEXT PRIMARY KEY, cost INTEGER)`)]);
  await seedExcelServices(db);
  if (!(await db.prepare('SELECT code FROM fin_acc LIMIT 1').first())) {
    const ops = FIN_ACC.map(([c, n, t, p]) => db.prepare('INSERT OR IGNORE INTO fin_acc (code,name,type,parent,sys,active) VALUES (?,?,?,?,1,1)').bind(c, n, t, p));
    const bid = 'bank-main'; ops.push(db.prepare('INSERT OR IGNORE INTO fin_acc (code,name,type,parent,sys,active) VALUES (?,?,?,?,0,1)').bind('110301', 'بانک اصلی', 'A', '1103'), db.prepare('INSERT OR IGNORE INTO fin_bank (id,name,kind,accno,acc,active) VALUES (?,?,?,?,?,1)').bind(bid, 'بانک اصلی', 'bank', '', '110301'));
    ops.push(db.prepare('INSERT OR IGNORE INTO fin_bank (id,name,kind,accno,acc,active) VALUES (?,?,?,?,?,1)').bind('cash-main', 'صندوق کلینیک', 'cash', '', '1101'), db.prepare('INSERT OR IGNORE INTO fin_bank (id,name,kind,accno,acc,active) VALUES (?,?,?,?,?,1)').bind('pos-main', 'کارتخوان‌ها', 'pos', '', '1104'));
    const pid = {}; FIN_PAYEE.forEach(([n, k], i) => { pid[n] = 'py' + i; ops.push(db.prepare('INSERT OR IGNORE INTO fin_payee (id,name,kind,ord,active) VALUES (?,?,?,?,1)').bind('py' + i, n, k, i)); });
    FIN_SVC.forEach(([n, c, p, rule], i) => ops.push(db.prepare('INSERT OR IGNORE INTO fin_svc (id,name,cat,price,rule,ord,active) VALUES (?,?,?,?,?,?,1)').bind('sv' + i, n, c, p, rule || 'doctor', i)));
    for (const [n, k] of FIN_PAYEE) { if (k !== 'doctor') continue; for (const i in FIN_FEE_STD) ops.push(db.prepare('INSERT OR IGNORE INTO fin_fee (svc,payee,amount) VALUES (?,?,?)').bind('sv' + i, pid[n], FIN_FEE_STD[i]));
      (FIN_FEE_PROS[n] || []).forEach((v, j) => { if (v) ops.push(db.prepare('INSERT OR REPLACE INTO fin_fee (svc,payee,amount) VALUES (?,?,?)').bind('sv' + (14 + j), pid[n], v)); }); }
    /* dm1: no named fees */
    for (let i = 0; i < ops.length; i += 80) await db.batch(ops.slice(i, i + 80));
  }
}