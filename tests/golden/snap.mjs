// Golden safety net (hot co §5.1). Records one bundle's behaviour on fake data with a fixed clock:
//   every role × desktop/phone × every tile (+ the first rows each tile opens): screenshot, the requests the UI sends,
//   page errors, console errors and CAUGHT exceptions (DevTools Debugger.setPauseOnExceptions 'all'), and at the end the whole
//   database table by table (counts, money sums, rows; only ids/timestamps/tokens normalised, never numbers).
// usage: WORKER=<bundle> node tests/golden/snap.mjs <label> [roles]     → tests/golden/out/<label>/
// compare two runs: node tests/golden/cmp.mjs <labelA> <labelB>
const FAKE_NOW = Date.UTC(2026, 10, 15, 6, 30); // fixed day: 2026-11-15 10:00 Tehran
process.env.FAKE_NOW = String(FAKE_NOW);
{ const RD = Date, t0 = RD.now(), now = () => FAKE_NOW + (RD.now() - t0); globalThis.Date = class extends RD { constructor(...a) { super(...(a.length ? a : [now()])) } static now() { return now() } }; }
// same random sequence every run (patient names, national ids, uuids made by the test helpers)
let s = 20261115; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 }; Math.random = rnd;
const nc = (await import('node:crypto')).default; let uc = 0; nc.randomUUID = () => { uc++; const x = (uc.toString(16)).padStart(12, '0'); return `00000000-0000-4000-8000-${x}` };
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const label = process.argv[2]; if (!label) { console.log('usage: WORKER=<bundle> node snap.mjs <label> [roles]'); process.exit(2); }
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out', label); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const { h, W, PW, login } = await import('../dm5/lib.mjs'); const { seed } = await import('../dm5/seed.mjs');
const R = await seed(); console.log('seeded', Object.keys(R).length, 'scenarios');
const ROLES = (process.argv[3] || 'staff,doctor,consultant,surgery,manager,accountant,inventory').split(',');
const VIEWS = [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]];
const BROWSER_CLOCK = `(() => { const RD = Date, t0 = RD.now(), base = ${FAKE_NOW}, now = () => base + (RD.now() - t0);
  window.Date = class extends RD { constructor(...a) { super(...(a.length ? a : [now()])) } static now() { return now() } }; })();`;
const SKIP = /خروج|حذف|پاک|انصراف|لغو|ترخیص|ثبت|ذخیره|چاپ|PDF|اکسل|تأیید|بستن صندوق|ارسال|نیامد|انجام شد/;
const trace = []; const ev = (o) => trace.push(o); let shotN = 0;
const normBody = b => { try { const j = JSON.parse(b); delete j.password; delete j.sendId; delete j.t; return j } catch (e) { return String(b || '').slice(0, 200) } };
for (const role of ROLES) for (const [vn, vp] of VIEWS) {
  const pg = await login(role); await pg.setViewportSize(vp); await pg.addInitScript(BROWSER_CLOCK); await pg.reload({ waitUntil: 'load' }); await W(1800);
  let where = role + '/' + vn;
  // the reload may show the login again (password not remembered) → log in like the harness does
  if (await pg.$('#lg_pw') && await pg.isVisible('#lg_pw').catch(() => false)) { await pg.click(`.role[data-lrole="${role}"]`).catch(() => { }); await pg.fill('#lg_pw', PW[role]); await pg.keyboard.press('Enter'); await W(1800); }
  const cdp = await pg.context().newCDPSession(pg); await cdp.send('Debugger.enable'); await cdp.send('Debugger.setPauseOnExceptions', { state: 'all' });
  cdp.on('Debugger.paused', async e => { const d = e.data && (e.data.description || e.data.value) || e.reason; ev({ k: 'caught', where, msg: String(d).split('\n')[0].slice(0, 200) }); try { await cdp.send('Debugger.resume') } catch (x) { } });
  pg.on('pageerror', e => ev({ k: 'pageerror', where, msg: e.message.slice(0, 200) }));
  pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text())) ev({ k: 'console', where, msg: m.text().slice(0, 200) }) });
  pg.on('dialog', d => { ev({ k: 'dialog', where, msg: d.message().slice(0, 120) }); d.dismiss().catch(() => { }) });
  pg.on('request', r => { if (r.method() === 'POST') { const b = normBody(r.postData()); ev({ k: 'req', where, action: b && b.action, body: b }) } });
  const shot = async name => { const f = String(++shotN).padStart(4, '0') + '-' + (role + '-' + vn + '-' + name).replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 80) + '.png';
    await W(150); await pg.screenshot({ path: path.join(OUT, 'shots', f), fullPage: false, animations: 'disabled', caret: 'hide' }).catch(e => ev({ k: 'shotfail', where, msg: e.message.slice(0, 120) })); };
  await shot('home');
  const tiles = await pg.evaluate(() => typeof tileList === 'function' ? tileList().map(t => t.k) : []).catch(() => []);
  for (const t of tiles) { where = role + '/' + vn + '/' + t;
    await pg.evaluate(k => { try { dirty = false; goTile(k) } catch (e) { console.error('goTile ' + k + ' ' + e.message) } }, t).catch(e => ev({ k: 'eval', where, msg: e.message.slice(0, 120) })); await W(900); await shot(t);
    const n = await pg.evaluate(skip => { const re = new RegExp(skip); const vis = e => !!(e.offsetParent || e.getClientRects().length) && !e.closest('[hidden]') && !e.closest('#tiles,.appbar,#nav,#dm4Nav');
      window.__C = [...document.querySelectorAll('[data-id],[data-open],[data-sd] button,.qc,.list>li,.list>.card,.list>button,[data-tk],[data-aid],.seg button,.chips .chip')].filter(vis).filter(e => !re.test(e.innerText || '')).slice(0, 4); return window.__C.length }, SKIP.source).catch(() => 0);
    for (let i = 0; i < n; i++) { const lab = await pg.evaluate(i => { const e = window.__C[i]; if (!e || !e.isConnected) return ''; const s = (e.innerText || '').replace(/\s+/g, ' ').slice(0, 30); e.click(); return s || 'item' }, i).catch(() => ''); if (!lab) continue;
      where = role + '/' + vn + '/' + t + '/' + i; await W(700); await shot(t + '-' + i);
      await pg.evaluate(() => { try { document.querySelectorAll('.sheet:not([hidden]) [data-close],.sheet:not([hidden]) .x,.sheet:not([hidden]) .shx').forEach(b => b.click()); dirty = false } catch (e) { } }).catch(() => { }); await pg.keyboard.press('Escape').catch(() => { });
      const inForm = await pg.evaluate(() => !document.getElementById('viewForm').hidden || !document.getElementById('viewSurg').hidden).catch(() => false);
      if (inForm) { await pg.evaluate(k => { try { dirty = false; goTile(k) } catch (e) { } }, t).catch(() => { }); await W(600);
        await pg.evaluate(skip => { const re = new RegExp(skip); const vis = e => !!(e.offsetParent || e.getClientRects().length) && !e.closest('[hidden]') && !e.closest('#tiles,.appbar,#nav,#dm4Nav');
          window.__C = [...document.querySelectorAll('[data-id],[data-open],[data-sd] button,.qc,.list>li,.list>.card,.list>button,[data-tk],[data-aid],.seg button,.chips .chip')].filter(vis).filter(e => !re.test(e.innerText || '')).slice(0, 4) }, SKIP.source).catch(() => { }); } } }
  await cdp.detach().catch(() => { }); await pg.context().close(); console.log(role, vn, 'tiles', tiles.length, 'shots so far', shotN);
}
// ---- the database, table by table
const tables = h.sql("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").map(r => r.name);
const MONEY = /^(amount|total|cost|price|paid|sum|net|disc|share|fee|tariff|left|remain|due_amount|cash|value|qty|count|n)$/i;
const ID = /^(id|plan|task|lid|aid|sid|tok|token|ph|pk|salt|by_id|sendId|t|at|created|updated|doneAt|ts|time_at|modified)$/i;
const normV = (k, v) => ID.test(k) && typeof v === 'string' ? '#' : (ID.test(k) && typeof v === 'number' && v > 1e12 ? '#t' : v);
const normS = s => typeof s === 'string' ? s.replace(/\bp2\$\d+\$[0-9a-f]+\$[0-9a-f]+/g, '#pw').replace(/\b[0-9a-f]{64}\b/g, '#h').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '#u').replace(/#u-[0-9a-z]{6,9}\b/g, '#u-#t').replace(/\b20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z\b/g, '#ts').replace(/\b1[7-9]\d{11}\b/g, '#t') : s;
const db = {};
for (const t of tables) { const rows = h.sql(`select * from "${t}"`); const cols = rows[0] ? Object.keys(rows[0]) : [];
  const sums = {}; for (const c of cols) if (MONEY.test(c)) sums[c] = rows.reduce((a, r) => a + (Number(r[c]) || 0), 0);
  const norm = rows.map(r => JSON.stringify(Object.fromEntries(cols.map(c => [c, normS(normV(c, r[c]))])))).sort();
  db[t] = { count: rows.length, sums, rows: norm };
}
fs.writeFileSync(path.join(OUT, 'db.json'), JSON.stringify(db, null, 1));
fs.writeFileSync(path.join(OUT, 'trace.json'), JSON.stringify(trace.map(e => e.body ? { ...e, body: JSON.parse(normS(JSON.stringify(e.body))) } : e), null, 1));
const sums = Object.fromEntries(Object.entries(db).filter(([, v]) => Object.keys(v.sums).length).map(([k, v]) => [k, v.sums]));
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ label, worker: process.env.WORKER, workerMd5: crypto.createHash('md5').update(fs.readFileSync(process.env.WORKER)).digest('hex'), shots: shotN,
  errors: trace.filter(e => e.k !== 'req').length, requests: trace.filter(e => e.k === 'req').length, tables: Object.fromEntries(Object.entries(db).map(([k, v]) => [k, v.count])), money: sums }, null, 1));
console.log('GOLDEN', label, 'shots', shotN, 'requests', trace.filter(e => e.k === 'req').length, 'errors', trace.filter(e => e.k !== 'req').length, '→', OUT);
await h.stop(); process.exit(0);
