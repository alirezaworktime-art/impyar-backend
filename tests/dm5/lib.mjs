import fs from 'node:fs'; import crypto from 'node:crypto';
export const X = await import('../ex.mjs'); export const { h, W, PW, login, diffClick } = X;
export const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 864e5));
export const J = (v, d) => { try { return JSON.parse(v) } catch (e) { return d } };
const BASE = JSON.parse(fs.readFileSync(new URL('./base-plan.json', import.meta.url)));
const q = v => v == null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
export const plan = id => h.sql(`select * from plans where id='${id}'`)[0];
export const tasks = id => h.sql(`select id, kind, due, done, info, note from tasks where plan='${id}' order by created`);
export const appts = id => h.sql(`select id, kind, day, time, st, task from appts where plan='${id}' order by created`);
export const pays = id => h.sql(`select id, kind, part, amount, st, due from pays where plan='${id}' order by at`);
export const refunds = id => h.sql(`select * from refunds where plan='${id}'`);
export const held = id => { const o = plan(id), qq = o.queue || ''; const t = tasks(id).filter(x => !x.done).map(x => 'task:' + x.kind), a = appts(id).filter(x => x.st === 'set' && x.day >= day(0)).map(x => 'appt:' + x.kind), l = h.sql(`select st from labs where plan='${id}' and st in ('new','recv','making','redo')`).map(() => 'lab');
  return [...(['waiting', 'reviewing', 'consult', 'consulting', 'surgery', 'surgpart', 'undecided'].includes(qq) ? ['queue:' + qq] : []), ...(qq === 'surgdone' && !(J(o.surg, {}) || {}).dis ? ['discharge'] : []), ...t, ...a, ...l] };
// a confirmed, signed plan (2 implants, 26,000,000, brand ir) through the real «confirm» action
export async function mk(name, opt = {}) { const id = crypto.randomUUID(), o = { ...BASE, id, name, nid: String(1000000000 + Math.floor(Math.random() * 8999999999)) };
  const d = J(o.data, {}); d.h.name = name; d.h.nid = o.nid; d.brand = 'ir'; if (d.pay) delete d.pay.blater; o.data = JSON.stringify(d);
  const K = Object.keys(o); h.sql(`INSERT INTO plans (${K.join(',')}) VALUES (${K.map(k => q(o[k])).join(',')})`);
  if (opt.raw) return id;
  const r = await h.call('consultant', 'confirm', { record: { id, name, nid: o.nid, total: o.total, jalali: d.h.date, data: d }, next: opt.next || 'book', sendId: crypto.randomUUID() });
  if (!r.ok) throw new Error('confirm ' + JSON.stringify(r)); h.sql(`UPDATE plans SET sign='test' WHERE id='${id}'`); return id }
export const pay = (id, amount, kind = 'cash', extra = {}) => h.call('consultant', 'payAdd', { id, pay: { kind, amount, part: 's', by: 'مشاور', ...extra }, sendId: crypto.randomUUID() });
export const sess = (finish, actual, planned = 26000000, imp = { LR6: { b: 'نمونه', sys: '', d: '4', l: '10' }, LL6: { b: 'نمونه', sys: '', d: '4', l: '10' } }) => ({ finish, actual, planned, brand: 'ir', session: { by: 'دکتر آرش نیک‌منش', asst: '', unc: 3, fu: ['week', 'suture'], at: new Date().toISOString(), s: {}, imp } });
export const sid = () => crypto.randomUUID();
export const snap = id => { const o = plan(id), sg = J(o.surg, {}) || {}; return { q: o.queue, st: o.status, total: o.total, settle: o.settle || '', surgN: o.surgN, act: sg.actual, diff: sg.diff, dis: !!sg.dis, pays: pays(id).map(p => `${p.kind}:${p.amount}:${p.st}`).join(','), refunds: refunds(id).map(r => `${r.amount}:${r.st}`).join(','), tasks: tasks(id).filter(t => !t.done).map(t => t.kind).join(','), appts: appts(id).filter(a => a.st === 'set').map(a => a.kind + '@' + a.day).join(','), held: held(id).join(',') } };
