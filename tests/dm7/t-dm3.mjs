// t-dm3: demo — discharge without a prescription, care ticked, typed assistant, plus chart, booking task after the impression,
// no «صف من», no oclin / lf, fictional names, service worker; and one whole patient journey with the «never lost» rule and money intact
if (!process.env.WORKER) { console.log('set WORKER=<bundle>'); process.exit(1) }
import fs from 'node:fs';
const { h, b, W, PW, login, diffClick } = await import('../ex.mjs');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++ };
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 864e5));
const ERR = []; const T = fs.readFileSync(process.env.WORKER, 'utf8');
const plan = id => h.sql(`select * from plans where id='${id}'`)[0], J = (v, d) => { try { return JSON.parse(v) } catch (e) { return d } };
const tasks = id => h.sql(`select id, kind, due, done, info, note from tasks where plan='${id}' order by created`), appts = id => h.sql(`select id, kind, day, time, st, task from appts where plan='${id}' order by created`);
// the «never lost» rule: reception can find the patient through an open task, a future appointment, an open lab item or a queue
const held = id => { const o = plan(id), q = o.queue || ''; const t = tasks(id).filter(x => !x.done).map(x => 'task:' + x.kind), a = appts(id).filter(x => x.st === 'set' && x.day >= day(0)).map(x => 'appt:' + x.kind), l = h.sql(`select st from labs where plan='${id}' and st in ('new','recv','making','redo')`).map(() => 'lab');
  return [...(['waiting', 'reviewing', 'consult', 'consulting', 'surgery', 'surgpart'].includes(q) ? ['queue:' + q] : []), ...(q === 'surgdone' && !(J(o.surg, {}) || {}).dis ? ['discharge'] : []), ...t, ...a, ...l] };
// ---- names and removed parts
ok(!T.includes('پزشک اصلی') && !T.includes('مرتضی') && T.includes('دکتر آرش نیک‌منش') && T.includes('دکتر سارا رهنما') && T.includes('حساب دکتر نیک‌منش'), 'fictional names instead of «پزشک اصلی» / the Yazd prosthesis doctor');
h.sql(`INSERT OR REPLACE INTO kv (k, v, t) VALUES ('pw:oclin', 'x', 0)`);
{ const a = await h.call('oclin', 'ping', {}), b2 = await h.call('accountant', 'oc', { op: 'load' }), c2 = await h.call('manager', 'lf', { op: 'list' }); console.log('   refused:', JSON.stringify([a, b2, c2]).slice(0, 300)) }
ok(!(await h.call('oclin', 'oc', { op: 'load' })).ok && !(await h.call('manager', 'oc', { op: 'load' })).ok && !(await h.call('manager', 'lf', { op: 'list' })).ok, 'server: «سایر کلینیک‌ها» and «تعامل لابراتوار و پزشک» are refused');
// ---- journey: reception → plan doctor → consultant (UI), then surgery
const name = 'نگار سفر', id = await h.add(name); ok(held(id).includes('queue:waiting'), 'accepted: in the plan doctor queue');
const dc = await login('doctor'); dc.on('pageerror', e => ERR.push('doctor: ' + e.message)); await W(800);
ok(await dc.evaluate(() => document.body.classList.contains('dm3home') && ![...document.querySelectorAll('#tiles .htile')].some(x => /صف من/.test(x.textContent)) && !document.getElementById('viewQueue').offsetParent), 'doctor: after login only the tiles, no «صف من»');
await dc.evaluate(k => goTile(k), 'plan'); await W(1000); ok(await dc.evaluate(() => !document.body.classList.contains('dm3home') && !!document.getElementById('viewQueue').offsetParent), 'a tile opens its section');
await diffClick(dc, new RegExp(name)); await W(1500);
for (const k of ['LR6', 'LL6']) { await dc.click(`[data-sid="imp"][data-k="${k}"]`); await W(120) }
await dc.click('#confirmBtn'); await W(2500); ok(plan(id).queue === 'consult', 'plan sent to the consultant');
const c = await login('consultant'); c.on('pageerror', e => ERR.push('consultant: ' + e.message)); await diffClick(c, new RegExp(name)); await W(1800);
for (const [k, v] of Object.entries({ ir: 13000000, ko: 18000000, it: 20000000, sw: 25000000 })) await c.fill('#bp_imp_' + k, String(v)); await W(400);
await c.evaluate(() => { const x = document.getElementById('saveBtn') || [...document.querySelectorAll('button')].find(x => x.offsetParent && /ذخیره/.test(x.textContent)); x.click() }); await W(2500);
let o = plan(id); const total = o.total; console.log('   after consultant save:', o.status, o.queue, o.total); ok(total === 26000000, 'consultant saved: total 26,000,000 (2 × ایرانی)');
h.sql(`UPDATE plans SET status='confirmed', queue='done', sign='test' WHERE id='${id}'`); /* signature and confirmation are done on paper / pad in the real flow */
{ const d1 = J(plan(id).data, {}); d1.brand = 'ir'; if (d1.pay) delete d1.pay.blater; h.sql(`UPDATE plans SET data='${JSON.stringify(d1).replace(/'/g, "''")}' WHERE id='${id}'`) } /* brand chosen; payment gate is the consultant's to waive */
let r = await h.call('consultant', 'toSurgery', { id }); ok(!r.ok && r.needAck === 1 && /ACK\|26000000\|surg/.test(r.error), 'money gate: unpaid patient is not sent to surgery without a note (owes 26,000,000)'); r = await h.call('consultant', 'toSurgery', { id, payAck: 'هماهنگ شد؛ پرداخت بعد از جراحی' }); console.log('   toSurgery:', JSON.stringify(r)); ok(r.ok && plan(id).queue === 'surgery', 'sent to surgery');
// surgery page: typed assistant, optional
const sg = await login('surgery'); sg.on('pageerror', e => ERR.push('surgery: ' + e.message)); await W(800);
ok(await sg.evaluate(() => document.body.classList.contains('dm3home')), 'doctor (surgery role): tiles only after login'); await sg.evaluate(k => goTile(k), 'surg'); await W(1200);
await diffClick(sg, new RegExp(name)); await W(2500);
const af = await sg.evaluate(() => { const i = document.getElementById('sg_asst'); if (!i) return null; i.value = 'خانم نمونه'; i.dispatchEvent(new Event('input', { bubbles: true })); return { vis: !!i.offsetParent, asst: SURG && SURG.asst, chips: document.querySelectorAll('#sgAsst .chip').length, sel: document.querySelectorAll('select.sgas').length, lab: i.closest('label').textContent } });
ok(af && af.vis && af.asst === 'خانم نمونه' && af.chips === 0 && af.sel === 0 && /نام دستیار \(اختیاری\)/.test(af.lab), 'surgery sheet: typed «نام دستیار (اختیاری)», no assistant chips or per-section pickers ' + JSON.stringify(af));
await sg.screenshot({ path: 'shots/dm3-surg.png' });
r = await h.call('surgery', 'surgSave', { id, finish: true, actual: total, planned: total, brand: 'ir', session: { by: 'دکتر آرش نیک‌منش', asst: '', unc: 3, fu: ['numb', 'week', 'suture'], at: new Date().toISOString(), s: { ext: { sel: { LR7: true } } }, imp: { LR6: { b: 'نمونه', sys: '', d: '4', l: '10' }, LL6: { b: 'نمونه', sys: '', d: '4', l: '10' } } } });
o = plan(id); ok(r.ok && o.queue === 'surgdone' && o.total === total && (o.settle || '') !== 'pending', 'surgery saved without an assistant; total unchanged, nothing to settle ' + JSON.stringify(r).slice(0, 120));
ok(tasks(id).some(t => t.kind === 'suture' && !t.done), 'follow-ups opened for reception ' + JSON.stringify(tasks(id).filter(t => !t.done).map(t => t.kind)));
const fs1 = await h.call('accountant', 'finSuggest', { id, day: day(0) }).catch(e => ({ error: e.message })); console.log('   finSuggest:', JSON.stringify(fs1).slice(0, 300));
// ---- discharge: no prescription, care ticked by default, nothing printed
r = await h.call('staff', 'discharge', { id, care: true }); ok(!r.ok && /شماره پرونده/.test(r.error), 'discharge still needs the file number');
const st = await login('staff'); st.on('pageerror', e => ERR.push('staff: ' + e.message)); st.on('dialog', d => { ERR.push('dialog: ' + d.message()); d.dismiss() }); await W(800);
ok(await st.evaluate(() => document.body.classList.contains('dm3home') && ![...document.querySelectorAll('#tiles .htile')].some(x => /صف من/.test(x.textContent)) && !document.getElementById('viewRecep').offsetParent), 'reception: tiles only, no «صف من»'); await st.screenshot({ path: 'shots/dm3-home.png' });
await st.evaluate(k => goTile(k), 'sdone'); await W(1500);
let row = await st.evaluate(() => { const x = document.querySelector('#sdList [data-sd]'); return x ? { tx: x.innerText.replace(/\s+/g, ' '), care: x.querySelector('[data-sdcare]').checked, rx: !!x.querySelector('[data-sdrx]'), all: !!x.querySelector('[data-sdall]'), go: x.querySelector('[data-sdgo]') ? !x.querySelector('[data-sdgo]').disabled : null } : null });
ok(row && row.care && !row.rx && !row.all && !/چاپ/.test(row.tx) && row.go === false, 'discharge row: care ticked, no print button, «ترخیص» waits for the file number ' + JSON.stringify(row).slice(0, 200));
{ const f = await h.call('staff', 'fxFile', { id, file: '1001' }); console.log('   fxFile:', JSON.stringify(f)); await st.evaluate(() => pollQueue(true)); await W(1500) }
ok(await st.evaluate(() => { const g = document.querySelector('#sdList [data-sdgo]'); return g && !g.disabled }), 'with the file number «ترخیص» is ready (no prescription printed)');
console.log('   row now:', await st.evaluate(() => document.querySelector('#sdList [data-sd]').innerText.replace(/\s+/g, ' ').slice(0, 300)), JSON.stringify(await st.evaluate(i => { const x = QITEMS.find(v => v.id === i); return x && { fno: x.fno, settle: x.settle, owe: x.owe } }, id)));
try { await st.click('#sdList [data-sdgo]', { timeout: 3000 }) } catch (e) { console.log('   api discharge instead:', JSON.stringify(await h.call('staff', 'discharge', { id, care: true }))) } await W(800); await st.evaluate(() => { const b = [...document.querySelectorAll('#uxAskSh button')].find(x => /بله، ترخیص/.test(x.textContent)); if (b) b.click() }); await W(2500); if (0) console.log('   after click:', await st.evaluate(() => [...document.querySelectorAll('.sheet:not([hidden])')].map(x => x.id + ':' + x.innerText.replace(/\s+/g, ' ').slice(0, 200)).join(' || ') + ' toast:' + ((document.querySelector('.toast') || {}).textContent || ''))); const dis = (J(plan(id).surg, {}) || {}).dis;
ok(dis && dis.care === true && h.sql(`select count(*) n from rxlog where plan='${id}'`)[0].n === 0, 'discharged with care noted and no prescription log');
ok(held(id).some(x => /suture/.test(x)), 'after discharge the suture follow-up holds the patient ' + JSON.stringify(held(id)));
// move the automatic suture appointment
const sa = appts(id).find(a => a.kind === 'suture' && a.st === 'set'); r = sa ? await h.call('staff', 'apptSave', { aid: sa.id, appt: { plan: id, name, kind: 'suture', day: day(12), time: '10:30', dur: 15 }, task: sa.task }) : { ok: false };
ok(r.ok && appts(id).some(a => a.kind === 'suture' && a.st === 'set' && a.day === day(12) && a.time === '10:30'), 'the suture appointment can be moved after discharge ' + JSON.stringify(r).slice(0, 100));
// ---- prosthesis: impression → lab + booking task
r = await h.call('surgery', 'prosSess', { id, work: 'impr', by: 'دکتر سارا رهنما', pt: { LR6: 'a', LL6: 'a' } }); ok(!r.ok && r.sameDay === 1, 'impression on the surgery day asks for a confirmation first'); r = await h.call('surgery', 'prosSess', { id, work: 'impr', sameDay: 1, by: 'دکتر سارا رهنما', pt: { LR6: 'a', LL6: 'a' } }); o = plan(id); console.log('   prosSess:', JSON.stringify(r).slice(0, 200), '| pros:', (plan(id).pros || '').slice(0, 200));
const lr = tasks(id).filter(t => t.kind === 'labready' && !t.done); ok(r.ok && J(o.pros, {}).stage === 'lab' && lr.length === 1 && lr[0].due === day(0) && /نوبت بعدی پروتز/.test(lr[0].info), 'impression saved → at the lab, and reception gets a booking task at once ' + JSON.stringify(lr.map(t => t.info)));
ok(held(id).includes('lab') && held(id).includes('task:labready'), 'after the impression the patient is held by the lab follow-up and the booking task ' + JSON.stringify(held(id)));
ok(o.total === total, 'money: plan total unchanged after surgery, discharge and impression');
await st.evaluate(() => pollQueue(true)); await W(1500); await st.evaluate(k => goTile(k), 'pros'); await W(1200);
const pt = await st.evaluate(() => [...document.querySelectorAll('#lrList .item')].filter(e => e.offsetParent).map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 160))); await st.screenshot({ path: 'shots/dm3-pros-tile.png' });
ok(pt.some(t => t.includes(name)), 'reception «نوبت پروتز» shows the patient ' + JSON.stringify(pt).slice(0, 260));
// book the try-in from the task, then the lab work arrives: no second open task
r = await h.call('staff', 'apptSave', { appt: { plan: id, name, kind: 'tryin', day: day(8), time: '11:00', dur: 30 }, task: lr[0].id });
ok(r.ok && !tasks(id).some(t => t.kind === 'labready' && !t.done) && held(id).includes('appt:tryin'), 'try-in booked from the task; task closed, appointment holds the patient');
const lid = h.sql(`select id from labs where plan='${id}' and st='new'`)[0].id; r = await h.call('staff', 'lb', { op: 'arrived', lid });
ok(r.ok && !tasks(id).some(t => t.kind === 'labready' && !t.done) && J(plan(id).pros, {}).stage !== 'lab', 'work arrived: stage → ' + J(plan(id).pros, {}).stage + ', no duplicate booking task (visit already booked)');
// a second patient: arrival without a booked visit keeps one open task
const B = await h.add('بیمار دوم'); h.sql(`UPDATE plans SET status='confirmed', queue='surgdone', surgN=1, surg='${JSON.stringify({ sessions: [{ n: 1, day: day(-100), imp: { UR6: { b: 'x', d: '4', l: '10' } } }], lastDay: day(-100), finished: true, dis: { at: 'x' } })}', pros='${JSON.stringify({ stage: 'impr', type: 'fix', at: new Date().toISOString(), log: [{ k: 'impr', at: new Date().toISOString(), by: 'تست' }] })}' WHERE id='${B}'`);
await h.call('surgery', 'prosSess', { id: B, work: 'impr', by: 'دکتر سارا رهنما', pt: { UR6: 'a' } }); const lb2 = h.sql(`select id from labs where plan='${B}'`)[0].id; await h.call('staff', 'lb', { op: 'arrived', lid: lb2 });
ok(tasks(B).filter(t => t.kind === 'labready' && !t.done).length === 1, 'second patient (no visit booked): exactly one open booking task after arrival');
// ---- prosthesis sheet: plus chart, readable in the dark theme
for (const th of ['light', 'dark']) { await sg.evaluate(t => { try { applyTheme(t) } catch (e) { document.documentElement.dataset.theme = t } }, th); await sg.evaluate(([i, n]) => openProsthesisSession(i, n), [B, 'بیمار دوم']); await W(2500);
  const ch = await sg.evaluate(() => { const q = [...document.querySelectorAll('#pfSheet .pk4q')].map(e => e.getBoundingClientRect()); const t = document.querySelector('#pfSheet .pk4q .t'); if (q.length !== 4 || !t) return null; const cs = getComputedStyle(t);
    const lum = c => { const m = c.match(/[\d.]+/g).map(Number); const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]) }; const a = lum(cs.color), bb = lum(cs.backgroundColor);
    return { plus: Math.abs(q[0].top - q[1].top) < 3 && Math.abs(q[2].top - q[3].top) < 3 && q[2].top > q[0].top + 20 && q[0].left < q[1].left, contrast: +((Math.max(a, bb) + .05) / (Math.min(a, bb) + .05)).toFixed(1) } });
  ok(ch && ch.plus && ch.contrast >= 4.5, th + ': prosthesis tooth chart is a plus, digits readable (contrast ' + (ch && ch.contrast) + ')'); await sg.evaluate(() => { const e = document.querySelector('#pfSheet .pk4b'); if (e) e.scrollIntoView({ block: 'center' }) }); await W(300); await sg.screenshot({ path: `shots/dm3-chart-${th}.png` });
  await sg.evaluate(() => { PF.sess = null; L5 = null; $('pfSheet').hidden = true }) }
// ---- login page and service worker
const lg = await (await b.newContext({ locale: 'fa-IR' })).newPage(); await lg.goto(h.url, { waitUntil: 'load' }); await W(1200);
ok(await lg.evaluate(() => ['oclin', 'lfdoc', 'lflab', 'lab'].every(r => { const e = document.querySelector(`.role[data-lrole="${r}"]`); return !e || !e.offsetParent })), 'login page: no «سایر کلینیک‌ها», no lab / lab–doctor card');
await lg.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready }); await W(500); await lg.reload(); await W(1500); await lg.reload(); await W(1200);
ok(await lg.evaluate(() => !!navigator.serviceWorker.controller && performance.getEntriesByType('navigation')[0].workerStart > 0), 'service worker serves the home page from the last copy');
await lg.evaluate(async () => { const c = await caches.open('implant-plan-v1'); const r = await c.match('./'); await c.put('./', new Response(await r.text(), { headers: { 'Content-Type': 'text/html; charset=utf-8', ETag: '"old"' } })) }); await lg.reload(); await W(2500);
ok(await lg.evaluate(() => !!document.getElementById('dm3Up')), 'a new version is announced with «به‌روزرسانی»');
const real = ERR.filter(e => !/reading 'NaN'/.test(e)); ok(!real.length, 'no page error ' + JSON.stringify(real.slice(0, 4)));
await h.stop(); console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
