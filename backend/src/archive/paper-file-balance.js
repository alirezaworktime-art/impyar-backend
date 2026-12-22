/* balance of a v6 paper file: implied (unknown) earlier payments when the file says settled / gives the remaining debt */
/* M1 + B1: the implied earlier payment of a paper file is fixed from the payments made before the file was entered;
   payments made later lower the debt (a settled file then shows a credit) */
/* m41b (owner, 2026-11-17): a paper file whose earlier payments are more than its cost after discount leaves the patient in credit
   (the owner's new rule; it replaces the 22 Aban rule that raised the file total to the payments). Only when the file neither says «حساب تسویه است»
   nor gives a remaining debt: those two still fix the balance the file states. */
async function syncPaperFileBalance(db, id) {
  const o = await getRow(db, String(id || '')); if (!o) return; const d = parse(o.data, {}) || {}, a = d.arc; if (!a || !a.v6) return;
  const entry = tehranDay(a.at || o.createdAt) || tehranDay();
  const p = await db.prepare(`SELECT kind, amount, st, at FROM pays WHERE plan=? AND st<>'del'`).bind(o.id).all();
  let paid = 0; for (const x of p.results) { if (!(x.kind === 'arc' || tehranDay(x.at) < entry)) continue; const v = Number(x.amount) || 0; if (x.st === 'ok') paid += v; else if (x.st === 'wait' && x.kind === 'chq') paid += v; }
  const net = Number(a.net) || 0, rem = a.rem == null || a.rem === '' ? null : Number(a.rem) || 0;
  const stated = !!a.settled || rem != null;
  const imp = a.settled ? Math.max(0, net - paid) : rem != null ? Math.max(0, net - paid - rem) : 0, want = paid + (!a.settled && rem != null ? rem : 0), vt = Math.max(net - imp, stated && want > net ? want : 0), over = vt - (net - imp);
  if (a.imp === imp && a.vt === vt && (Number(a.over) || 0) === over && (d.fx4c || Number(o.total) === vt)) return;
  a.imp = imp; a.vt = vt; a.over = over;
  const ops = [db.prepare('UPDATE plans SET data=?, updatedAt=? WHERE id=?').bind(JSON.stringify(d), nowIso(), o.id), bump(db)];
  if (!d.fx4c) ops.push(db.prepare('UPDATE plans SET total=? WHERE id=?').bind(vt, o.id));
  await db.batch(ops); FIN_FP = ''; FIN_SYNC_AT = 0;
}
/* the accounting vouchers of a v6 paper file: debt = cost − discount (discount on 4201 like the accountant's invoice), implied settlement */
function addPaperFileVouchers(want, o, d) {
  const a = d.arc || {}, cost = Number(a.cost) || 0, dc = Number(a.dc) || 0, dd = Number(a.dd) || 0, net = cost - dc - dd, imp = Number(a.imp) || 0, day = isDay(a.day) ? a.day : tehranDay(), party = partyOfPlan(o.id);
  const L = []; if (net > 0) L.push({ acc: '1106', dr: net, party, pname: o.name }); if (dc + dd) L.push({ acc: '4201', dr: dc + dd, note: 'تخفیف پرونده‌ی کاغذی — کلینیک ' + dc + ' / پزشک ' + dd }); if (cost) L.push({ acc: '3103', cr: cost });
  want.push(['arcc', o.id, [cost, dc, dd, day].join('|'), cost > 0 ? { day, desc: 'بدهی قبلی بیمار (پرونده‌ی کاغذی) — ' + (o.name || ''), lines: L } : null]);
  want.push(['arcc', o.id + ':s', imp + '|' + day, imp > 0 ? { day, desc: 'تسویه‌ی قبلی طبق پرونده‌ی کاغذی — ' + (o.name || ''), lines: [{ acc: '3103', dr: imp }, { acc: '1106', cr: imp, party, pname: o.name }] } : null]);
  { const over = Number(a.over) || 0; want.push(['arcc', o.id + ':o', over + '|' + day, over > 0 ? { day, desc: 'پرداخت قبلی بیشتر از تعرفه‌ی امروز (پرونده‌ی کاغذی) — ' + (o.name || ''), lines: [{ acc: '1106', dr: over, party, pname: o.name }, { acc: '3103', cr: over }] } : null]); }
}