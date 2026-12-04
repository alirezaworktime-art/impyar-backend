// contract-gen: the API contract of the backend, read statically from the source (no server, no network, deterministic).
//
// usage: node tools/contract-gen.mjs                 writes contract/api.json and the generated part of contract/CONTRACT.md
//        node tools/contract-gen.mjs --check         builds everything in memory and compares with the committed files;
//                                                    prints "same" (exit 0) or what differs (exit 1)
//        node tools/contract-gen.mjs --check --semantic   same, but ignores file:line locations (for moves/renames in a
//                                                    refactor: only names, auth, fields, ops, money, handler kind count)
//        node tools/contract-gen.mjs --stdout        prints api.json instead of writing
//        node tools/contract-gen.mjs --frontend <dir>   ALSO prints a caller report (which action names the page in <dir>
//                                                    sends, and which of them this backend does not offer) to stdout.
//                                                    Report only: it never changes api.json / CONTRACT.md, and it is the
//                                                    only option that reads anything outside this repo.
// api.json is what THIS backend offers. It reads only backend/src and backend/parts.json: no sibling repo is read or
// written. The tablet bridge contract belongs to the tablet repo; the page checks its own calls against a pinned copy
// of api.json (its tools/contract-check.mjs).
//
// What it reads
//  - backend/src/<feature>/*.js in backend/parts.json order (one script scope; a later part may re-assign a function).
//    Top-level constructs are found by column-0 lines: `function N(`, `{ const _x = N; N = ...` and `N = (orig => ...`
//    (wrappers), `const N = ...`. The routers are handle, arc6Route and finHandle (+ all their wrappers). The order a
//    request meets them: handle wrappers (latest part first) → handle up to the arc6Route call (pre-login actions, login,
//    role gates) → arc6Route wrappers (latest first) → arc6Route → the rest of handle (switch) → finHandle wrappers → finHandle.
//    Every place an action name is compared (req.action / a === 'x', [..].includes(a), case 'x':) is a "site":
//      dispatch = returns a handler result · cond = returns, but only under an extra condition · guard = returns {ok:false}
//      hook = only side effects. The first unconditional dispatch/guard in that order is the action's "handler".
//  - ops (sub-operations, req.op) of the functions a handler calls with `req` (transitively): op === 'x', req.op === 'x',
//    [..].includes(op), case 'x' under switch (op), /^pre(a|b)$/.test(..req.op..)
//  - request fields: req.x read on the handler sites and in the same function closure (fields starting with _ are
//    stripped by the server and left out)
//  - money tables (pays, refunds, cash, exp, fin_*, dm6_*, lab_pay, lab_acct, oc_pay) in the SQL of the handler sites and
//    of every function they call (transitively): write = INSERT/REPLACE/UPDATE/DELETE, read = FROM/JOIN
//  - only with --frontend <dir> (report, never stored): <dir>/src/js/**/*.js + public/p.html + public/f.html: api('x'..),
//    the original api inside an api wrapper (_a('x'..), _a.call(this,'x'..)), every literal of a dynamic first argument
//    (a ? 'x' : 'y'), `action='x'` rewrites inside api wrappers, {action:'x'} bodies of the public pages.
// Limits: regex/line based (one statement per line as the code is written); ops only through a variable named op/req.op;
// fields only as req.x. The runtime table of who may call what is tests/perm/snapshot.mjs, not this file.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), R = (...f) => path.join(root, ...f);
const argv = process.argv.slice(2), CHECK = argv.includes('--check'), SEMANTIC = argv.includes('--semantic'), STDOUT = argv.includes('--stdout');
const feArg = (i => i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : '') : null)(argv.indexOf('--frontend'));
if (feArg === '') { console.error('contract-gen: --frontend needs a folder (the page repo to report callers for)'); process.exit(2); }
const rd = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const uniq = a => [...new Set(a)].sort(); const byKey = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));

// ---------------------------------------------------------------- backend source, constructs
const parts = JSON.parse(rd(R('backend/parts.json'))).filter(p => p !== '@ASSETS');
const FILES = parts.map((p, pi) => ({ rel: 'backend/src/' + p, pi, lines: rd(R('backend/src', p)).split('\n') }));
const CONS = []; // { name, kind: fn|wrap|const|top, file, pi, start, end } (0-based line indexes, end inclusive)
for (const F of FILES) { let cur = null;
  const open = (name, kind, i) => { if (cur) cur.end = i - 1; cur = { name, kind, file: F.rel, pi: F.pi, start: i, end: F.lines.length - 1, F }; CONS.push(cur); };
  F.lines.forEach((l, i) => { let m;
    if (i === 0 && !l) return;
    if (/^\s/.test(l) || l === '' || /^\}/.test(l) || /^\/[*/]/.test(l)) { if (!cur) open('(top)', 'top', i); return; }
    if ((m = /^(?:export\s+default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/.exec(l))) open(m[1], 'fn', i);
    else if ((m = /^\{\s*const\s+[\w$]+\s*=\s*([\w$]+)\s*;/.exec(l))) open(m[1], 'wrap', i);
    else if ((m = /^([\w$]+)\s*=\s*\(\s*orig\s*=>/.exec(l))) open(m[1], 'wrap', i);
    else if ((m = /^(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/.exec(l))) open(m[1], 'fn', i);
    else if ((m = /^(?:const|let|var)\s+([\w$]+)\s*=/.exec(l))) open(m[1], 'const', i);
    else if (/^export default/.test(l)) open('(entry)', 'fn', i);
    else open('(top)', 'top', i); }); }
const body = c => c.F.lines.slice(c.start, c.end + 1);
const FN = {}; for (const c of CONS) if (c.kind === 'fn' || c.kind === 'wrap') (FN[c.name] = FN[c.name] || []).push(c);
const loc = (c, i) => c.file + ':' + (i + 1);

// ---------------------------------------------------------------- helpers on code text
const strs = t => [...t.matchAll(/(['"])([A-Za-z_]\w*)\1/g)].map(m => m[2]); // 'x' or "x"
const Q = `['"]`, QN = `['"](\\w+)['"]`; // a quoted name, either quote style
function parenEnd(t, i) { // t[i] === '(' → index of the matching ')', strings skipped roughly
  let d = 0, q = '';
  for (let k = i; k < t.length; k++) { const ch = t[k];
    if (q) { if (ch === '\\') { k++; continue; } if (ch === q) q = ''; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; continue; }
    if (ch === '(') d++; else if (ch === ')') { d--; if (!d) return k; } }
  return t.length - 1; }
function calls(t) { const out = [];
  for (const m of t.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) { const prev = t[m.index - 1]; if (prev === '.' || !FN[m[1]]) continue;
    const s = m.index + m[0].length - 1, e = parenEnd(t, s); out.push({ name: m[1], args: t.slice(s + 1, e) }); }
  return out; }
const reqFields = t => [...t.matchAll(/\breq\.([A-Za-z]\w*)/g), ...t.matchAll(/\breq\[\s*'([A-Za-z]\w*)'\s*\]/g)].map(m => m[1])
  .concat(...[...t.matchAll(/(?:const|let)\s*\{([^}]*)\}\s*=\s*req\b/g)].map(m => m[1].split(',').map(x => x.trim().split(/[:=\s]/)[0]).filter(Boolean)));
const MONEY = /^(pays|refunds|cash|exp|fin_\w+|dm6_\w+|lab_pay|lab_acct|oc_pay)$/;
function sqlTables(t) { const w = [], r = [], ws = [];
  for (const m of t.matchAll(/\b(INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+(\w+)/g)) if (MONEY.test(m[2])) { w.push(m[2]); ws.push(m[2] + ' ' + m[1].split(/\s+/)[0].toUpperCase()); }
  for (const m of t.matchAll(/\b(FROM|JOIN)\s+(\w+)/g)) if (MONEY.test(m[2]) && !/DELETE\s+$/.test(t.slice(Math.max(0, m.index - 8), m.index))) r.push(m[2]);
  return { w, r, ws }; }
function opsIn(lines, c) { const out = []; let sw = false; // [[op, lineIndexInFile, once]]
  lines.forEach((l, k) => { const i = c.start + k, add = (n, at) => out.push([n, i, at === undefined ? ONCE.test(l) : ONCE.test(l.slice(at))]);
    if (/switch\s*\(\s*(?:req\.)?op\s*\)/.test(l)) sw = true;
    for (const m of l.matchAll(new RegExp('(?:\\bop\\b|\\breq\\.op\\b)\\s*[!=]==?\\s*' + QN, 'g'))) add(m[1], m.index);
    for (const m of l.matchAll(new RegExp('req\\.op\\s*\\|\\|\\s*' + QN + '\\s*\\)\\s*\\)?\\s*[!=]==?\\s*' + QN, 'g'))) { add(m[1], m.index); add(m[2], m.index); }
    for (const m of l.matchAll(new RegExp('(?:const|let)\\s+op\\s*=\\s*String\\([^)]*?\\|\\|\\s*' + QN + '\\)', 'g'))) add(m[1], l.length);
    for (const m of l.matchAll(/\[([^\]]*)\]\.includes\(\s*(?:req\.)?op\s*\)/g)) strs(m[1]).forEach(n => add(n, m.index));
    for (const m of l.matchAll(/\/\^(\w*)\(([\w|]+)\)\$\/\.test\([^)]*\bop\b/g)) m[2].split('|').forEach(x => add(m[1] + x, m.index));
    if (sw) for (const m of l.matchAll(new RegExp('\\bcase\\s+' + QN + '\\s*:', 'g'))) add(m[1], m.index); });
  return out; }

// ---------------------------------------------------------------- routers and sites
const ROUTERS = ['handle', 'arc6Route', 'finHandle'];
const defOf = n => (FN[n] || []).find(c => c.kind === 'fn'), wrapsOf = n => (FN[n] || []).filter(c => c.kind === 'wrap').sort((a, b) => b.pi - a.pi || b.start - a.start);
for (const n of ROUTERS) if (!defOf(n)) { console.error('contract-gen: router ' + n + ' not found'); process.exit(2); }
const H = defOf('handle'), HL = body(H);
const iAuth = H.start + HL.findIndex(l => /req\.password/.test(l)), iArc = H.start + HL.findIndex(l => /arc6Route\(\s*db\s*,\s*req/.test(l));
const segs = [ // [construct, fromLine, toLine, phase]
  ...wrapsOf('handle').map(c => [c, c.start, c.end, 'handle-wrapper']),
  [H, H.start, iArc - 1, 'handle'], ...wrapsOf('arc6Route').map(c => [c, c.start, c.end, 'arc6Route-wrapper']), [defOf('arc6Route'), defOf('arc6Route').start, defOf('arc6Route').end, 'arc6Route'],
  [H, iArc, H.end, 'handle'], ...wrapsOf('finHandle').map(c => [c, c.start, c.end, 'finHandle-wrapper']), [defOf('finHandle'), defOf('finHandle').start, defOf('finHandle').end, 'finHandle']];
const aVar = c => body(c).some(l => /\ba\s*=\s*(?:String\()?\(?\s*req(?:\s*&&\s*req)?\.action/.test(l));
function mentions(l, useA, inSwitch) { const out = [], A = useA ? '(?:req\\.action|\\ba)' : 'req\\.action';
  for (const m of l.matchAll(new RegExp(A + '\\s*(===|!==|==|!=)\\s*' + QN, 'g'))) out.push({ n: m[2], i: m.index, neg: m[1][0] === '!' });
  for (const m of l.matchAll(new RegExp('\\[([^\\]]*)\\]\\.includes\\(\\s*' + A + '\\s*\\)', 'g'))) strs(m[1]).forEach(n => out.push({ n, i: m.index, arr: true }));
  if (inSwitch) for (const m of l.matchAll(new RegExp('\\bcase\\s+' + QN + '\\s*:', 'g'))) out.push({ n: m[1], i: m.index, cs: true });
  return out; }
// scan code text J from k at bracket depth 0 until stop(x) is true (strings and /* */ comments skipped); -1 if not found
function scan(J, k, stop) { let d = 0, q = '';
  for (let x = k; x < J.length; x++) { const ch = J[x];
    if (q) { if (ch === '\\') { x++; continue; } if (ch === q) q = ''; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; continue; }
    if (ch === '/' && J[x + 1] === '*') { const e = J.indexOf('*/', x + 2); x = e < 0 ? J.length : e + 1; continue; }
    const r = stop(x, ch, d); if (r !== false) return r;
    if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--; }
  return J.length; }
// the statement 'if (..) X' starting at k: a { } block whole (over several lines), otherwise up to its ';'
function ifEnd(J, k) { const ce = parenEnd(J, k + 3); let j = ce + 1; while (/\s/.test(J[j] || '')) j++;
  if (J[j] === '{') return scan(J, j, (x, ch, d) => ch === '}' && d === 1 ? x + 1 : false);
  return scan(J, j, (x, ch, d) => (ch === ';' && d === 0) ? x + 1 : (')]}'.includes(ch) && d === 0) ? x : false); }
// a case body: up to the next case/default of the same switch or its closing brace
const caseEnd = (J, k) => scan(J, k, (x, ch, d) => d === 0 && (/^case\s+['"]/.test(J.slice(x, x + 12)) || J.startsWith('default:', x)) ? x : (ch === '}' && d === 0) ? x : false);
function classify(F, i, l, mt) { // → { kind, cond, seg, lines }
  const J = F.lines.slice(i, i + 200).join('\n');
  let seg, cond = !!mt.neg;
  if (mt.cs) { let k = mt.i; const re = /\s*case\s+['"]\w+['"]\s*:/y; re.lastIndex = k; while (re.test(J)) k = re.lastIndex; // stacked cases
    seg = J.slice(mt.i, caseEnd(J, k)); }
  else { const st = l.lastIndexOf('if (', mt.i);
    if (st >= 0 && parenEnd(l, st + 3) > mt.i) { const ce = parenEnd(J, st + 3); seg = J.slice(st, ifEnd(J, st));
      // conditional unless the top-level || part of the condition that holds this mention is the bare comparison
      const C = J.slice(st + 4, ce), off = mt.i - (st + 4), cuts = [-2];
      scan(C, 0, (x, ch, d) => { if (d === 0 && C.startsWith('||', x)) cuts.push(x); return false; }); cuts.push(C.length);
      let part = ''; for (let k = 0; k + 1 < cuts.length; k++) if (off >= cuts[k] + 2 && off < cuts[k + 1]) part = C.slice(cuts[k] + 2, cuts[k + 1]);
      const rest = part.replace(/req\s*&&\s*/g, '').replace(/(?:req\.action|\ba)\s*[!=]==?\s*['"]\w+['"]/g, 'X').replace(/\[[^\]]*\]\.includes\([^)]*\)/g, 'X').replace(/[()\s]/g, '').replace(/X(\|\|X)+/g, 'X');
      if (rest !== 'X') cond = true; }
    else seg = l; }
  const rets = [...seg.matchAll(/\breturn\b\s*([^;]*)/g)].map(m => m[1].trim()), pass = r => !mt.cs && (/^(?:_\w+|orig)\.apply\(|^(?:out|r|res)$/.test(r) || r === '');
  const err = rets.filter(r => /^\{\s*ok:\s*false/.test(r)), good = rets.filter(r => !/^\{\s*ok:\s*false/.test(r) && !pass(r));
  const kind = mt.cs ? 'dispatch' : good.length ? (cond ? 'cond' : 'dispatch') : err.length ? 'guard' : 'hook';
  return { kind, cond, seg }; }
const SITES = {}; const addSite = (n, s) => (SITES[n] = SITES[n] || []).push(s);
for (const [c, a, b, phase] of segs) { const useA = aVar(c); let inSw = false;
  for (let i = a; i <= b; i++) { const l = c.F.lines[i]; if (/switch\s*\(\s*(?:req\.action|a)\s*\)/.test(l)) inSw = true;
    for (const mt of mentions(l, useA, inSw)) { const k = classify(c.F, i, l, mt);
      addSite(mt.n, { at: loc(c, i), phase, kind: k.kind, cond: k.cond, seg: k.seg, noAuth: c === H && i < iAuth && k.kind !== 'hook' }); } } }
// /^fin[A-Z]/ fall-through of handle's switch → finHandle: fin* names that only finHandle knows are actions too
const finFall = HL.some(l => /default:.*\^fin\[A-Z\].*finHandle\(/.test(l));

// ---------------------------------------------------------------- closures (fields/ops: functions called with req; money: every callee)
const memoR = {}, memoA = {};
function closure(texts, withReq, memo) { const seen = new Set(), todo = [];
  const push = t => { for (const k of calls(t)) if ((!withReq || /\breq\b/.test(k.args)) && !seen.has(k.name) && !ROUTERS.includes(k.name)) { seen.add(k.name); todo.push(k.name); } };
  texts.forEach(push);
  while (todo.length) { const n = todo.shift(); if (!memo[n]) memo[n] = FN[n].map(c => body(c).join('\n')); memo[n].forEach(push); }
  return [...seen].sort(); }
const bodiesOf = names => names.flatMap(n => FN[n]);

// ---------------------------------------------------------------- maps keyed by action names (role allowlists, audit, gates...)
const MAPS = {}; // NAME → { key: value } (value normalized: a list of quoted names → array, a quoted name → string,
// anything else → its text with whitespace removed around punctuation, so formatting alone never changes the contract)
function mapVal(v) { v = v.trim(); let m;
  if ((m = /^\[([\s\S]*)\]$/.exec(v)) && !m[1].replace(/'[^']*'|"[^"]*"|[\s,]/g, '')) return [...m[1].matchAll(/'([^']*)'|"([^"]*)"/g)].map(x => x[1] ?? x[2]);
  if ((m = /^'([^']*)'$|^"([^"]*)"$/.exec(v))) return m[1] ?? m[2];
  return v.replace(/"([^"'\\]*)"/g, "'$1'").replace(/\s+/g, ' ').replace(/\s*([,()[\]{}:;=<>!&|?+*/-])\s*/g, '$1'); }
const ENTRY = /['"]?(\w+)['"]?\s*:\s*(\[[^\]]*\]|'[^']*'|"[^"]*"|[^,}]+)/g;
for (const F of FILES) for (const l of F.lines) {
  for (const m of l.matchAll(/(?:const|let)\s+([A-Z][A-Z0-9_]*)\s*=\s*\{([^{}]*(?:\[[^\]]*\][^{}]*)*)\}/g)) { const o = MAPS[m[1]] = {};
    for (const e of m[2].matchAll(ENTRY)) o[e[1]] = mapVal(e[2]); }
  for (const m of l.matchAll(/Object\.assign\(\s*([A-Z][A-Z0-9_]*)\s*,\s*\{([^}]*)\}/g)) { const o = MAPS[m[1]] = MAPS[m[1]] || {};
    for (const e of m[2].matchAll(ENTRY)) o[e[1]] = mapVal(e[2]); }
  for (const m of l.matchAll(/(?<![\w.])([A-Z][A-Z0-9_]*)\.(\w+)\s*=(?!=)\s*([^;]+)/g)) (MAPS[m[1]] = MAPS[m[1]] || {})[m[2]] = mapVal(m[3]);
  for (const m of l.matchAll(/delete\s+([A-Z][A-Z0-9_]*)\.(\w+)/g)) if (MAPS[m[1]]) delete MAPS[m[1]][m[2]]; }

// ---------------------------------------------------------------- action list
const finCases = new Set((SITES ? Object.keys(SITES) : []).filter(n => SITES[n].some(s => s.phase === 'finHandle' && s.kind === 'dispatch')));
const NAMES = Object.keys(SITES).filter(n => SITES[n].some(s => s.kind === 'dispatch' || s.kind === 'cond' || s.kind === 'guard') || (finFall && finCases.has(n))).sort();

// ---------------------------------------------------------------- caller report (--frontend <dir> only; never stored)
function callerReport(feRoot) {
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  if (!fs.existsSync(path.join(feRoot, 'src/js'))) { console.error('contract-gen: no src/js in ' + feRoot + ' (--frontend <the page repo>)'); process.exit(2); }
  const feFiles = walk(path.join(feRoot, 'src/js')).filter(f => f.endsWith('.js'));
  for (const f of ['public/p.html', 'public/f.html']) if (fs.existsSync(path.join(feRoot, f))) feFiles.push(path.join(feRoot, f));
  const CALL = {}, feRel = f => path.relative(feRoot, f).split(path.sep).join('/');
  for (const f of feFiles) { const t = rd(f), hasWrap = /\b_a\s*=\s*api\b/.test(t), L = t.split('\n');
    L.forEach((l, i) => { const at = feRel(f) + ':' + (i + 1), addC = n => (CALL[n] = CALL[n] || []).push(at);
      const re = hasWrap ? /(?<![\w.$])(api|_a)\s*(\.call\(\s*this\s*,|\()/g : /(?<![\w.$])(api)\s*(\()/g;
      for (const m of l.matchAll(re)) { const s = m.index + m[0].length; let d = 0, q = '', e = s;
        for (; e < l.length; e++) { const ch = l[e]; if (q) { if (ch === '\\') { e++; continue; } if (ch === q) q = ''; continue; }
          if (ch === "'" || ch === '"' || ch === '`') { q = ch; continue; } if (ch === '(' || ch === '{' || ch === '[') d++; else if (ch === ')' || ch === '}' || ch === ']') { if (!d) break; d--; } else if (ch === ',' && !d) break; }
        const first = l.slice(s, e); if (/^\s*(?:action\b|body\b|\{)/.test(first)) continue; // {action:..} bodies: see below
        // every literal that can be the value (a ? 'x' : 'y'); literals only compared against (k === 'consult') are not
        [...first.replace(/['"]\w+['"]\s*[!=]==?|[!=]==?\s*['"]\w+['"]/g, '').matchAll(/['"]([A-Za-z_]\w*)['"]/g)].forEach(x => addC(x[1])); }
      for (const m of l.matchAll(/\baction\s*:\s*'(\w+)'/g)) addC(m[1]);
      if (/\bapi\s*=\s*function|\b_a\.call\(|\b_a\.apply\(/.test(l) || hasWrap) for (const m of l.matchAll(/\baction\s*=\s*'(\w+)'/g)) addC(m[1]); }); }
  const sent = Object.keys(CALL).sort(), offered = new Set(NAMES);
  console.log('\ncaller report (' + feRoot + '; report only, nothing written): ' + sent.length + ' action names sent, ' + sent.filter(n => offered.has(n)).length + ' offered here');
  const miss = sent.filter(n => !offered.has(n)), idle = NAMES.filter(n => !CALL[n]);
  console.log('  sent but not offered by this backend (' + miss.length + '): ' + (miss.map(n => n + ' [' + uniq(CALL[n]).join(', ') + ']').join('; ') || 'none'));
  console.log('  offered but never sent by that page (' + idle.length + '): ' + (idle.join(', ') || 'none')); }

// ---------------------------------------------------------------- per action
const ONCE = /\bonce\(\s*db\s*,/;
const out = {};
for (const n of NAMES) { const S = SITES[n] || [];
  const handler = S.find(s => !s.cond && (s.kind === 'dispatch' || s.kind === 'guard')) || (finFall && finCases.has(n) ? S.find(s => s.phase === 'finHandle' && s.kind === 'dispatch') : null);
  const work = S.filter(s => s.kind === 'dispatch' || s.kind === 'cond'), hooks = S.filter(s => s.kind === 'hook' || (s.kind === 'guard' && s !== handler));
  const segT = work.map(s => s.seg), reqFns = closure(segT, true, memoR), allFns = closure(segT, false, memoA);
  const reqText = segT.join('\n') + '\n' + bodiesOf(reqFns).map(c => body(c).join('\n')).join('\n');
  const fields = uniq(reqFields(reqText).filter(f => f !== 'action'));
  const ops = {}, onceOps = new Set(); for (const c of bodiesOf(reqFns)) for (const [o, i, on] of opsIn(body(c), c)) { (ops[o] = ops[o] || []).push(loc(c, i)); if (on) onceOps.add(o); }
  for (const s of work) { for (const [o, , on] of opsIn([s.seg], { start: 0 })) { (ops[o] = ops[o] || []).push(s.at); if (on) onceOps.add(o); } }
  // money: tables read/written, plus every write statement counted per "table VERB" over all reached code (each
  // function body once), so dropping or redirecting one write path shows even when another path writes the same table
  const money = { r: [], w: [], ws: {} }; for (const t of [segT.join('\n'), ...bodiesOf(allFns).map(c => body(c).join('\n'))]) { const x = sqlTables(t); money.r.push(...x.r); money.w.push(...x.w); for (const k of x.ws) money.ws[k] = (money.ws[k] || 0) + 1; }
  const hookT = hooks.map(s => s.seg), hookFns = closure(hookT, false, memoA), hm = { r: [], w: [] };
  for (const t of [hookT.join('\n'), ...bodiesOf(hookFns).map(c => body(c).join('\n'))]) { const x = sqlTables(t); hm.r.push(...x.r); hm.w.push(...x.w); }
  const maps = Object.keys(MAPS).filter(m => Object.prototype.hasOwnProperty.call(MAPS[m], n)).sort();
  const a = {
    handler: handler ? { at: handler.at, phase: handler.phase, kind: handler.kind === 'guard' ? 'blocked' : 'dispatch' } : null,
    noAuth: S.some(s => s.noAuth) || undefined,
    once: work.some(s => ONCE.test(s.seg)) || undefined,
    fields, ops: byKey(Object.fromEntries(Object.entries(ops).map(([k, v]) => [k, uniq(v)]))),
    onceOps: onceOps.size ? uniq([...onceOps]) : undefined,
    money: (money.r.length || money.w.length) ? { read: uniq(money.r), write: uniq(money.w), writeSites: byKey(money.ws) } : undefined,
    moneyViaHooks: (hm.r.length || hm.w.length) ? { read: uniq(hm.r), write: uniq(hm.w) } : undefined,
    maps: maps.length ? Object.fromEntries(maps.map(m => [m, MAPS[m][n]])) : undefined,
    sites: S.map(s => ({ at: s.at, phase: s.phase, kind: s.kind + (s.cond && s.kind !== 'cond' ? '?' : '') })) };
  for (const k of Object.keys(a)) if (a[k] === undefined) delete a[k];
  out[n] = a; }
// hooks outside the routers (before/after/audit/event code that looks at req.action)
const RSET = new Set(segs.map(s => s[0]));
for (const c of CONS) { if (RSET.has(c) || c.kind === 'top') continue; const useA = aVar(c);
  body(c).forEach((l, k) => { for (const mt of mentions(l, useA, false)) if (out[mt.n]) (out[mt.n].hooksElsewhere = out[mt.n].hooksElsewhere || []).push(loc(c, c.start + k) + ' ' + c.name); }); }
for (const n of NAMES) if (out[n].hooksElsewhere) out[n].hooksElsewhere = uniq(out[n].hooksElsewhere);

// ---------------------------------------------------------------- transport facts (each verified against the source)
const allBe = FILES.map(F => ({ F, t: F.lines }));
const findBe = re => { for (const { F, t } of allBe) { const i = t.findIndex(l => re.test(l)); if (i >= 0) return F.rel + ':' + (i + 1); } return null; };
const fact = (text, at) => ({ text, at: at || 'NOT FOUND' });
const transport = {
  endpoint: fact('POST / (any path) with the JSON text as body; GET/HEAD serve the site files and /health; other methods → {ok:true,service}', findBe(/request\.method !== 'POST'/)),
  contentType: fact("the body is read with request.text() and JSON.parse, whatever the Content-Type; callers send 'text/plain;charset=utf-8' so the browser makes no CORS preflight", findBe(/await request\.text\(\).*JSON\.parse\(txt\)/)),
  envelope: fact('{ action, password, ...payload } — every call carries the cartable password (req.password); no password → error auth', findBe(/pw0 = String\(req\.password \|\| ''\)/)),
  as: fact("optional 'as': the cartable chosen by a personal account with several roles; honoured only if user.roles includes it", findBe(/req\.as !== role && user\.roles\.includes\(req\.as\)/)),
  response: fact('every reply is JSON (application/json, no-store, CORS headers): { ok: true, ... } or { ok: false, error: <Persian text for the user> }', findBe(/^const json = o => new Response\(JSON\.stringify\(o\)/)),
  authError: fact("error 'auth' = wrong/missing password (or backup/import key); callers treat it as logged out", findBe(/if \(!pw0\) return \{ ok: false, error: 'auth' \}/)),
  underscoreStripped: fact('top-level fields starting with _ are deleted before handle() (server-internal: _role, _user, _ip, _prev ...)', findBe(/charCodeAt\(0\) === 95\) delete req\[k\]/)),
  sizeLimit: fact("body over 2e6 chars → {ok:false} unless IMPORT_KEY is set and the body contains \"action\":\"import\"", findBe(/txt\.length > 2e6 && !\(IMPORT_KEY && txt\.includes\('"action":"import"'\)\)/)),
  serverError: fact('an exception → {ok:false, error:"خطای سرور… (کد xxxxxx)"}', findBe(/خطای سرور؛ چند لحظه بعد/)),
  unknownAction: fact("an action no router knows → {ok:false, error:'عملیات ناشناخته'}", findBe(/default:.*finHandle\(.*error: 'عملیات ناشناخته'/)),
  idempotency: fact('actions marked once:true run through once(db, req.sendId, …): a repeated sendId returns the first result', findBe(/^async function once\(|^function once\(/)),
  afterEveryCall: fact('after handle(): fx5After, arc6After, audit log, event log, perf2Wrote (see core/140-entry); handle wrappers add more per action (sites kind hook)', findBe(/arc6After\(await fx5After\(await handle\(req, env\)/)) };
const noAuth = NAMES.filter(n => out[n].noAuth);

const api = { about: 'Generated by tools/contract-gen.mjs from backend/src (parts.json order): what this backend offers. Do not edit; run the tool. A pinned copy elsewhere must stay byte-identical to this file.',
  transport, routers: { order: segs.map(([c, a, b, ph]) => ph + ' ' + c.file + ':' + (a + 1) + '-' + (b + 1)), finFallthrough: finFall },
  counts: { actions: NAMES.length, noAuth: noAuth.length, blocked: NAMES.filter(n => out[n].handler && out[n].handler.kind === 'blocked').length,
    unhandled: NAMES.filter(n => !out[n].handler).length, moneyWrite: NAMES.filter(n => out[n].money && out[n].money.write.length).length,
    withOps: NAMES.filter(n => Object.keys(out[n].ops).length).length, once: NAMES.filter(n => out[n].once).length, withOnceOps: NAMES.filter(n => out[n].onceOps).length,
    moneyWriteSites: NAMES.reduce((t, n) => t + (out[n].money ? Object.values(out[n].money.writeSites).reduce((a, b) => a + b, 0) : 0), 0) },
  noAuth,
  actionMaps: byKey(Object.fromEntries(Object.entries(MAPS).filter(([, o]) => Object.keys(o).filter(k => out[k]).length >= 2).map(([m, o]) => [m, Object.keys(o).filter(k => out[k]).sort()]))),
  actions: out };

// ---------------------------------------------------------------- CONTRACT.md generated part
const MARK = '<!-- GENERATED BELOW by tools/contract-gen.mjs — do not edit below this line -->';
function md() { const L = [MARK, '', '## Generated summary', '',
  `Actions: **${api.counts.actions}** · without login: **${noAuth.length}** (${noAuth.join(', ')}) · blocked in this version: **${api.counts.blocked}** · ` +
  `write money tables: **${api.counts.moneyWrite}** (write statements reached: **${api.counts.moneyWriteSites}**) · once(sendId): **${api.counts.once}** actions + ops in **${api.counts.withOnceOps}** · with ops: **${api.counts.withOps}** · unhandled: **${api.counts.unhandled}**`, '',
  '### Transport', '', ...Object.entries(transport).map(([k, v]) => `- **${k}** — ${v.text} (${v.at})`), '',
  '### Actions', '', '| action | handler | auth | once | money write | ops | fields |', '|---|---|---|---|---|---|---|'];
  for (const n of NAMES) { const a = out[n], h = a.handler ? (a.handler.kind === 'blocked' ? 'BLOCKED ' : '') + a.handler.at.replace('backend/src/', '') : '—';
    L.push(`| ${n} | ${h} | ${a.noAuth ? 'none' : 'login'} | ${[a.once ? 'yes' : '', a.onceOps ? 'ops: ' + a.onceOps.join(' ') : ''].filter(Boolean).join('; ')} | ${a.money ? Object.entries(a.money.writeSites).map(([k, v]) => k + (v > 1 ? '×' + v : '')).join(', ') : ''}${a.moneyViaHooks && a.moneyViaHooks.write.length ? ' (+hooks: ' + a.moneyViaHooks.write.join(' ') + ')' : ''} | ${Object.keys(a.ops).join(' ')} | ${a.fields.join(' ')} |`); }
  L.push('');
  return L.join('\n'); }

// ---------------------------------------------------------------- write / check
const J = o => JSON.stringify(o, null, 1) + '\n';
const strip = o => JSON.parse(JSON.stringify(o, (k, v) => ['at', 'sites', 'hooksElsewhere', 'order'].includes(k) ? undefined : k === 'ops' && v && typeof v === 'object' ? Object.keys(v) : v));
const mdPath = R('contract/CONTRACT.md'), mdOld = fs.existsSync(mdPath) ? rd(mdPath) : '', mdHead = mdOld.includes(MARK) ? mdOld.slice(0, mdOld.indexOf(MARK)) : (mdOld ? mdOld.replace(/\n*$/, '\n\n') : '# API contract\n\n');
const files = [[R('contract/api.json'), J(api), J(strip(api))], [mdPath, mdHead + md() + '\n', null]];
const report = () => { if (feArg) callerReport(path.resolve(feArg)); };
if (STDOUT) { process.stdout.write(J(api)); process.exit(0); }
if (CHECK) { let bad = 0;
  for (const [f, txt, sem] of files) { if (SEMANTIC && sem === null) continue; const old = fs.existsSync(f) ? rd(f) : null;
    let same; if (old === null) same = false; else if (SEMANTIC) { try { same = J(strip(JSON.parse(old))) === sem; } catch (e) { same = false; } } else same = old === txt;
    if (!same) { bad++; console.log('DIFFERENT  ' + path.relative(path.dirname(root), f));
      if (old !== null && f.endsWith('.json')) { try { const A = JSON.parse(old), B = JSON.parse(txt), X = SEMANTIC ? strip(A) : A, Y = SEMANTIC ? strip(B) : B;
        const an = new Set(Object.keys(X.actions || {})), bn = new Set(Object.keys(Y.actions || {}));
        for (const n of bn) if (!an.has(n)) console.log('  + action ' + n); for (const n of an) if (!bn.has(n)) console.log('  - action ' + n);
        for (const n of bn) if (an.has(n) && JSON.stringify(X.actions[n]) !== JSON.stringify(Y.actions[n])) console.log('  ~ action ' + n + ' (' + uniq([...Object.keys(X.actions[n]), ...Object.keys(Y.actions[n])]).filter(k => JSON.stringify(X.actions[n][k]) !== JSON.stringify(Y.actions[n][k])).join(', ') + ')');
        for (const k of Object.keys(Y)) if (k !== 'actions' && JSON.stringify(X[k]) !== JSON.stringify(Y[k])) console.log('  ~ ' + k); } catch (e) { } } } }
  report();
  console.log(bad ? `contract: ${bad} file(s) differ (run node tools/contract-gen.mjs and review the diff)` : 'same  contract (' + NAMES.length + ' actions' + (SEMANTIC ? ', semantic' : '') + ')');
  process.exit(bad ? 1 : 0); }
for (const [f, txt] of files) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, txt); }
console.log(`contract: ${NAMES.length} actions, ${noAuth.length} without login, ${api.counts.moneyWrite} write money, ${api.counts.withOps} with ops, ${api.counts.blocked} blocked, ${api.counts.unhandled} unhandled`);
report();
