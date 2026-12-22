/* ---------- lab3: departments without active staff are open to every lab login; clinic scan step closes itself ---------- */
async function listUnstaffedLabDepartments(db) { const D = await loadLabDefinitions(db), cov = new Set(); D.staff.filter(s => s.active).forEach(s => (s.depts || []).forEach(x => cov.add(Number(x)))); return D.depts.filter(d => !cov.has(d.id)).map(d => d.id); }
const L3_SCAN = /اسکن\s*(کلینیک|کیلینیک|دهانی)/;
async function closeClinicScanStep(db, lid) {
  try {
    const l = await db.prepare('SELECT * FROM labs WHERE id=?').bind(String(lid || '')).first(); if (!l || l.st !== 'making') return;
    const steps = await listLabSteps(db, l.id), d = parse(l.data, {}) || {};
    const S = steps.filter(s => s.st === 'pend' && L3_SCAN.test(String(s.dname || '')) && isLabStepAvailable(steps, s, 'making')); if (!S.length) return;
    const f = await db.prepare(`SELECT by FROM lab_file WHERE lab=? AND del=0 AND done=1 AND role<>'lab' ORDER BY at LIMIT 1`).bind(l.id).first();
    if (d.meth !== 'scan' && !f) return;
    const now = nowIso(), who = tcut(d.doc || (f && f.by) || 'کلینیک', 60), ops = S.map(s => db.prepare(`UPDATE lab_step SET st='done', done_by='clinic', done_name=?, done_at=?, acc_by='clinic', acc_name=?, acc_at=?, note=? WHERE id=? AND st='pend'`).bind(who, now, who, now, f ? 'فایل اسکن از کلینیک رسید' : 'قالب‌گیری با اسکن دیجیتال در کلینیک', s.id));
    await db.batch(ops); const o2 = []; await saveCurrentLabStep(db, l, d, o2, { st: '', at: now, by: who, note: 'مرحله‌ی «' + S.map(s => s.dname).join('، ') + '» خودکار انجام شد (اسکن کلینیک)', lab: 0 }); o2.push(bump(db)); await db.batch(o2);
  } catch (e) { console.error('l2AutoScan', e && e.message); }
}
const getStepWaitingSince = (steps, s, l) => steps.filter(x => x.idx < s.idx && (x.part || '') === (s.part || '') && x.done_at && !(x.grp && x.grp === s.grp)).map(x => x.done_at).sort().pop() || l.created;
