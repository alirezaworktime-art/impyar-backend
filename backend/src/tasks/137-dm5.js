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
