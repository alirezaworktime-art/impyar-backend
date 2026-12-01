// Compare two golden runs (tests/golden/out/<A> vs <B>): screenshots (exact bytes), requests the UI sent, errors, database
// (counts, money sums, normalised rows). Writes out/<A>-vs-<B>.html (side by side for every differing screenshot).
// usage: node tests/golden/cmp.mjs <A> <B>      exit 0 = identical, 1 = differences
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out'), [A, B] = process.argv.slice(2);
if (!A || !B) { console.log('usage: node cmp.mjs <A> <B>'); process.exit(2); }
const rd = (l, f) => JSON.parse(fs.readFileSync(path.join(OUT, l, f), 'utf8'));
const md5 = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
let bad = 0; const say = (ok, t) => { console.log((ok ? 'same   ' : 'DIFF   ') + t); if (!ok) bad++ };
// screenshots
const sa = fs.readdirSync(path.join(OUT, A, 'shots')), sb = new Set(fs.readdirSync(path.join(OUT, B, 'shots')));
const diffShots = [], onlyA = sa.filter(f => !sb.has(f)), onlyB = [...sb].filter(f => !sa.includes(f));
for (const f of sa) if (sb.has(f) && md5(path.join(OUT, A, 'shots', f)) !== md5(path.join(OUT, B, 'shots', f))) diffShots.push(f);
say(!diffShots.length && !onlyA.length && !onlyB.length, `screenshots: ${sa.length} vs ${sb.size}, ${diffShots.length} differ, ${onlyA.length} only in ${A}, ${onlyB.length} only in ${B}`);
diffShots.slice(0, 30).forEach(f => console.log('         ' + f)); onlyA.slice(0, 10).forEach(f => console.log('  only ' + A + ': ' + f)); onlyB.slice(0, 10).forEach(f => console.log('  only ' + B + ': ' + f));
// requests and errors
const ta = rd(A, 'trace.json'), tb = rd(B, 'trace.json');
const poll = e => e.body && e.body.action === 'queue' && 'ver' in e.body; /* timer-driven background poll: not a UI action */
const reqs = t => t.filter(e => e.k === 'req' && !poll(e)).map(e => e.where + ' ' + JSON.stringify(e.body)), errs = t => t.filter(e => e.k !== 'req').map(e => e.k + ' ' + e.where + ' ' + e.msg);
const ra = reqs(ta), rb = reqs(tb); let firstReq = -1; for (let i = 0; i < Math.max(ra.length, rb.length); i++) if (ra[i] !== rb[i]) { firstReq = i; break; }
say(firstReq < 0, `requests: ${ra.length} vs ${rb.length}` + (firstReq >= 0 ? `, first difference at #${firstReq}:\n    ${A}: ${(ra[firstReq] || '(none)').slice(0, 300)}\n    ${B}: ${(rb[firstReq] || '(none)').slice(0, 300)}` : ''));
const ea = errs(ta), eb = errs(tb), newE = eb.filter(e => !ea.includes(e)), goneE = ea.filter(e => !eb.includes(e));
say(!newE.length, `errors / caught exceptions: ${ea.length} vs ${eb.length}, ${newE.length} new in ${B}, ${goneE.length} gone`); newE.slice(0, 20).forEach(e => console.log('    new: ' + e.slice(0, 240)));
// database
const da = rd(A, 'db.json'), db = rd(B, 'db.json');
for (const t of [...new Set([...Object.keys(da), ...Object.keys(db)])].sort()) { const x = da[t], y = db[t];
  if (!x || !y) { say(false, `table ${t}: only in ${x ? A : B}`); continue; }
  const sumOk = JSON.stringify(x.sums) === JSON.stringify(y.sums), rowsOk = JSON.stringify(x.rows) === JSON.stringify(y.rows);
  if (x.count !== y.count || !sumOk || !rowsOk) { say(false, `table ${t}: rows ${x.count} vs ${y.count}` + (sumOk ? '' : `, MONEY ${JSON.stringify(x.sums)} vs ${JSON.stringify(y.sums)}`) + (rowsOk ? '' : ', row content differs'));
    if (!rowsOk) { const sx = new Set(x.rows), sy = new Set(y.rows); x.rows.filter(r => !sy.has(r)).slice(0, 2).forEach(r => console.log('    -' + r.slice(0, 260))); y.rows.filter(r => !sx.has(r)).slice(0, 2).forEach(r => console.log('    +' + r.slice(0, 260))); } } }
if (!Object.keys(da).some(t => { const y = db[t]; return !y || y.count !== da[t].count || JSON.stringify(y.sums) !== JSON.stringify(da[t].sums) || JSON.stringify(y.rows) !== JSON.stringify(da[t].rows) })) say(true, `database: ${Object.keys(da).length} tables identical (counts, money sums, rows)`);
// side-by-side report
const rel = (l, f) => path.posix.join(l, 'shots', f);
fs.writeFileSync(path.join(OUT, `${A}-vs-${B}.html`), `<!doctype html><meta charset="utf-8"><title>${A} vs ${B}</title><style>body{font:14px system-ui;margin:16px}figure{display:flex;gap:8px;margin:0 0 24px}img{max-width:49%;border:1px solid #999}h3{margin:12px 0 4px}</style>
<h1>${A} vs ${B}: ${diffShots.length} differing screenshots</h1>` + diffShots.map(f => `<h3>${f}</h3><figure><img src="${rel(A, f)}" loading="lazy"><img src="${rel(B, f)}" loading="lazy"></figure>`).join(''));
console.log(bad ? `\n${bad} area(s) DIFFER — report: ${path.join(OUT, A + '-vs-' + B + '.html')}` : '\nGOLDEN IDENTICAL'); process.exit(bad ? 1 : 0);
