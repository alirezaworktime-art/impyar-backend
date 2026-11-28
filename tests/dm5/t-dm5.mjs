// t-dm5: every patient scenario through the real server actions (seed.mjs) — nobody is lost, appointments and money stay right.
// WORKER=<dm5 bundle or later> node t-dm5.mjs
const { h, PW, plan, tasks, appts, pays, refunds, held, day, J, sid, mk, pay } = await import('./lib.mjs'); const { seed } = await import('./seed.mjs');
let bad = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) bad++ };
const R = await seed(); ok(Object.keys(R).length === 26, 'all 26 scenario patients were made with the real actions');
const bal = async id => (await h.call('consultant', 'queueOpen', { id })).bal || {};
const open = id => tasks(id).filter(t => !t.done).map(t => t.kind);
// 1. nobody is lost: every patient who is not «انصراف» is held by a queue, an open task, a future appointment or a lab item
for (const [k, id] of Object.entries(R)) { const q = plan(id).queue || ''; if (q === 'lost') continue; ok(held(id).length > 0, `${k}: held by ${held(id).join(', ') || 'NOTHING'}`) }
// 2. balances
const WANT = { wait: [0, 0], book: [26e6, 0], lostPaid: [-5e6, 5e6], undo: [21e6, 0], noSurg: [0, 0], inSurg: [0, 0], part: [0, 0], stop: [-13e6, 13e6], more: [4e6, 0], less: [-13e6, 0], chq: [26e6, 0], over: [0, 0], appt: [26e6, 0], noshow: [26e6, 0], lostRf: [-26e6, 0], reopen: [16e6, 0], lostBack: [21e6, 0], two: [0, 0], debt: [26e6, 0], heal: [0, 0], lab: [0, 0], tryin: [0, 0], fail1: [0, 0], failAll: [0, 0], pause: [0, 0], und: [26e6, 0] };
for (const [k, [rest, credit]] of Object.entries(WANT)) { const b = await bal(R[k]); ok(b.rest === rest && b.credit === credit, `${k}: balance rest ${b.rest} credit ${b.credit}`) }
ok((await bal(R.less)).rfOpen === 13e6 && (await bal(R.lostRf)).rfOpen === 26e6 && (await bal(R.over)).rfPaid === 5e6, 'refunds: open 13,000,000 and 26,000,000; paid 5,000,000');
// 3. stages, tasks and appointments
ok(plan(R.lostPaid).queue === 'lost' && open(R.lostPaid).join() === 'paylost', 'انصراف با پیش‌پرداخت: reception has the «paylost» task');
ok(plan(R.undo).queue === 'done' && open(R.undo).join() === 'book', 'انصراف برگردانده شد: back to booking, no stale «paylost» task [' + open(R.undo) + ']');
ok(plan(R.lostBack).queue === 'waiting' && !open(R.lostBack).includes('paylost'), 'انصراف → دوباره به پزشک: no stale «paylost» task [' + open(R.lostBack) + ']');
ok(plan(R.noSurg).queue === 'done' && open(R.noSurg).join() === 'book', 'جراحی انجام نشد: back to booking with a task');
ok(plan(R.part).queue === 'surgpart' && open(R.part).includes('book'), 'جراحی ناتمام: next session must be booked');
ok(plan(R.stop).queue === 'surgdone' && plan(R.stop).settle === 'pending' && !open(R.stop).includes('book'), 'ناتمام بسته شد: settlement pending, no booking task');
ok(plan(R.more).settle === 'pending' && !(await h.call('staff', 'discharge', { id: R.more, care: true })).ok, 'هزینه‌ی بیشتر: discharge waits for the settlement');
ok(plan(R.less).settle === 'done' && refunds(R.less).length === 1, 'هزینه‌ی کمتر: settled with one refund');
ok(open(R.chq).includes('collect') && pays(R.chq)[0].st === 'bounce', 'چک برگشتی: reception has the «collect» task');
ok(appts(R.appt).filter(a => a.st === 'set' && a.kind === 'surg').length === 1 && !open(R.appt).includes('book'), 'نوبت جراحی: one appointment, booking task closed');
ok(appts(R.noshow).filter(a => a.st === 'set').length === 0 && open(R.noshow).includes('book'), 'نیامد: booking task is back');
ok(appts(R.reopen).filter(a => a.st === 'set').length === 0 && plan(R.reopen).queue === 'waiting' && pays(R.reopen).length === 1, 'بازنگری: surgery appointment cancelled, payment kept');
ok(plan(R.two).surgN === 2 && plan(R.two).queue === 'surgdone' && !plan(R.two).settle, 'دو جلسه: finished, nothing to settle');
ok(open(R.debt).includes('collect'), 'بدهکار ترخیص‌شده: «collect» task');
ok(open(R.lab).includes('labready') && h.sql(`select count(*) n from labs where plan='${R.lab}' and st='new'`)[0].n === 1, 'نزد لابراتوار: lab item + booking task');
ok(open(R.fail1).includes('pfail') && open(R.fail1).includes('impr'), 'شکست یک پایه: removal task, the rest goes on');
ok(open(R.failAll).includes('book') && !open(R.failAll).includes('impr') && !appts(R.failAll).some(a => a.st === 'set' && a.kind === 'impr'), 'شکست همه: re-implant booking, impression cancelled');
ok(open(R.pause).includes('pcall') && !appts(R.pause).some(a => a.st === 'set' && a.kind === 'impr'), 'توقف: call-back task, impression appointment on hold');
for (const id of [R.lostPaid, R.lostRf]) ok(!appts(id).some(a => a.st === 'set'), 'انصراف: no appointment left');
// 4. came back from «انصراف» with an OPEN refund → reception is told; amounts untouched
{ const before = JSON.stringify([pays(R.lostRf), refunds(R.lostRf).map(r => [r.amount, r.st])]); const o = plan(R.lostRf);
  const r = await h.call('staff', 'queueReopen', { id: R.lostRf, patient: { name: o.name, nid: o.nid, date: J(o.data).h.date, phone: '09131112233', age: '40', asst: h.asst, city: 'تهران', ref: 'اینستاگرام', note: '', med: {} } });
  const t = tasks(R.lostRf).find(x => x.kind === 'collect' && !x.done); ok(r.ok && t && /استرداد باز 26000000/.test(t.info), 'انصراف و استرداد → بازگشت: task «استرداد باز …» for reception');
  ok(JSON.stringify([pays(R.lostRf), refunds(R.lostRf).map(r => [r.amount, r.st])]) === before, 'payments and the refund are untouched');
  const c = await h.call('consultant', 'fx4RefundCancel', { rid: refunds(R.lostRf)[0].id, note: 'بیمار برگشت' }); const b = await bal(R.lostRf); ok(c.ok && b.rest === 0 && b.rfOpen === 0 && !tasks(R.lostRf).some(x => x.kind === 'collect' && !x.done), 'refund cancelled → balance settled and the task closes (rest ' + b.rest + ')') }
// 5. a patient who was never «انصراف» is not touched by the new code
{ const id = R.ctl = await mk('کنترل'); await pay(id, 1e6); const t0 = JSON.stringify(tasks(id)); const o = plan(id); await h.call('staff', 'queueReopen', { id, patient: { name: o.name, nid: o.nid, date: J(o.data).h.date, phone: '09131112233', age: '40', asst: h.asst, city: 'تهران', ref: 'اینستاگرام', note: '', med: {} } }); ok(!tasks(id).some(t => t.kind === 'collect' || t.kind === 'paylost'), 'control: no extra task for an ordinary re-plan') }
// 6. the books
const m = await h.call('manager', 'm1Rep', { from: day(-1), to: day(1) }); const P = h.sql("select coalesce(sum(amount),0) s from pays where st='ok' and kind<>'chq'")[0].s;
ok(m.rcv.total === P && P === 421e6, 'مالی: دریافتی = جمع پرداخت‌های وصول‌شده (' + m.rcv.total + ')');
{ let s = 0; for (const r of m.debt.rows) s += r.rest; const ids = Object.values(R); let w = 0; for (const id of ids) { const b = await bal(id); const o = plan(id); if (b.rest > 0 && (b.treated || b.paid > 0 || b.bounce > 0)) w += b.rest } ok(m.debt.total === s && s === w, 'مالی: بدهی بیماران = جمع مانده‌ی تک‌تک پرونده‌ها (' + m.debt.total + ' / ' + w + ')') }
await h.call('accountant', 'finSync', {}); const tr = await h.call('accountant', 'finTrial', { from: day(-400), to: day(1) }); const dr = tr.rows.reduce((a, r) => a + r.dr + r.odr, 0), cr = tr.rows.reduce((a, r) => a + r.cr + r.ocr, 0);
ok(tr.ok && dr === cr && dr > 0, 'حسابداری: تراز آزمایشی تراز است (' + dr + ' = ' + cr + ')');
const c = await h.call('manager', 'cashDay', { day: day(0) }); ok(c.cashIn === 421e6 && c.cashOut === 6.5e6 && c.expected === c.cashIn - c.cashOut, 'صندوق روز: ورودی − خروجی = نقد مورد انتظار (' + c.expected + ')');
// 7. the prosthesis path to delivery: at every step the patient is held; after delivery the recall tasks open
{ const { sess } = await import('./lib.mjs'); const id = await mk('ق۱ تا تحویل'); await pay(id, 26e6); await h.call('consultant', 'toSurgery', { id }); await h.call('surgery', 'surgSave', { id, ...sess(true, 26e6) }); await h.call('staff', 'fxFile', { id, file: '6001' }); await h.call('staff', 'discharge', { id, care: true });
  const stage = () => (J(plan(id).pros, {}) || {}).stage, labs = () => h.sql(`select id, st from labs where plan='${id}' order by created`); const path = [stage()]; let lost = 0;
  let r = await h.call('surgery', 'prosSess', { id, work: 'impr', sameDay: 1, by: 'دکتر سارا رهنما', pt: { LR6: 'a', LL6: 'a' } }); path.push(stage()); if (!held(id).length) lost++;
  for (let n = 0; n < 8 && stage() !== 'done'; n++) { for (const l of labs().filter(l => !['done', 'cancel', 'ready'].includes(l.st))) { await h.call('staff', 'lb', { op: 'arrived', lid: l.id }); path.push(stage()); if (!held(id).length) lost++ }
    r = await h.call('surgery', 'prosSess', { id, work: stage() === 'deliv' ? 'deliv' : 'rabt', result: 'ok', by: 'دکتر سارا رهنما', pt: { LR6: 'a', LL6: 'a' } }); if (!r.ok) break; path.push(stage()); if (!held(id).length) lost++ }
  ok(stage() === 'done' && lost === 0 && labs().every(l => l.st === 'done'), 'پروتز تا تحویل: ' + path.join(' → ') + ' — held at every step, all lab items closed');
  ok(open(id).includes('recall') && open(id).includes('pweek') && (await bal(id)).rest === 0, 'بعد از تحویل: recall and one-week check are open; nothing owed') }
// 8. edges of money entry
{ const id = await mk('ق۶ لبه‌ها'); ok(!(await pay(id, -5)).ok && !(await pay(id, 'abc')).ok && !(await pay(id, 99999999999999)).ok && pays(id).length === 0, 'a negative, textual or absurd amount is refused');
  await pay(id, 26e6); await h.call('consultant', 'toSurgery', { id }); await h.call('surgery', 'surgSave', { id, ...(await import('./lib.mjs')).sess(true, 31e6) });
  const r = await h.call('consultant', 'settleDone', { id, pays: [{ kind: 'cash', amount: 3e6, part: 's' }], waive: { amount: 2e6, note: 'تخفیف مدیر' }, sendId: sid() }); const b = await bal(id); ok(r.ok && plan(id).settle === 'done' && b.rest === 0 && b.waived === 2e6 && b.paid === 29e6, 'هزینه‌ی بیشتر با ۳ میلیون دریافت و ۲ میلیون بخشودگی: settled, rest 0');
  ok(!(await h.call('surgery', 'surgSave', { id, ...(await import('./lib.mjs')).sess(true, 31e6) })).ok && plan(id).surgN === 1, 'a finished surgery is not saved a second time') }
console.log(bad ? 'FAILED ' + bad : 'ALL OK'); await h.stop(); process.exit(bad ? 1 : 0);
