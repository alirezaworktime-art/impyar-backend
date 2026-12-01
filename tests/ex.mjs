// test harness (rebuilt 2026-11-20 for rt7): fresh DB + the bundle in WORKER, Chrome via playwright-core
import { fileURLToPath } from 'node:url'; import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
export const PW = { staff: 'tstaff1xx', doctor: 'tdoc1xxxx', consultant: 'tcons1xxx', manager: 'tmgr1xxxx', oclin: 'toclin1xx', surgery: 'tsurg1xxx', accountant: 'tacc1xxxx', inventory: 'tinv1xxxx' };
export const W = ms => new Promise(r => setTimeout(r, ms));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-')), app = path.join(dir, 'app'); fs.mkdirSync(app);
fs.copyFileSync(process.env.WORKER, path.join(app, 'worker.js'));
const port = 20000 + Math.floor(Math.random() * 2000), db = path.join(dir, 'd.db');
const p = spawn(process.execPath, ['--no-warnings', fileURLToPath(new URL('./srv.mjs', import.meta.url))], { env: { ...process.env, APP_DIR: app, DB_FILE: db, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; p.stdout.on('data', d => log += d); p.stderr.on('data', d => log += d);
for (let i = 0; i < 150 && !/listening/.test(log); i++) await W(100);
const url = `http://127.0.0.1:${port}/`;
const call = async (role, action, body = {}) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, password: role ? PW[role] : undefined, ...body }) })).json();
await call(null, 'ping');
{ const s = new DatabaseSync(db); for (const [r, pw] of Object.entries(PW)) s.prepare('INSERT OR REPLACE INTO kv (k, v, t) VALUES (?, ?, 0)').run('pw:' + r, sha('ipk|' + pw)); s.close() }
const sql = q => { const d = new DatabaseSync(db); try { return d.prepare(q).all() } finally { d.close() } };
const today = () => new Intl.DateTimeFormat('fa-IR-u-nu-latn-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const b = await chromium.launch({ executablePath: process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome'), args: ['--no-sandbox'] });
export const h = { url, call, sql, log: () => log, stop: async () => { try { await b.close() } catch (e) { } p.kill('SIGTERM') },
  asst: 'خانم آهنگران', city: 'تهران', ref: 'اینستاگرام',
  add: async (name, extra = {}) => { const id = crypto.randomUUID(); const patient = Object.assign({ name, nid: String(1000000000 + Math.floor(Math.random() * 8999999999)), date: today(), phone: '0913' + String(1000000 + Math.floor(Math.random() * 8999999)), age: '40', asst: 'خانم آهنگران', city: 'تهران', ref: 'اینستاگرام', note: '', med: {} }, extra);
    const r = await call('staff', 'queueAdd', { id, patient }); if (!r || r.ok === false) throw new Error('queueAdd ' + JSON.stringify(r)); return id },
  state: id => { const o = sql(`select status, queue from plans where id='${id}'`)[0]; return o ? `q=${o.queue} st=${o.status}` : 'GONE' } };
export async function login(role) { const cx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'fa-IR' }); const pg = await cx.newPage();
  await pg.goto(url, { waitUntil: 'load' }); await W(800); await pg.click(`.role[data-lrole="${role}"]`); await W(200); await pg.fill('#lg_pw', PW[role]); await pg.keyboard.press('Enter'); await W(1800); return pg }
// click the smallest visible clickable element whose text matches
export async function diffClick(pg, re) { const ok = await pg.evaluate(([src, fl]) => { const re = new RegExp(src, fl); const vis = e => !!(e.offsetParent || e.getClientRects().length) && !e.closest('[hidden]');
  const L = [...document.querySelectorAll('button,a,summary,[role="button"],[data-id],[data-tile],.tile,.qc,.card,li,label')].filter(e => vis(e) && re.test((e.innerText || e.textContent || '').trim()));
  if (!L.length) return false; L.sort((a, c) => (a.innerText || '').length - (c.innerText || '').length); L[0].click(); return true }, [re.source, re.flags]);
  if (!ok) throw new Error('diffClick: nothing matches ' + re); }
export const openSheets = pg => pg.evaluate(() => [...document.querySelectorAll('.sheet:not([hidden])')].map(s => s.id));
export const A = null;
process.on('exit', () => { try { p.kill('SIGTERM') } catch (e) { } });
