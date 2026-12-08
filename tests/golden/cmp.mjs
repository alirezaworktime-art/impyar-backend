// Compare two golden runs (tests/golden/out/<A> vs <B>): screenshots (exact bytes; a differing one is measured with pxdiff),
// the visible text of every screen, requests the UI sent (and, for flows, the server's answer), errors / caught exceptions /
// question sheets, database (counts, money sums, normalised rows). When <A>.flows and <B>.flows exist (flows.mjs), they are
// compared the same way, plus each step's own request, its answer and money fingerprint. Writes out/<A>-vs-<B>.html (side by
// side for every differing screenshot).
// usage: node tests/golden/cmp.mjs <A> <B> [--noise <noise.json>] [--json <diffs.json>]
//        node tests/golden/cmp.mjs <A>.flows <B>.flows ...      only the flows runs
//   --noise  differences listed there (tool noise measured by x2.mjs: same bundle run twice) are reported as «noise» and do not
//            fail; a listed screenshot counts as noise only while its pixel difference stays inside the recorded box and delta.
//            noise.json "patterns" ([{ tag, area, key, why }], written by hand, kept by x2.mjs) cover noise classes that land on a
//            different tile each run: tag equal, area only 'errors', key a regular expression matched against the WHOLE key
//            (anchored), and it may only match caught exceptions ('caught ...'); a page error or console error is never a pattern.
//   Never noise, whatever noise.json says (common.mjs neverNoise): database money sums, row counts, a missing table / run / file /
//            step, an incomplete run (summary.json without complete: true), a broken flow step (in either run, even if both
//            match), a flow step's money fingerprint or its own request not sent, the visible text of a screen (texts.json),
//            a screenshot in only one run, ask / dialog / flow / shotfail / eval events (also when GONE), any request that is
//            not a known read (common.mjs READ); a database difference can be noise only row by row (the exact normalised row).
//            Screens: a listed box over 2 % of the screen also needs max delta <= 64 (common.mjs screenNoiseOk).
//   --json   also write every difference found as JSON (x2.mjs uses it to make noise.json)
// exit 0 = identical (or only listed noise), 1 = differences, 2 = usage
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { pxDiff } from './pxdiff.mjs'; import { isPoll, neverNoise, screenNoiseOk, NOISY_ERRORS, READ, actKey } from './common.mjs';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out'), args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v };
const noiseFile = opt('--noise'), jsonOut = opt('--json'), [A, B] = args;
if (!A || !B || (noiseFile !== null && !noiseFile) || (jsonOut !== null && !jsonOut)) { console.log('usage: node cmp.mjs <A> <B> [--noise <noise.json>] [--json <diffs.json>]'); process.exit(2); }
const NOISE = noiseFile ? JSON.parse(fs.readFileSync(path.resolve(noiseFile), 'utf8')) : { screens: {}, items: [] }, NOISY = new Set(NOISE.items || []);
// hand-written noise classes (noise.json "patterns": [{ tag, area: 'errors', key, why }]): tag/area equal, key = anchored regular expression
const PAT = (NOISE.patterns || []).map(p => { if (!p.tag || p.area !== 'errors' || !p.key) { console.log('noise.json: pattern ignored (needs tag, area errors, key): ' + JSON.stringify(p)); return null } return { ...p, rx: new RegExp('^(?:' + p.key + ')$'), hits: 0 } }).filter(Boolean);
// a pattern only ever covers caught exceptions: page errors, console errors, asks, dialogs and notes never match one
const patOf = (tag, area, key) => /^caught /.test(key) ? PAT.find(p => p.tag === tag && p.area === area && p.rx.test(key)) : undefined;
// noise.json "movingReads" (hand written, kept by x2.mjs): known READ actions (or action:op) the page sends from a timer or a
// throttled background load, so WHICH row they land on depends on timing. Their 'where' is compared at role/view level only
// (staff/desk/* instead of staff/desk/plan/3); the body and the count are still compared exactly. A write is never accepted here.
const MOVING = new Set((NOISE.movingReads || []).filter(a => { if (READ.has(a)) return true; console.log('noise.json: movingReads entry ignored (not a known read, common.mjs READ): ' + a); return false }));
const isN = (tag, area, key, count) => { if (neverNoise(tag, area, key)) return false; if (NOISY.has(tag + '|' + area + '|' + key)) return true; const p = patOf(tag, area, key); if (p && count) p.hits++; return !!p };
const has = (l, f) => fs.existsSync(path.join(OUT, l, f)), rd = (l, f) => JSON.parse(fs.readFileSync(path.join(OUT, l, f), 'utf8'));
const md5 = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
// timer-driven background polls (the page's prio:'poll' calls) are not UI actions: every 'queue', and 'invGet' / 'labList' with a version
const poll = e => isPoll(e.body);
const bag = L => { const m = new Map(); for (const k of L) m.set(k, (m.get(k) || 0) + 1); return m };
const minus = (x, y) => { const X = bag(x), Y = bag(y), o = []; for (const [k, n] of X) for (let i = 0; i < n - (Y.get(k) || 0); i++) o.push(k); return o };
const ALL = []; let bad = 0, noisy = 0; const shotRows = [];
// one difference: noise if listed, else a failure (info = reported only, never fails)
function item(tag, area, key, text, info) { const id = tag + '|' + area + '|' + key, isNoise = isN(tag, area, key, 1); const o = { tag, area, key, id, text, info: !!info, noise: isNoise }; ALL.push(o); if (!info && !isNoise) bad++; if (isNoise) noisy++; return o }
const say = (st, t) => console.log((st === 'same' ? 'same   ' : st === 'noise' ? 'noise  ' : st === 'info' ? 'info   ' : 'DIFF   ') + t);
const status = list => list.every(x => x.info) ? (list.some(x => !x.info) ? 'DIFF' : list.length ? 'info' : 'same') : list.filter(x => !x.info).every(x => x.noise) ? 'noise' : 'DIFF';
const show = (list, n = 20) => list.filter(x => !x.noise).slice(0, n).forEach(x => console.log('    ' + x.text.slice(0, 300)));
async function run(a, b, tag) {
  console.log(`\n== ${tag}: ${a} vs ${b}`);
  // ---- a run must be complete: every output file in both runs, and summary.json (written last) says complete: true
  { const L = []; for (const f of ['summary.json', 'shots', 'texts.json', 'trace.json', 'steps.json'])
      if (has(a, f) !== has(b, f)) L.push(item(tag, 'run', 'missing:' + f, `${f} missing in ${has(a, f) ? b : a}`));
    for (const l of [a, b]) { let ok = false; try { ok = rd(l, 'summary.json').complete === true } catch (e) { } if (!ok) L.push(item(tag, 'run', 'incomplete:' + (l === a ? 'a' : 'b'), `${l}: run incomplete (no summary.json with complete: true; it died, or it is from an older tool)`)) }
    if (L.length) { say('DIFF', `run files: ${L.length} problem(s)`); show(L) } }
  // ---- screenshots
  if (has(a, 'shots') && has(b, 'shots')) {
    const sa = fs.readdirSync(path.join(OUT, a, 'shots')), sb = new Set(fs.readdirSync(path.join(OUT, b, 'shots'))), L = [];
    const diff = sa.filter(f => sb.has(f) && md5(path.join(OUT, a, 'shots', f)) !== md5(path.join(OUT, b, 'shots', f)));
    for (const f of sa.filter(f => !sb.has(f))) L.push(item(tag, 'screens', 'only-a:' + f, `only in ${a}: ${f}`));
    for (const f of [...sb].filter(f => !sa.includes(f))) L.push(item(tag, 'screens', 'only-b:' + f, `only in ${b}: ${f}`));
    const px = diff.length ? await pxDiff(diff.map(f => [path.join(OUT, a, 'shots', f), path.join(OUT, b, 'shots', f)])) : [];
    diff.forEach((f, i) => { const p = px[i], nz = (NOISE.screens || {})[tag + '/' + f];
      // noise only inside the recorded box (+8 px) with max delta <= max(recorded, 8); never a size change, never a box over
      // MAX_BOX_SHARE of the screen, and a box over BIG_BOX_SHARE only with a small delta (common.mjs screenNoiseOk)
      const [w, hh] = String(p.size).split(' ')[0].split('x').map(Number), mxOk = nz ? Math.max(nz.mx, 8) : 0;
      const inside = p.n > 0 && !!p.box && screenNoiseOk(p.box, p.mx, w, hh) && !!nz && !!nz.box && screenNoiseOk(nz.box, mxOk, w, hh) && p.mx <= mxOk
        && p.box[0] >= nz.box[0] - 8 && p.box[1] >= nz.box[1] - 8 && p.box[2] <= nz.box[2] + 8 && p.box[3] <= nz.box[3] + 8;
      const id = tag + '|screens|' + f; ALL.push({ tag, area: 'screens', key: f, id, text: `${f}  ${p.n} px, max delta ${p.mx}/255, box ${JSON.stringify(p.box)}` + (nz && !inside ? '  (listed as noise, but outside its recorded box/delta)' : ''), px: p, noise: inside });
      if (inside) noisy++; else bad++; L.push(ALL.at(-1)); shotRows.push({ a, b, f, noise: inside, p }) });
    say(status(L), `screenshots: ${sa.length} vs ${sb.size}, ${diff.length} differ (${L.filter(x => x.noise).length} listed noise)`); show(L, 30);
  }
  // ---- the visible text of each screen (exact; snap.mjs masks clock times only): never noise
  if (has(a, 'texts.json') && has(b, 'texts.json')) {
    const xa = rd(a, 'texts.json'), xb = rd(b, 'texts.json'), L = [];
    for (const f of Object.keys(xa).filter(f => f in xb && xa[f] !== xb[f])) { const p = xa[f], q = xb[f]; let i = 0; while (i < p.length && p[i] === q[i]) i++;
      const ctx = t => JSON.stringify(t.slice(Math.max(0, i - 60), i + 100)); L.push(item(tag, 'text', f, `${f}: visible text differs at char ${i}: ${ctx(p)} vs ${ctx(q)}`)); }
    say(status(L), `screen texts: ${Object.keys(xa).length} vs ${Object.keys(xb).length}, ${L.length} differ`); show(L, 30);
  }
  // ---- requests and errors
  if (has(a, 'trace.json') && has(b, 'trace.json')) {
    const ta = rd(a, 'trace.json'), tb = rd(b, 'trace.json');
    const W = e => e.where + (e.role ? '@' + e.role : '');
    const WR = e => MOVING.has(actKey(e.body)) ? e.where.split('/').slice(0, 2).join('/') + '/*' + (e.role ? '@' + e.role : '') : W(e);
    const reqs = t => t.filter(e => e.k === 'req' && !poll(e)).map(e => WR(e) + ' ' + JSON.stringify(e.body) + (e.res !== undefined ? ' => ' + e.res : ''));
    const errs = t => t.filter(e => e.k !== 'req').map(e => e.k + ' ' + W(e) + ' ' + e.msg);
    const ra = reqs(ta), rb = reqs(tb), L = [];
    for (const k of minus(ra, rb)) L.push(item(tag, 'requests', k, `- ${a} only: ${k}`));
    for (const k of minus(rb, ra)) L.push(item(tag, 'requests', k, `+ ${b} only: ${k}`));
    let first = -1; const fa = ra.filter(k => !isN(tag, 'requests', k)), fb = rb.filter(k => !isN(tag, 'requests', k)); for (let i = 0; i < Math.max(fa.length, fb.length); i++) if (fa[i] !== fb[i]) { first = i; break; }
    if (!L.some(x => !x.noise) && first >= 0) L.push(item(tag, 'requests', 'order', `same requests, different order from #${first}: ${(fa[first] || '').slice(0, 160)} | ${(fb[first] || '').slice(0, 160)}`, true));
    say(status(L), `requests: ${ra.length} vs ${rb.length}, ${L.length} differ (${L.filter(x => x.noise).length} listed noise)` + (first >= 0 && L.some(x => !x.noise) ? `, first difference (noise left out) at #${first}:\n    ${a}: ${(fa[first] || '(none)').slice(0, 300)}\n    ${b}: ${(fb[first] || '(none)').slice(0, 300)}` : '')); show(L);
    const ea = errs(ta), eb = errs(tb), E = [];
    for (const k of minus(eb, ea)) E.push(item(tag, 'errors', k, `new in ${b}: ${k}`));
    // gone in B: only a page error / console error / caught exception may be gone as info; a question sheet (ask), dialog, flow
    // note or failed shot that is gone is a real difference (a removed confirmation before a refund or an approval must fail)
    for (const k of minus(ea, eb)) E.push(item(tag, 'errors', k, `gone in ${b}: ${k}`, NOISY_ERRORS.test(k)));
    say(status(E), `errors / caught exceptions / question sheets: ${ea.length} vs ${eb.length}, ${E.filter(x => !x.info).length} new in ${b} or gone (ask/dialog/note), ${E.filter(x => x.info).length} errors gone (${E.filter(x => x.noise).length} listed noise)`); show(E.filter(x => !x.info));
  }
  // ---- each flow step: never broken (in either run), its own request sent and answered ok, and the money fingerprint after it
  if (has(a, 'steps.json') && has(b, 'steps.json')) {
    const sa = rd(a, 'steps.json'), sb = rd(b, 'steps.json'), L = [], byName = l => Object.fromEntries(l.map(s => [s.step, s]));
    const xa = byName(sa), xb = byName(sb), brk = s => !!((s.missing || []).length || (s.notOk || []).length);
    for (const n of [...new Set([...Object.keys(xa), ...Object.keys(xb)])]) { const x = xa[n], y = xb[n];
      // a broken step fails even when it is broken the same way in both runs: that write path is then not protected at all
      for (const [s, l] of [[x, a], [y, b]]) if (s && brk(s)) L.push(item(tag, 'steps', n + ':broken:' + (l === a ? 'a' : 'b'), `step ${n} BROKEN in ${l}: own request missing ${JSON.stringify(s.missing)}, not answered ok ${JSON.stringify(s.notOk || [])}`));
      if (!x || !y) { L.push(item(tag, 'steps', n + ':exists', `step ${n} only in ${x ? a : b}`)); continue; }
      if (JSON.stringify(x.missing) !== JSON.stringify(y.missing) || JSON.stringify(x.notOk || []) !== JSON.stringify(y.notOk || [])) L.push(item(tag, 'steps', n + ':sent', `step ${n}: its own request missing ${JSON.stringify(x.missing)} vs ${JSON.stringify(y.missing)}, not ok ${JSON.stringify(x.notOk || [])} vs ${JSON.stringify(y.notOk || [])}`));
      if (JSON.stringify(x.money) !== JSON.stringify(y.money)) { const d = Object.keys({ ...x.money, ...y.money }).filter(k => JSON.stringify(x.money[k]) !== JSON.stringify(y.money[k]));
        L.push(item(tag, 'steps', n + ':money', `step ${n}: MONEY after the step ` + d.map(k => `${k} ${JSON.stringify(x.money[k])} vs ${JSON.stringify(y.money[k])}`).join('; '))); } }
    say(status(L), `flow steps: ${sa.length} vs ${sb.length}, ${sa.filter(brk).length} broken in ${a}, ${sb.filter(brk).length} broken in ${b}, ${L.length} differ`); show(L);
  }
  // ---- database
  if (has(a, 'db.json') && has(b, 'db.json')) {
    const da = rd(a, 'db.json'), db = rd(b, 'db.json'), L = [];
    for (const t of [...new Set([...Object.keys(da), ...Object.keys(db)])].sort()) { const x = da[t], y = db[t];
      if (!x || !y) { L.push(item(tag, 'db', t + ':exists', `table ${t}: only in ${x ? a : b}`)); continue; }
      const sumOk = JSON.stringify(x.sums) === JSON.stringify(y.sums), rowsOk = JSON.stringify(x.rows) === JSON.stringify(y.rows);
      if (!sumOk) L.push(item(tag, 'db', t + ':money', `table ${t}: MONEY ${JSON.stringify(x.sums)} vs ${JSON.stringify(y.sums)}`));
      if (x.count !== y.count) L.push(item(tag, 'db', t + ':count', `table ${t}: rows ${x.count} vs ${y.count}`));
      if (!rowsOk) { const ox = minus(x.rows, y.rows), oy = minus(y.rows, x.rows); // one item per differing row (exact normalised row)
        for (const r of ox) L.push(item(tag, 'db', t + ':row-:' + r, `table ${t}: row only in ${a}: ${r.slice(0, 260)}`));
        for (const r of oy) L.push(item(tag, 'db', t + ':row+:' + r, `table ${t}: row only in ${b}: ${r.slice(0, 260)}`)); } }
    say(status(L), `database: ${Object.keys(da).length} tables` + (L.length ? `, ${L.length} differences (${L.filter(x => x.noise).length} listed noise)` : ' identical (counts, money sums, rows)')); show(L);
  }
}
// <A>.flows <B>.flows given directly = compare only the flows runs
const onlyFlows = A.endsWith('.flows') && B.endsWith('.flows');
const pairs = [[A, B, onlyFlows ? 'flows' : 'snap']]; if (!onlyFlows && has(A + '.flows', 'db.json') && has(B + '.flows', 'db.json')) pairs.push([A + '.flows', B + '.flows', 'flows']);
if (!has(A, 'db.json') && !has(B, 'db.json')) pairs.shift();
if (!pairs.length) { console.log(`nothing to compare: no out/${A}[.flows] and out/${B}[.flows]`); process.exit(2); }
for (const [a, b, tag] of pairs) { if (!has(a, 'db.json') || !has(b, 'db.json')) { item(tag, 'run', 'missing', `run missing: ${has(a, 'db.json') ? b : a}`); say('DIFF', `run missing: ${has(a, 'db.json') ? b : a}`); continue; } await run(a, b, tag); }
if (!onlyFlows && has(A + '.flows', 'db.json') !== has(B + '.flows', 'db.json')) { item('flows', 'run', 'missing', 'flows run only for ' + (has(A + '.flows', 'db.json') ? A : B)); say('DIFF', 'flows run only for ' + (has(A + '.flows', 'db.json') ? A : B)); }
// side-by-side report
const rel = (l, f) => path.posix.join(l, 'shots', f);
fs.writeFileSync(path.join(OUT, `${A}-vs-${B}.html`), `<!doctype html><meta charset="utf-8"><title>${A} vs ${B}</title><style>body{font:14px system-ui;margin:16px}figure{display:flex;gap:8px;margin:0 0 24px}img{max-width:49%;border:1px solid #999}h3{margin:12px 0 4px}.n{color:#888}</style>
<h1>${A} vs ${B}: ${shotRows.length} differing screenshots (${shotRows.filter(r => r.noise).length} listed noise)</h1>` + shotRows.map(r => `<h3 class="${r.noise ? 'n' : ''}">${r.f}${r.noise ? ' (noise)' : ''} — ${r.p.n} px, max ${r.p.mx}, box ${JSON.stringify(r.p.box)}</h3><figure><img src="${rel(r.a, r.f)}" loading="lazy"><img src="${rel(r.b, r.f)}" loading="lazy"></figure>`).join(''));
for (const p of PAT) if (p.hits) console.log(`noise  pattern ${p.tag}|${p.area}|${p.key}: ${p.hits} difference(s) — ${p.why}`);
if (jsonOut) fs.writeFileSync(path.resolve(jsonOut), JSON.stringify({ a: A, b: B, diffs: ALL }, null, 1));
const money = ALL.filter(x => !x.noise && !x.info && /MONEY/.test(x.text)).length;
console.log(bad ? `\n${bad} difference(s)${money ? ` — ${money} of them MONEY` : ''}${noisy ? `, ${noisy} listed noise` : ''} — report: ${path.join(OUT, A + '-vs-' + B + '.html')}` : noisy ? `\nGOLDEN IDENTICAL except ${noisy} listed noise` : '\nGOLDEN IDENTICAL'); process.exit(bad ? 1 : 0);
