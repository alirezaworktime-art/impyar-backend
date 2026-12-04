// redef — patch-layer counter. Lists, in RUN ORDER, every top-level definition of every global name and every later
// re-definition (wrapper / replacement / re-declaration), member patches of earlier globals, HTML-string patches and
// load-order hazards. Read-only: never changes the code. Plain node, no dependencies, deterministic output.
// The same file (an identical copy, allowlisted in tools/separated-allow.json) lives in the backend and the frontend repo's tools/; it finds the
// layout by itself:
//   backend : backend/parts.json order, backend/src/<feature>/NNN-*.js  (ONE ES-module bundle: hoisting is bundle-wide)
//   frontend: src/index.html @@INCLUDE js/<feature>/NNN-*.js@@ order    (classic scripts, ONE global scope, hoisting per script)
//
// usage: node tools/redef.mjs [<repo root>] [--json <out.json>] [--text <out.txt>] [--max <N>] [--quiet]
//          prints the short text summary (stdout, or --text file); --json writes the full model (events with file:line,
//          one chain per name, member patches, HTML-string patches, hazards). --max N: exit 1 when the number of names
//          defined more than once is above N (a ratchet for the refactor). --quiet: no summary on stdout.
//        node tools/redef.mjs --compare <a.json> <b.json>     prints what changed from a to b (progress tracking)
// Counting rules (see the "rules" object in the JSON):
//   chain   = first definition + every later re-definition of a global name, in run order
//   WRAP    = the new value reads the old one (alias captured before: 'const _x=x; x=...', 'const _x=typeof x==="function"?x:null',
//             'window[n]' captured, or the old value passed in: 'x=(o=>...)(x)')
//   REPLACE = re-assigned without reading the old value;  REDECL = a second declaration (function/var) of the same name
//   backend : only load-time statements count, as in a module bundle: top level, bare blocks, if/else/try/catch/finally and
//             for/while/do/switch bodies (braces or not), statement IIFEs, and the body of a bundle function called as a
//             top-level statement ('init();'), walked at the call site (the step carries calledFrom). Locals, params and loop
//             variables shadow globals. Not load time here: callbacks (setTimeout, addEventListener, fetch handler).
//   frontend: any un-shadowed assignment of a function-valued global counts (also inside functions), plus window.X= / window[n]=
//             and Object.assign(window|globalThis|self, { k: v, m() {} }) (one step per key; shorthand { k } is the same value)
//   members : X.p= / X[k]= / X.push(..) / Object.assign(X, ..) of an earlier global; a loop variable over a literal list
//             ('for (const A of [X, Y]) A.p = 1', '[X, Y].forEach(A => ..)') counts once per listed global, marked '(loop)'.
//             Member paths keep one literal key or name; any other computed key is written [expr] (no source text in the JSON)
//   hazards : also unbalancedBrackets per file (a stray bracket left by an edit: the counts for that file are unreliable)
// compare : refuses two files from different repos (exit 2); a step whose only change is its line number or the name of
//           its local alias counts as 'moved', not as a step change.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------- tokenizer (strings, templates, regex, comments, depth)
const PUN = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];
const KWRE = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const IDS = /[\p{ID_Start}$_]/u, IDC = /[\p{ID_Continue}$_‌‍]/u, BS = '\\';
function tokenize(s) {
  const T = []; let i = 0, line = 1, nl = false; const st = []; let prev = null;
  const push = (t, v, l, pos, extra) => { const o = { t, v, line: l, pos, depth: st.length, nl, ...extra }; T.push(o); nl = false; prev = o; return o; };
  const regexOK = () => { if (!prev) return true; if (prev.t === 'id') return KWRE.has(prev.v); if (prev.t === 'p') return !(prev.v === ')' || prev.v === ']' || prev.v === '}'); return false; };
  const tplBody = () => { let j = i; while (j < s.length) { const c = s[j]; if (c === BS) { j += 2; continue; } if (c === '\n') line++; if (c === '`') { i = j + 1; return 'end'; } if (c === '$' && s[j + 1] === '{') { i = j + 2; return 'expr'; } j++; } i = j; return 'end'; };
  while (i < s.length) {
    const c = s[i];
    if (c === '\n') { line++; nl = true; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '﻿' || c === ' ') { i++; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); const seg = s.slice(i, e < 0 ? s.length : e + 2); line += (seg.match(/\n/g) || []).length; if (/\n/.test(seg)) nl = true; i = e < 0 ? s.length : e + 2; continue; }
    if (c === '"' || c === "'") { const l = line; let j = i + 1; while (j < s.length && s[j] !== c) { if (s[j] === BS) j++; else if (s[j] === '\n') line++; j++; } push('str', s.slice(i + 1, j), l, i); i = j + 1; continue; }
    if (c === '`') { const l = line, a = i; i++; const r = tplBody(); push('tpl', s.slice(a, i), l, a); if (r === 'expr') st.push('tpl'); continue; }
    if (c === '/' && regexOK()) { const l = line; let j = i + 1, cls = false; while (j < s.length) { const d = s[j]; if (d === BS) { j += 2; continue; } if (d === '\n') break; if (cls) { if (d === ']') cls = false; } else if (d === '[') cls = true; else if (d === '/') break; j++; } j++; while (j < s.length && /[a-z]/i.test(s[j])) j++; push('re', s.slice(i, j), l, i); i = j; continue; }
    if (IDS.test(c) || c === BS) { const l = line; let j = i + 1; while (j < s.length && IDC.test(s[j])) j++; push('id', s.slice(i, j), l, i); i = j; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1]))) { let j = i + 1; while (j < s.length && /[0-9a-zA-Z_.]/.test(s[j])) j++; push('num', s.slice(i, j), line, i); i = j; continue; }
    if (c === '{' || c === '(' || c === '[') { push('p', c, line, i); st.push(c); i++; continue; }
    if (c === '}' || c === ')' || c === ']') { const top = st[st.length - 1]; if (c === '}' && top === 'tpl') { st.pop(); const a = i; i++; const r = tplBody(); push('tpl', s.slice(a, i), line, a, { cont: true }); if (r === 'expr') st.push('tpl'); continue; } st.pop(); push('p', c, line, i); i++; continue; }
    let m = null; for (const p of PUN) if (s.startsWith(p, i)) { m = p; break; }
    if (!m) m = c; push('p', m, line, i); i += m.length;
  }
  const ms = []; let bad = 0; for (let k = 0; k < T.length; k++) { const t = T[k]; if (t.t !== 'p') continue; if (t.v === '(' || t.v === '[' || t.v === '{') ms.push(k); else if (t.v === ')' || t.v === ']' || t.v === '}') { const o = ms.pop(); if (o != null) { T[o].match = k; T[k].open = o; if ({ ')': '(', ']': '[', '}': '{' }[t.v] !== T[o].v) bad++; } else bad++; } }
  T.unbalanced = bad + ms.length;
  return T;
}
const OPEN = new Set(['(', '[', '{']), CLOSE = new Set([')', ']', '}']);
const ASG = new Set(['=', '+=', '-=', '*=', '/=', '%=', '||=', '&&=', '??=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=']);
// last token index of the expression that starts at k (stops at , ; a closing bracket, or a new statement after a line break)
function exprEnd(T, k, commaStop = true) {
  let j = k;
  for (; j < T.length; j++) {
    const t = T[j];
    if (t.t === 'p' && OPEN.has(t.v) && t.match != null) { j = t.match; continue; }
    if (t.t === 'tpl' && t.v.endsWith('${')) { let d = t.depth; while (j + 1 < T.length && !(T[j + 1].t === 'tpl' && T[j + 1].depth === d && T[j + 1].v.endsWith('`'))) j++; j++; continue; }
    if (t.t === 'p' && (CLOSE.has(t.v) || t.v === ';' || (commaStop && t.v === ','))) return j - 1;
    if (j > k && t.nl) { const p = T[j - 1]; const endish = p.t !== 'p' || CLOSE.has(p.v); const startish = (t.t === 'id' && !['in', 'instanceof', 'of'].includes(t.v)); if (endish && startish && !(p.t === 'id' && ['return', 'async', 'function', 'new', 'typeof', 'await', 'else'].includes(p.v)) && !(p.t === 'p' && p.v === '=>')) return j - 1; }
  }
  return T.length - 1;
}
const KW = new Set(['if', 'for', 'while', 'return', 'else', 'do', 'switch', 'case', 'default', 'break', 'continue', 'throw', 'try', 'catch', 'finally', 'new', 'typeof', 'delete', 'void', 'in', 'of', 'instanceof', 'function', 'class', 'const', 'let', 'var', 'async', 'await', 'yield', 'this', 'null', 'true', 'false', 'undefined', 'super', 'import', 'export', 'debugger', 'with', 'static', 'extends', 'get', 'set']);
const KW_ID = new Set([...KW].filter(x => !['get', 'set', 'static', 'of', 'async'].includes(x)));

// ---------------------------------------------------------------- scope-aware scan of one script (shared by both layouts)
// returns the tokens + top-level declarations, un-shadowed assignments, member assignments, captures and references
function scanFile(src) {
  const T = tokenize(src);
  const decls = [], assigns = [], members = [], captures = [], refs = [], winComputed = [], objAssign = [];
  const scopes = [{ end: Infinity, names: new Set(), fn: false }];
  const pending = new Map(); const skip = new Set();
  const shadowed = n => { for (let s = scopes.length - 1; s >= 1; s--) if (scopes[s].names.has(n)) return true; return false; };
  const inFn = () => scopes.some(s => s.fn);
  const cur = () => scopes[scopes.length - 1];
  const collect = (a, b, set) => { for (let q = a; q <= b; q++) { const t = T[q]; if (t.t !== 'id' || KW_ID.has(t.v)) continue; const p = T[q - 1], n = T[q + 1]; if (p && (p.v === '.' || p.v === '?.')) continue; if (n && n.v === ':' && !(p && p.v === '?')) continue; if (p && p.v === '=') continue; set.add(t.v); skip.add(q); } };
  const params = (o, set) => { const c = T[o].match; if (c != null) collect(o + 1, c - 1, set); };
  const fnKind = k => { const t = T[k]; if (!t) return false;
    if (t.t === 'id' && (t.v === 'function' || t.v === 'class')) return 'fn';
    if (t.t === 'id' && t.v === 'async') { const n = T[k + 1]; if (n && (n.v === 'function' || n.v === '(' || n.t === 'id')) return 'fn'; }
    if (t.t === 'id' && T[k + 1] && T[k + 1].v === '=>') return 'fn';
    if (t.v === '(') { const m = t.match; if (m != null && T[m + 1] && T[m + 1].v === '=>') return 'fn'; if (T[k + 1] && (T[k + 1].v === 'function' || T[k + 1].v === 'async')) return 'iife'; if (m != null && T[m + 1] && T[m + 1].v === '(') return 'iife'; }
    return false; };
  // initializer that captures an existing global: X | window.X | X.bind(..) | X||.. | typeof X==='function'?X:..
  const captureOf = k => { let t = T[k]; if (!t) return null;
    if (t.t === 'id' && t.v === 'typeof' && T[k + 1] && T[k + 1].t === 'id') { const nm = T[k + 1].v; const e = exprEnd(T, k); for (let q = k + 2; q <= e; q++) if (T[q].v === '?' && T[q + 1] && T[q + 1].v === nm) return { name: nm, how: 'typeof' }; return null; }
    let viaWin = false; if (t.t === 'id' && ['window', 'globalThis', 'self'].includes(t.v) && T[k + 1] && T[k + 1].v === '.' && T[k + 2] && T[k + 2].t === 'id') { k += 2; t = T[k]; viaWin = true; }
    if (t.t !== 'id' || KW_ID.has(t.v)) return null; const a = T[k + 1];
    if (a && ([';', ',', '||', '&&', '??', ')'].includes(a.v) || (a.v === '.' && T[k + 2] && T[k + 2].v === 'bind') || a.nl)) return { name: t.v, how: viaWin ? 'window' : 'alias' };
    return null; };
  for (let k = 0; k < T.length; k++) {
    const t = T[k];
    while (scopes.length > 1 && k >= cur().end) scopes.pop();
    if (t.t === 'p' && t.v === '{') { const ps = pending.get(k); scopes.push({ end: t.match ?? Infinity, names: ps ? ps.set : new Set(), fn: !!(ps && ps.fn) }); continue; }
    if (t.t === 'p' && t.v === '=>') { const p = T[k - 1]; const set = new Set();
      if (p.v === ')' && p.open != null) params(p.open, set); else if (p.t === 'id') { set.add(p.v); skip.add(k - 1); }
      const n = T[k + 1]; if (n && n.v === '{') pending.set(k + 1, { set, fn: true }); else { const e = exprEnd(T, k + 1); scopes.push({ end: e + 1, names: set, fn: true }); }
      continue; }
    if (t.t === 'p' && t.v === '(' && t.match != null && T[t.match + 1] && T[t.match + 1].v === '=>') { collect(k + 1, t.match - 1, new Set()); continue; }
    if (t.t !== 'id') continue;
    const prev = T[k - 1], next = T[k + 1];
    if (next && next.v === '=>') { skip.add(k); continue; }
    if (prev && (prev.v === '.' || prev.v === '?.')) continue;
    const atTop = scopes.length === 1 && t.depth === 0;
    if (t.v === 'function' || t.v === 'class') {
      let q = k + 1; if (T[q] && T[q].v === '*') q++;
      const nameTok = T[q] && T[q].t === 'id' && T[q].v !== 'extends' ? q : null;
      let pp = k - 1; if (T[pp] && T[pp].v === 'async') pp--; const P = T[pp];
      const isDecl = !P || (P.t === 'p' && [';', '{', '}'].includes(P.v)) || (T[pp + 1].nl && P.t !== 'p' && !['return', 'typeof', 'new', 'await', 'yield'].includes(P.v));
      if (t.v === 'function') { const o = (nameTok ?? k) + 1; if (T[o] && T[o].v === '(') { const set = new Set(); if (nameTok != null && !isDecl) set.add(T[nameTok].v); params(o, set); const c = T[o].match; if (T[c + 1] && T[c + 1].v === '{') pending.set(c + 1, { set, fn: true }); } }
      else { let o = (nameTok ?? k) + 1; while (T[o] && T[o].v !== '{') o++; if (T[o]) pending.set(o, { set: new Set(), fn: true }); }
      if (nameTok != null) { skip.add(nameTok); if (isDecl) { const name = T[nameTok].v;
        let end = k; if (t.v === 'function') { const o = nameTok + 1; const c = T[o] && T[o].match; end = c != null && T[c + 1] && T[c + 1].match != null ? T[c + 1].match : k; } else { let o = nameTok + 1; while (T[o] && T[o].v !== '{') o++; end = T[o] && T[o].match != null ? T[o].match : k; }
        if (atTop) decls.push({ name, k: nameTok, line: T[nameTok].line, pos: T[nameTok].pos, kind: t.v, fn: 'fn', a: k, b: end });
        else cur().names.add(name); } }
      continue;
    }
    if (t.v === 'catch' && next && next.v === '(') { const set = new Set(); params(k + 1, set); const c = T[k + 1].match; if (T[c + 1] && T[c + 1].v === '{') pending.set(c + 1, { set, fn: false }); continue; }
    if ((t.v === 'const' || t.v === 'let' || t.v === 'var') && next && (next.t === 'id' || next.v === '{' || next.v === '[')) {
      const d = t.depth; let q = k + 1;
      while (q < T.length) {
        const names = []; const bi = q;
        if (T[q].t === 'id') { names.push(T[q].v); skip.add(q); q++; } else if (T[q].v === '{' || T[q].v === '[') { const c = T[q].match; const s = new Set(); collect(q + 1, c - 1, s); names.push(...s); q = c + 1; } else break;
        let fk = false, initK = null, initE = null;
        if (T[q] && T[q].v === '=') { initK = q + 1; fk = fnKind(q + 1); initE = exprEnd(T, q + 1); }
        if (initK != null && names.length === 1) { const c = captureOf(initK); if (c) captures.push({ alias: names[0], name: c.name, how: c.how, k: bi, line: T[bi].line, pos: T[bi].pos, top: atTop }); }
        for (const n of names) { if (atTop) decls.push({ name: n, k: bi, line: T[bi].line, pos: T[bi].pos, kind: t.v, fn: fk, a: k, b: initE ?? bi }); else if (!(t.v === 'var' && !inFn() && scopes.length > 1 && false)) cur().names.add(n); }
        if (initE != null) q = initE + 1;
        if (T[q] && T[q].v === ',' && T[q].depth === d) { q++; continue; } break;
      }
      continue;
    }
    if (skip.has(k) || KW_ID.has(t.v)) continue;
    // a reference (value use) of a free name
    const isKey = next && next.v === ':' && prev && (prev.v === '{' || prev.v === ',') && !(T[k - 2] && T[k - 2].v === '?');
    const isMethod = next && next.v === '(' && prev && (prev.v === '{' || prev.v === ',' || prev.v === '}' || prev.nl) && next.match != null && T[next.match + 1] && T[next.match + 1].v === '{' && t.depth > 0;
    if (!isKey && !isMethod && !shadowed(t.v)) refs.push({ name: t.v, k, line: t.line, pos: t.pos, inFn: inFn(), call: !!(next && next.v === '('), typeofG: !!(prev && prev.v === 'typeof'), target: !!(next && ASG.has(next.v)) });
    if (['window', 'globalThis', 'self'].includes(t.v) && !shadowed(t.v)) {
      let name = null, q; if (next && next.v === '.' && T[k + 2] && T[k + 2].t === 'id') { name = T[k + 2].v; q = k + 3; } else if (next && next.v === '[' && T[k + 2] && T[k + 2].t === 'str' && T[k + 3] && T[k + 3].v === ']') { name = T[k + 2].v; q = k + 4; }
      if (name && T[q] && ASG.has(T[q].v)) { assigns.push({ name, k, line: t.line, pos: t.pos, op: T[q].v, fn: fnKind(q + 1), rhs: [q + 1, exprEnd(T, q + 1)], viaWin: true, inFn: inFn() }); continue; }
      if (next && next.v === '[' && T[k + 2] && T[k + 2].t === 'id' && T[k + 3] && T[k + 3].v === ']' && T[k + 4] && T[k + 4].v === '=' && T[k + 5] && T[k + 5].v !== '=') {
        // window[n] = ... inside ['a','b'].forEach(n => ...): resolve the names from the literal list
        const v = T[k + 2].v; let list = [];
        for (let s = k - 1; s >= 0; s--) { const x = T[s]; if (x.t === 'id' && x.v === 'forEach' && T[s - 1] && T[s - 1].v === '.' && T[s - 2] && T[s - 2].v === ']' && T[s - 2].open != null && T[s + 1] && T[s + 1].match != null && T[s + 1].match > k && (T[s + 2] && (T[s + 2].v === v || (T[s + 2].v === '(' && T[s + 3] && T[s + 3].v === v)))) { for (let q2 = T[s - 2].open + 1; q2 < s - 2; q2++) if (T[q2].t === 'str') list.push(T[q2].v); break; } }
        const rhs = [k + 5, exprEnd(T, k + 5)];
        let reads = false; for (let s = k - 1; s >= 0 && s > k - 60; s--) if (T[s].t === 'id' && T[s].v === 'window' && T[s + 1] && T[s + 1].v === '[' && T[s + 2] && T[s + 2].v === v && T[s + 3] && T[s + 3].v === ']' && !(T[s + 4] && T[s + 4].v === '=')) { reads = true; break; }
        winComputed.push({ k, line: t.line, pos: t.pos, names: list, fn: fnKind(k + 5), reads, rhs, inFn: inFn() });
        continue;
      }
    }
    if (t.v === 'Object' && next && next.v === '.' && T[k + 2] && T[k + 2].v === 'assign' && T[k + 3] && T[k + 3].v === '(' && T[k + 4] && ['window', 'globalThis', 'self'].includes(T[k + 4].v) && !shadowed(T[k + 4].v) && T[k + 5] && T[k + 5].v === ',' && T[k + 6] && T[k + 6].v === '{' && T[k + 6].match != null) {
      // Object.assign(window, { k: v, m() {..} }) = window.k = v for each key (shorthand { x } copies the same value: not counted)
      const ob = k + 6, d = T[ob].depth + 1; let q = ob + 1;
      while (q < T[ob].match) { let kq = q; if (T[kq].v === 'async' && T[kq + 1] && ![':', ',', '('].includes(T[kq + 1].v)) kq++; const key = T[kq]; if (!key || key.depth !== d || !['id', 'str'].includes(key.t)) break;
        let e;
        if (T[kq + 1] && T[kq + 1].v === ':') { e = exprEnd(T, kq + 2); assigns.push({ name: key.v, k: kq, line: key.line, pos: key.pos, op: '=', fn: fnKind(kq + 2), rhs: [kq + 2, e], viaWin: true, inFn: inFn() }); }
        else if (T[kq + 1] && T[kq + 1].v === '(' && T[kq + 1].match != null && T[T[kq + 1].match + 1] && T[T[kq + 1].match + 1].v === '{') { e = T[T[kq + 1].match + 1].match; assigns.push({ name: key.v, k: kq, line: key.line, pos: key.pos, op: '=', fn: 'fn', rhs: [kq, e], viaWin: true, inFn: inFn() }); }
        else e = kq;
        q = e + 1; if (T[q] && T[q].v === ',') q++; else break; }
    }
    if (t.v === 'Object' && next && next.v === '.' && T[k + 2] && T[k + 2].v === 'assign' && T[k + 3] && T[k + 3].v === '(' && T[k + 4] && T[k + 4].t === 'id' && !shadowed(T[k + 4].v) && T[k + 5] && T[k + 5].v === ',') { objAssign.push({ root: T[k + 4].v, k, line: t.line, pos: t.pos, inFn: inFn() }); continue; }
    const loopRoots = next && (next.v === '.' || next.v === '[') ? loopListAt(T, k, t.v) : null;
    if (loopRoots) { let q = k + 1, p2 = ''; while (T[q] && (T[q].v === '.' || T[q].v === '?.' || T[q].v === '[')) { if (T[q].v === '[') { p2 += '[k]'; q = T[q].match + 1; } else { p2 += '.' + (T[q + 1] ? T[q + 1].v : ''); q += 2; } }
      if (T[q] && ASG.has(T[q].v)) { const fnDepth = scopes.filter(x => x.fn).length - (loopRoots.cb ? 1 : 0); for (const r of loopRoots) members.push({ root: r, path: p2, k, line: t.line, pos: t.pos, op: T[q].v, fn: !!fnKind(q + 1), inFn: fnDepth > 0, loop: true }); }
      continue; }
    if (next && (next.v === '.' || next.v === '[') && !shadowed(t.v)) {
      let q = k + 1, p2 = ''; while (T[q] && (T[q].v === '.' || T[q].v === '?.' || T[q].v === '[')) { if (T[q].v === '[') { const c = T[q].match; p2 += c === q + 2 && ['str', 'num', 'id'].includes(T[q + 1].t) ? '[' + (T[q + 1].t === 'str' ? JSON.stringify(T[q + 1].v) : T[q + 1].v) + ']' : '[expr]'; q = c + 1; } else { p2 += '.' + (T[q + 1] ? T[q + 1].v : ''); q += 2; } }
      if (T[q] && ASG.has(T[q].v)) members.push({ root: t.v, path: p2, k, line: t.line, pos: t.pos, op: T[q].v, fn: !!fnKind(q + 1), inFn: inFn() });
      else if (T[q] && T[q].v === '(' && /^\.(push|unshift|splice)$/.test(p2)) members.push({ root: t.v, path: p2, k, line: t.line, pos: t.pos, op: 'call', fn: false, inFn: inFn() });
    }
    if (next && ASG.has(next.v) && !shadowed(t.v)) { assigns.push({ name: t.v, k, line: t.line, pos: t.pos, op: next.v, fn: fnKind(k + 2), rhs: [k + 2, exprEnd(T, k + 2)], inFn: inFn() }); continue; }
  }
  return { T, decls, assigns, members, captures, refs, winComputed, objAssign };
}
const idsIn = (T, a, b) => { const s = new Set(); for (let j = a; j <= b; j++) if (T[j].t === 'id' && !(T[j - 1] && (T[j - 1].v === '.' || T[j - 1].v === '?.'))) s.add(T[j].v); return s; };
// names passed as arguments to an IIFE that starts at k: (function(o){..})(x) / (o=>..)(x)
const iifeArgs = (T, k) => { const t = T[k]; if (!t || t.v !== '(' || t.match == null) return new Set(); const c = T[t.match + 1]; return c && c.v === '(' && c.match != null ? idsIn(T, t.match + 2, c.match - 1) : new Set(); };
// .replace / .replaceAll whose first argument is a literal containing '<' (an HTML-string patch) inside tokens a..b
function htmlReplaces(T, a, b) { const out = []; for (let j = a; j <= b; j++) { const t = T[j]; if (t.t === 'id' && (t.v === 'replace' || t.v === 'replaceAll') && T[j - 1] && T[j - 1].v === '.' && T[j + 1] && T[j + 1].v === '(') { const x = T[j + 2]; if (x && ['str', 'tpl', 're'].includes(x.t) && x.v.includes('<')) out.push(j); } } return out; }

// ---------------------------------------------------------------- money words (name or body)
const MONEY_PREFIX = ['pay', 'price', 'total', 'cash', 'refund', 'settle', 'share', 'cheque', 'cheq', 'chq', 'petty'];
const MONEY_WORD = new Set(['disc', 'discount', 'discounts', 'fin', 'finance', 'financial', 'inv', 'invoice', 'invoices', 'inventory']);
const words = s => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[^A-Za-z]+|(?<=[a-z])(?=[0-9])/).filter(Boolean).map(w => w.toLowerCase());
const moneyHit = s => { for (const w of words(s)) { if (MONEY_WORD.has(w)) return w; for (const p of MONEY_PREFIX) if (w.startsWith(p)) return w; } return null; };
const moneyInTokens = (T, a, b) => { const hits = new Set(); for (let j = a; j <= b && j < T.length; j++) { const t = T[j]; if ((t.t === 'id' && !KW.has(t.v)) || (t.t === 'str' && t.v.length <= 40)) { const h = moneyHit(t.v); if (h) hits.add(h); } } return [...hits].sort(); };

// ---------------------------------------------------------------- layouts
function layoutOf(root) {
  if (fs.existsSync(path.join(root, 'backend/parts.json'))) { const parts = JSON.parse(fs.readFileSync(path.join(root, 'backend/parts.json'), 'utf8')).filter(p => !p.startsWith('@')); return { repo: 'backend', base: 'backend/src/', files: parts }; }
  if (fs.existsSync(path.join(root, 'src/index.html'))) { const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8'); return { repo: 'frontend', base: 'src/', files: [...html.matchAll(/@@INCLUDE (js\/[^@]+\.js)@@/g)].map(m => m[1]) }; }
  throw new Error('no backend/parts.json or src/index.html under ' + root);
}

// common model: events[] (run order), members[], htmlPatches[], hazards{}, files{}
function analyze(root) {
  const L = layoutOf(root); const S = L.files.map(f => fs.readFileSync(path.join(root, L.base, f), 'utf8').replace(/\r\n/g, '\n'));
  const scans = S.map(scanFile);
  const M = L.repo === 'backend' ? backendEvents(L, S, scans) : frontendEvents(L, S, scans);
  return finish(L, S, scans, M);
}

// ---- backend: one ES module; only load-time statements count. Load time = top level, and the bodies that run while the
// module loads: bare blocks, if/else/try/catch/finally, for/while/do/switch bodies (with or without braces), the body of a
// statement-level IIFE '(function(){..})()' / '(()=>{..})()' / '(function(){..}())', and the body of a bundle function that
// is called as a top-level statement ('init();' / 'await init();'), walked at the call site (steps carry calledFrom).
function backendEvents(L, S, scans) {
  const events = [], members = [], known = new Set(), hoisted = new Map();
  scans.forEach((sc, fi) => { for (const d of sc.decls) if (d.kind === 'function' && sc.T[d.k].depth === 0) { const T = sc.T; const po = d.k + 1; const c = T[po] && T[po].match; hoisted.set(d.name, c != null && T[c + 1] && T[c + 1].v === '{' ? { fi, po, bo: c + 1, bc: T[c + 1].match } : { fi }); } });
  const calling = new Set();
  const walk = (fi, a, b, ctx) => {
    const file = L.files[fi], T = scans[fi].T; const stack = [], loops = [], iifeBody = new Map(); const aliases = ctx.aliases;
    const transparent = () => stack.every(x => x.tr);
    const shadowed = n => ctx.shadow.has(n) || stack.some(x => x.names && x.names.has(n)) || loops.some(x => x.names.has(n));
    const fnFrame = () => { for (let s = stack.length - 1; s >= 0; s--) if (stack[s].fn) return stack[s].names; return ctx.inner ? ctx.shadow : null; };
    const ev = o => { o.file = file; o.fi = fi; if (ctx.callAt) o.calledFrom = ctx.callAt; events.push(o); return o; };
    const headOf = p => p && p.t === 'p' && p.v === ')' && p.open != null && T[p.open - 1] && T[p.open - 1].t === 'id' ? T[p.open - 1].v : null;
    for (let k = a; k <= b; k++) {
      const t = T[k], prev = T[k - 1];
      while (loops.length && k > loops[loops.length - 1].end) loops.pop();
      const atStmt = !prev || (prev.t === 'p' && [';', '{', '}'].includes(prev.v)) || ['if', 'for', 'while', 'with'].includes(headOf(prev)) || (prev.t === 'id' && ['else', 'do'].includes(prev.v)) || (t.nl && !(prev.t === 'p' && !CLOSE.has(prev.v)));
      if (t.t === 'p' && OPEN.has(t.v)) { let tr = false, names = null, fn = false;
        if (t.v === '{' && iifeBody.has(k)) { tr = true; names = iifeBody.get(k); fn = true; }
        else if (t.v === '{' && transparent()) { const h = headOf(prev); if (atStmt) tr = true; else if (prev && prev.t === 'id' && ['try', 'else', 'finally', 'do'].includes(prev.v)) tr = true; else if (['if', 'catch', 'for', 'while', 'switch', 'with'].includes(h)) tr = true;
          if (tr && h === 'catch') { names = new Set(); for (let q = prev.open + 1; q < k - 1; q++) if (T[q].t === 'id') names.add(T[q].v); } }
        else if (t.v === '(' && transparent() && (atStmt || (prev && (prev.v === '!' || prev.v === 'void')))) { const f = iifeAt(T, k); if (f) { tr = true; iifeBody.set(f.bo, f.params); } }
        stack.push({ tr, names: names || (tr ? new Set() : null), fn }); continue; }
      if (t.t === 'p' && CLOSE.has(t.v)) { stack.pop(); continue; }
      if (t.t === 'tpl') { if (t.cont) stack.pop(); if (t.v.endsWith('${')) stack.push({ tr: false }); continue; }
      if (t.t !== 'id' || !transparent() || !atStmt) continue;
      const top = stack.length === 0 && !ctx.inner;
      if (t.v === 'export') continue;
      if (t.v === 'for' && T[k + 1] && T[k + 1].v === '(' && T[k + 1].match != null) { // loop variables shadow; 'for (const v of [A, B])' keeps the list
        const c = T[k + 1].match, names = new Set(); let list = null;
        if (T[k + 2] && ['const', 'let', 'var'].includes(T[k + 2].v)) { const v = T[k + 3]; if (v && v.t === 'id') { names.add(v.v); if (T[k + 4] && T[k + 4].v === 'of' && T[k + 5] && T[k + 5].v === '[' && T[k + 5].match === c - 1) list = literalIds(T, k + 5); } else if (v && (v.v === '{' || v.v === '[') && v.match != null) for (let q = k + 4; q < v.match; q++) if (T[q].t === 'id') names.add(T[q].v); }
        const end = T[c + 1] && T[c + 1].v === '{' ? T[c + 1].match : exprEnd(T, c + 1, false) + 1;
        loops.push({ names, list, var: list ? T[k + 3].v : null, end }); k = c; continue; }
      let kk = k; if (t.v === 'async' && T[k + 1] && T[k + 1].v === 'function') kk = k + 1;
      if (T[kk].v === 'function' || T[kk].v === 'class') { let j = kk + 1; if (T[j] && T[j].v === '*') j++; const nm = T[j] && T[j].t === 'id' ? T[j].v : null;
        if (nm && top) { let b2 = j; const o = j + 1; if (T[kk].v === 'function') { const c = T[o] && T[o].match; if (c != null && T[c + 1] && T[c + 1].match != null) b2 = T[c + 1].match; } else { let q = o; while (T[q] && T[q].v !== '{') q++; if (T[q] && T[q].match != null) b2 = T[q].match; }
          ev({ name: nm, kind: known.has(nm) ? 'REDECL' : 'DEF', decl: T[kk].v, line: T[j].line, pos: T[j].pos, a: k, b: b2 }); known.add(nm); }
        else if (nm) { const f = fnFrame() || (stack.length ? stack[stack.length - 1].names : null); if (f) f.add(nm); }
        k = j; continue; }
      if (['const', 'let', 'var'].includes(t.v)) { let j = k + 1;
        while (j < T.length) { const nt = T[j]; let names = []; let endPat = j;
          if (nt.t === 'id') names = [nt.v]; else if (nt.v === '{' || nt.v === '[') { endPat = nt.match; for (let q = j + 1; q < endPat; q++) if (T[q].t === 'id' && T[q + 1] && [',', '}', ']', '='].includes(T[q + 1].v) && !(T[q - 1] && T[q - 1].v === '=')) names.push(T[q].v); }
          let e2 = endPat + 1, rhs = null; if (T[e2] && T[e2].v === '=') { const end = exprEnd(T, e2 + 1); rhs = [e2 + 1, end]; e2 = end + 1; }
          for (const nm of names) {
            if (top) { ev({ name: nm, kind: known.has(nm) ? 'REDECL' : 'DEF', decl: t.v, line: nt.line, pos: nt.pos, a: k, b: rhs ? rhs[1] : j }); known.add(nm); continue; }
            if (rhs) { const c = rhs[0] === rhs[1] && T[rhs[0]].t === 'id' ? T[rhs[0]].v : (T[rhs[0]].v === 'typeof' && T[rhs[0] + 1] ? T[rhs[0] + 1].v : null); if (c && (known.has(c) || hoisted.has(c)) && !shadowed(c)) aliases.set(nm, c); }
            // a local of a block / IIFE / called function shadows a global of the same name ('var' in a bare top-level block is the module's own)
            const f = t.v === 'var' ? fnFrame() : (stack.length ? stack[stack.length - 1].names : ctx.shadow); if (f) f.add(nm);
          }
          if (T[e2] && T[e2].v === ',') { j = e2 + 1; continue; } break; }
        continue; }
      // load-time call of a bundle function as a whole statement: walk its body here (once per call chain)
      { let cq = k; if (t.v === 'await' && T[k + 1] && T[k + 1].t === 'id') cq = k + 1;
        const cn = T[cq].v, h = hoisted.get(cn);
        if (h && h.bo != null && T[cq + 1] && T[cq + 1].v === '(' && T[cq + 1].match != null && !shadowed(cn) && !(T[cq - 1] && (T[cq - 1].v === '.' || T[cq - 1].v === '?.'))) {
          const ce = T[cq + 1].match, after = T[ce + 1];
          if ((!after || (after.t === 'p' && [';', '}'].includes(after.v)) || after.nl) && !calling.has(cn)) {
            calling.add(cn); const sh = new Set(); const HT = scans[h.fi].T; for (let q = h.po + 1; q < HT[h.po].match; q++) if (HT[q].t === 'id' && !(HT[q - 1] && (HT[q - 1].v === '=' || HT[q - 1].v === '.'))) sh.add(HT[q].v);
            walk(h.fi, h.bo + 1, h.bc - 1, { inner: true, shadow: sh, aliases: new Map(), callAt: file + ':' + T[cq].line + ' ' + cn + '()' });
            calling.delete(cn); k = ce; continue; } } }
      if (KW.has(t.v)) continue;
      let j = k + 1, p2 = t.v; while (T[j] && T[j].t === 'p' && (T[j].v === '.' || T[j].v === '[')) { if (T[j].v === '.') { p2 += '.' + (T[j + 1] && T[j + 1].v); j += 2; } else { p2 += '[]'; j = T[j].match + 1; } }
      const nm = t.v;
      const lp = loops.find(x => x.var === nm && x.list);
      if (T[j] && T[j].t === 'p' && ['=', '+=', '||=', '??=', '&&=', '-='].includes(T[j].v)) { const end = exprEnd(T, j + 1, false);
        if (lp && p2 !== nm) { for (const r of lp.list) if (known.has(r) || hoisted.has(r)) members.push({ root: r, path: p2.slice(nm.length), how: (p2.endsWith('[]') ? '[k]=' : '.prop=') + ' (loop)', file, fi, line: t.line, pos: t.pos, fn: false }); k = end; continue; }
        if (shadowed(nm)) { k = end; continue; }
        const early = !known.has(nm) && hoisted.has(nm); if (!known.has(nm) && !early) { ev({ name: nm, kind: 'UNDECLARED', line: t.line, pos: t.pos, a: k, b: end }); continue; }
        if (p2 === nm) { const ids = idsIn(T, j + 1, end); const al = [...aliases].filter(([al2, tg]) => tg === nm && ids.has(al2)).map(x => x[0]);
          ev({ name: nm, kind: ids.has(nm) || al.length ? 'WRAP' : 'REPLACE', via: ids.has(nm) ? 'old-value-passed' : al.length ? 'alias ' + al.join(',') : '', beforeDecl: early || undefined, line: t.line, pos: t.pos, a: k, b: end, rhs: [j + 1, end] }); }
        else members.push({ root: nm, path: p2.slice(nm.length), how: p2.endsWith('[]') ? '[k]=' : '.prop=', file, fi, line: t.line, pos: t.pos, fn: false });
        k = end; continue; }
      if (T[j] && T[j].v === '(') { const m = p2.match(/^(\w+)\.(push|unshift|splice|set|add|delete)$/);
        if (m && known.has(m[1]) && !shadowed(m[1])) { members.push({ root: m[1], path: p2.slice(m[1].length), how: m[2], file, fi, line: t.line, pos: t.pos }); continue; }
        if (p2 === 'Object.assign' && T[j + 1] && T[j + 1].t === 'id') { const r = T[j + 1].v; const rl = loops.find(x => x.var === r && x.list);
          if (rl) { for (const r2 of rl.list) if (known.has(r2)) members.push({ root: r2, path: '', how: 'Object.assign (loop)', file, fi, line: t.line, pos: t.pos }); continue; }
          if (known.has(r) && !shadowed(r)) { members.push({ root: r, path: '', how: 'Object.assign', file, fi, line: t.line, pos: t.pos }); continue; } } }
    }
  };
  L.files.forEach((file, fi) => walk(fi, 0, scans[fi].T.length - 1, { inner: false, shadow: new Set(), aliases: new Map() }));
  return { events, members, scope: 'module' };
}
// statement IIFE starting at the '(' at k: (function(..){..})(..) | (async (..)=>{..})() | (v=>{..})() | (function(){..}()) | (..).call(..)
function iifeAt(T, k) {
  const t = T[k]; if (!t || t.match == null) return null; let q = k + 1; if (T[q] && T[q].v === 'async') q++;
  let po = null, bo = null, single = null;
  if (T[q] && T[q].v === 'function') { let r = q + 1; if (T[r] && T[r].v === '*') r++; if (T[r] && T[r].t === 'id') r++; if (T[r] && T[r].v === '(' && T[r].match != null) { po = r; const c = T[r].match; if (T[c + 1] && T[c + 1].v === '{') bo = c + 1; } }
  else if (T[q] && T[q].v === '(' && T[q].match != null && T[T[q].match + 1] && T[T[q].match + 1].v === '=>') { po = q; const ar = T[q].match + 1; if (T[ar + 1] && T[ar + 1].v === '{') bo = ar + 1; }
  else if (T[q] && T[q].t === 'id' && T[q + 1] && T[q + 1].v === '=>' && T[q + 2] && T[q + 2].v === '{') { single = T[q].v; bo = q + 2; }
  if (bo == null || T[bo].match == null) return null; const bc = T[bo].match; if (bc >= t.match) return null;
  const n1 = T[bc + 1], n2 = T[t.match + 1];
  const called = (n1 && n1.v === '(' && n1.match === t.match - 1) || (n1 && n1.v === ')' && bc + 1 === t.match && n2 && (n2.v === '(' || (n2.v === '.' && T[t.match + 2] && ['call', 'apply'].includes(T[t.match + 2].v))));
  if (!called) return null;
  const params = new Set(); if (single) params.add(single); else for (let r = po + 1; r < T[po].match; r++) if (T[r].t === 'id' && !(T[r - 1] && (T[r - 1].v === '=' || T[r - 1].v === '.'))) params.add(T[r].v);
  return { bo, params };
}
// identifiers of a literal list '[A, B, C]' at k (null when anything else is inside)
function literalIds(T, k) { const out = []; for (let q = k + 1; q < T[k].match; q++) { const x = T[q]; if (x.t === 'id' && !KW_ID.has(x.v)) out.push(x.v); else if (!(x.t === 'p' && x.v === ',')) return null; } return out; }
// list of a 'for (const v of [A, B])' or '[A, B].forEach((v) => ..)' / '.forEach(function (v) {..})' that encloses token k (scripts)
function loopListAt(T, k, v) {
  for (let s = k - 1; s >= 0 && s > k - 400; s--) { const x = T[s];
    if (x.t === 'id' && x.v === 'for' && T[s + 1] && T[s + 1].v === '(' && T[s + 1].match != null && T[s + 3] && T[s + 3].v === v && ['const', 'let', 'var'].includes(T[s + 2].v) && T[s + 4] && T[s + 4].v === 'of' && T[s + 5] && T[s + 5].v === '[' && T[s + 5].match === T[s + 1].match - 1) {
      const c = T[s + 1].match; const end = T[c + 1] && T[c + 1].v === '{' ? T[c + 1].match : exprEnd(T, c + 1, false); if (k > c && k <= end) return literalIds(T, s + 5); }
    if (x.t === 'id' && x.v === 'forEach' && T[s - 1] && T[s - 1].v === '.' && T[s - 2] && T[s - 2].v === ']' && T[s - 2].open != null && T[s + 1] && T[s + 1].v === '(' && T[s + 1].match != null && T[s + 1].match > k) {
      let q = s + 2; if (T[q] && T[q].v === 'function') q++; if (T[q] && T[q].v === '(') q++; if (T[q] && T[q].v === v) { const l = literalIds(T, T[s - 2].open); if (l) l.cb = true; return l; } } }
  return null;
}

// ---- frontend: classic scripts in one global scope; un-shadowed assignments anywhere count for function-valued globals
function frontendEvents(L, S, scans) {
  const ord = (fi, pos) => fi * 1e8 + pos;
  const firstDecl = new Map(); const declared = new Set();
  scans.forEach((sc, fi) => sc.decls.forEach(d => { declared.add(d.name); const o = ord(fi, d.pos); if (!firstDecl.has(d.name) || firstDecl.get(d.name).o > o) firstDecl.set(d.name, { o, d }); }));
  const winNames = new Set(); scans.forEach(sc => sc.assigns.filter(a => a.viaWin).forEach(a => winNames.add(a.name)));
  const isFnName = n => { const f = firstDecl.get(n); return !!(f && f.d.fn === 'fn'); };
  const events = [];
  scans.forEach((sc, fi) => {
    const file = L.files[fi], T = sc.T;
    for (const d of sc.decls) events.push({ name: d.name, kind: 'decl', decl: d.kind, fn: d.fn, file, fi, line: d.line, pos: d.pos, a: d.a, b: d.b });
    for (const a of sc.assigns) { if (!declared.has(a.name) && !(a.viaWin && winNames.has(a.name))) continue;
      const reads = a.fn === 'iife' && iifeArgs(T, a.rhs[0]).has(a.name);
      if (!(isFnName(a.name) || a.fn === 'fn' || reads)) continue;
      events.push({ name: a.name, kind: 'assign', viaWin: a.viaWin || undefined, fnv: a.fn, reads, file, fi, line: a.line, pos: a.pos, a: a.k, b: a.rhs[1], rhs: a.rhs, inFn: a.inFn }); }
    for (const w of sc.winComputed) for (const n of w.names) if (declared.has(n) || winNames.has(n)) events.push({ name: n, kind: 'assign', viaWin: true, computed: true, reads: w.reads, file, fi, line: w.line, pos: w.pos, a: w.k, b: w.rhs[1], rhs: w.rhs, inFn: w.inFn });
  });
  events.sort((x, y) => ord(x.fi, x.pos) - ord(y.fi, y.pos) || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
  const seen = new Set(); const capBy = new Map();
  scans.forEach((sc, fi) => sc.captures.forEach(c => { const key = fi + '|' + c.name; if (!capBy.has(key)) capBy.set(key, []); capBy.get(key).push(c); }));
  for (const e of events) {
    const first = !seen.has(e.name); seen.add(e.name);
    if (first) { e.kind = 'DEF'; if (!e.decl) e.beforeDecl = firstDecl.has(e.name) && firstDecl.get(e.name).o > ord(e.fi, e.pos) ? true : undefined; continue; }
    if (e.kind === 'decl') { e.kind = 'REDECL'; continue; }
    const caps = (capBy.get(e.fi + '|' + e.name) || []).filter(c => c.pos < e.pos && e.pos - c.pos < 3000);
    if (e.reads) { e.kind = 'WRAP'; e.via = e.computed ? 'window[n] captured' : 'old-value-passed'; }
    else if (caps.length) { const c = caps[caps.length - 1]; e.kind = 'WRAP'; e.via = (c.how === 'typeof' ? 'typeof-guarded alias ' : c.how === 'window' ? 'window alias ' : 'alias ') + c.alias; }
    else e.kind = 'REPLACE';
  }
  const fnEvents = events.filter(e => e.kind !== 'DEF' || true);
  // member patches of user globals: Object.assign(X,..), X.y=, X[k]= from a later file, or function-valued, at load time
  const firstFile = new Map(); for (const [n, f] of firstDecl) firstFile.set(n, Math.floor(f.o / 1e8));
  const members = [];
  scans.forEach((sc, fi) => {
    const file = L.files[fi];
    for (const m of sc.members) { if (!declared.has(m.root)) continue; const ff = firstFile.get(m.root); if (!(m.fn || !m.inFn)) continue; if (ff > fi) continue;
      if (ff === fi && !m.fn) continue;
      members.push({ root: m.root, path: m.path, how: (m.op === 'call' ? m.path.slice(1) : (m.path.startsWith('[') ? '[k]=' : '.prop=')) + (m.loop ? ' (loop)' : ''), fn: m.fn || undefined, file, fi, line: m.line, pos: m.pos, inFn: m.inFn || undefined }); }
    for (const m of sc.objAssign) { if (!declared.has(m.root) || m.inFn) continue; if (firstFile.get(m.root) > fi) continue; members.push({ root: m.root, path: '', how: 'Object.assign', file, fi, line: m.line, pos: m.pos }); }
  });
  return { events: fnEvents, members, scope: 'scripts' };
}

// ---------------------------------------------------------------- common report
function finish(L, S, scans, M) {
  const { events, members } = M; const isBE = L.repo === 'backend';
  const chainKinds = new Set(['DEF', 'WRAP', 'REPLACE', 'REDECL']);
  const by = new Map(); for (const e of events) if (chainKinds.has(e.kind)) { if (!by.has(e.name)) by.set(e.name, []); by.get(e.name).push(e); }
  const loc = e => e.file + ':' + e.line;
  // HTML-string patches: .replace('<..') inside the new value of a wrapper (applied to the captured original's output)
  const htmlPatches = [];
  for (const e of events) if (e.kind === 'WRAP' && e.rhs) for (const j of htmlReplaces(scans[e.fi].T, e.rhs[0], e.rhs[1])) htmlPatches.push({ name: e.name, file: e.file, line: scans[e.fi].T[j].line });
  // money: name or body (identifiers and short strings of every step)
  const chains = [];
  for (const [name, steps] of by) {
    const money = new Set(); const nm = moneyHit(name); if (nm) money.add('name:' + nm);
    if (steps.length > 1) for (const s of steps) for (const w of moneyInTokens(scans[s.fi].T, s.a, s.b)) money.add(w);
    chains.push({ name, len: steps.length, wraps: steps.filter(s => s.kind === 'WRAP').length, replaces: steps.filter(s => s.kind === 'REPLACE').length, redecls: steps.filter(s => s.kind === 'REDECL').length,
      files: [...new Set(steps.map(s => s.file))].length, money: steps.length > 1 && money.size ? [...money].sort() : undefined,
      steps: steps.map(s => ({ kind: s.kind, at: loc(s), decl: s.decl, via: s.via || undefined, beforeDecl: s.beforeDecl, window: s.viaWin ? (s.computed ? 'window[n]' : 'window.X') : undefined, inFn: s.kind !== 'DEF' && s.inFn ? true : undefined, calledFrom: s.calledFrom })) });
  }
  chains.sort((a, b) => b.len - a.len || (a.name < b.name ? -1 : 1));
  const multi = chains.filter(c => c.len > 1);
  // per file
  const files = {}; L.files.forEach((f, fi) => { const src = S[fi]; files[f] = { order: fi, lines: src.split('\n').length, bytes: Buffer.byteLength(src), newNames: 0, wraps: 0, replaces: 0, redecls: 0, members: 0, tokens: scans[fi].T.length }; });
  for (const [, steps] of by) steps.forEach(s => { const r = files[s.file]; if (s.kind === 'DEF') r.newNames++; else if (s.kind === 'WRAP') r.wraps++; else if (s.kind === 'REPLACE') r.replaces++; else r.redecls++; });
  for (const m of members) files[m.file].members++;
  const patches = r => r.wraps + r.replaces + r.redecls + r.members;
  const patchOnly = Object.keys(files).filter(f => files[f].newNames === 0 && patches(files[f]) > 0);
  const commentOnly = Object.keys(files).filter(f => files[f].tokens === 0);
  const sideEffectOnly = Object.keys(files).filter(f => files[f].tokens > 0 && files[f].newNames === 0 && patches(files[f]) === 0);
  // member patches per target
  const memberTargets = {}; for (const m of members) { const r = memberTargets[m.root] ||= { total: 0, byHow: {}, files: new Set() }; r.total++; r.byHow[m.how] = (r.byHow[m.how] || 0) + 1; r.files.add(m.file); }
  for (const r of Object.values(memberTargets)) r.files = r.files.size;
  // ---------------- hazards
  const ordOf = (fi, pos) => fi * 1e8 + pos;
  const firstOf = new Map(); for (const [n, st] of by) firstOf.set(n, st[0]);
  const hz = { unbalancedBrackets: scans.map((sc, fi) => sc.T.unbalanced ? { file: L.files[fi], count: sc.T.unbalanced } : null).filter(Boolean), wrapperBeforeDeclaration: [], sameScriptDuplicateDeclarations: [], crossScriptRedeclarations: [], eagerBindings: [], forwardReferences: [], undeclaredAssignments: [] };
  for (const [n, st] of by) { const w = st.filter(s => s.beforeDecl); for (const s of w) { const d = st.find(x => x.decl); hz.wrapperBeforeDeclaration.push({ name: n, at: loc(s), kind: s.kind, declaredAt: d ? loc(d) : null }); } }
  // duplicate function declarations: same script = hoisting, the last one wins (backend: the whole bundle is one script)
  const fdecl = new Map(); scans.forEach((sc, fi) => sc.decls.filter(d => d.kind === 'function' && sc.T[d.k].depth === 0).forEach(d => { if (!fdecl.has(d.name)) fdecl.set(d.name, []); fdecl.get(d.name).push({ fi, file: L.files[fi], line: d.line, pos: d.pos }); }));
  for (const [n, ds] of fdecl) { if (ds.length < 2) continue;
    const groups = isBE ? [ds] : Object.values(ds.reduce((o, d) => ((o[d.fi] ||= []).push(d), o), {}));
    for (const g of groups) if (g.length > 1) hz.sameScriptDuplicateDeclarations.push({ name: n, at: g.map(d => d.file + ':' + d.line), live: g[g.length - 1].file + ':' + g[g.length - 1].line });
    if (!isBE && new Set(ds.map(d => d.fi)).size > 1) hz.crossScriptRedeclarations.push({ name: n, at: ds.map(d => d.file + ':' + d.line) }); }
  const dupLive = new Map(); for (const h of hz.sameScriptDuplicateDeclarations) dupLive.set(h.name, h);
  // eager bindings: a load-time value use (not a call, not typeof, not a wrapper's own capture) of a function that is
  // re-defined later — it keeps the version of that moment (or, for duplicate declarations, the hoisted LAST copy)
  const wrapRanges = new Map(); for (const e of events) if (e.rhs && (e.kind === 'WRAP' || e.kind === 'REPLACE' || e.kind === 'DEF')) { const key = e.fi; if (!wrapRanges.has(key)) wrapRanges.set(key, []); wrapRanges.get(key).push([e.a, e.rhs[1], e.name]); }
  const capturedAlias = new Set(); scans.forEach((sc, fi) => sc.captures.forEach(c => capturedAlias.add(fi + ':' + c.k)));
  scans.forEach((sc, fi) => { const T = sc.T;
    const capTok = new Set(); sc.captures.forEach(c => { for (let q = c.k; q < c.k + 12 && q < T.length; q++) if (T[q].t === 'id' && T[q].v === c.name) capTok.add(q); });
    for (const r of sc.refs) {
      if (r.inFn || r.call || r.typeofG || r.target) continue; const st = by.get(r.name); if (!st || capTok.has(r.k)) continue;
      const first = st[0]; if (!(first.decl === 'function' || first.fn === 'fn' || st.length > 1)) continue;
      if ((wrapRanges.get(fi) || []).some(([a, b, n]) => n === r.name && r.k >= a && r.k <= b)) continue;
      const T1 = T[r.k + 1], P1 = T[r.k - 1]; if (T1 && (T1.v === '.' || T1.v === '?.' || T1.v === '[')) continue; // X.prop / X[k]: reads a member, not the function value
      if (P1 && ['==', '===', '!=', '!==', '!', '&&', '||', 'if'].includes(P1.v)) continue; if (T1 && ['==', '===', '!=', '!==', '&&', '||', '?'].includes(T1.v)) continue; // existence tests
      const o = ordOf(fi, r.pos); const later = st.filter(s => ordOf(s.fi, s.pos) > o && s.kind !== 'DEF');
      const dup = dupLive.get(r.name); const dupHit = dup && (isBE || dup.at.every(x => x.startsWith(L.files[fi] + ':'))) && dup.at.length > 1;
      if (!later.length && !dupHit) continue;
      if (hz.eagerBindings.some(h => h.name === r.name && h.at === L.files[fi] + ':' + r.line)) continue;
      hz.eagerBindings.push({ name: r.name, at: L.files[fi] + ':' + r.line, binds: dupHit ? dup.live + ' (hoisted last declaration)' : 'the version current at this line', missesLater: later.filter(s => !(s.kind === 'REDECL' && dupHit)).map(loc) });
    } });
  // forward references: a file uses a global that is first defined only in a LATER file
  scans.forEach((sc, fi) => { const seen = new Set();
    for (const r of sc.refs) { if (r.target) continue; const f = firstOf.get(r.name); if (!f || f.fi <= fi) continue; const key = r.name + '|' + (r.inFn ? 1 : 0) + (r.typeofG ? 1 : 0); if (seen.has(key)) continue; seen.add(key);
      hz.forwardReferences.push({ name: r.name, at: L.files[fi] + ':' + r.line, definedAt: loc(f), decl: f.decl || 'assign', loadTime: !r.inFn || undefined, typeofGuarded: r.typeofG || undefined, call: r.call || undefined }); } });
  for (const e of events) if (e.kind === 'UNDECLARED') hz.undeclaredAssignments.push({ name: e.name, at: loc(e) });
  // ---------------- summary
  const kinds = {}; for (const c of chains) for (const s of c.steps) kinds[s.kind] = (kinds[s.kind] || 0) + 1;
  const via = {}; for (const c of chains) for (const s of c.steps) if (s.kind === 'WRAP') { const k = s.window === 'window[n]' ? 'window[n]' : (s.via || '').replace(/ .*$/, '').replace(/^typeof-guarded$/, 'typeof-guarded-alias').replace(/^window$/, 'window-alias'); via[k] = (via[k] || 0) + 1; }
  const hist = {}; for (const c of multi) hist[c.len] = (hist[c.len] || 0) + 1;
  const big = files[L.files.reduce((a, f) => files[f].bytes > files[a].bytes ? f : a, L.files[0])];
  const biggest = L.files.reduce((a, f) => files[f].bytes > files[a].bytes ? f : a, L.files[0]);
  const redefInBiggest = chains.reduce((a, c) => a + c.steps.filter(s => s.kind !== 'DEF' && s.at.startsWith(biggest + ':')).length, 0);
  const htmlBy = {}; for (const h of htmlPatches) htmlBy[h.name] = (htmlBy[h.name] || 0) + 1;
  const summary = {
    repo: L.repo, files: L.files.length, globalNames: chains.length, namesDefinedMoreThanOnce: multi.length,
    redefinitionEvents: (kinds.WRAP || 0) + (kinds.REPLACE || 0) + (kinds.REDECL || 0), wrap: kinds.WRAP || 0, replace: kinds.REPLACE || 0, redecl: kinds.REDECL || 0, wrapVia: sortObj(via, num),
    wrapperChains: multi.filter(c => c.wraps).length, crossFileChains: multi.filter(c => c.files > 1).length, sameFileOnlyChains: multi.filter(c => c.files === 1).length,
    chainLengthHistogram: hist, longest: multi.slice(0, 12).map(c => c.name + ' ' + c.len),
    biggestFile: { file: biggest, bytes: big.bytes, redefinitionsInside: redefInBiggest },
    patchOnlyFiles: patchOnly.length, sideEffectOnlyFiles: sideEffectOnly.length, commentOnlyFiles: commentOnly.length,
    htmlStringPatches: htmlPatches.length, htmlStringPatchFiles: new Set(htmlPatches.map(h => h.file)).size, htmlStringPatchesByName: sortObj(htmlBy, num),
    memberPatches: members.length, memberPatchTargets: Object.keys(memberTargets).length,
    roleMapPatches: sortObj(Object.fromEntries(Object.entries(memberTargets).filter(([k]) => /_ACTIONS$|^TILES$/.test(k)).map(([k, v]) => [k, v.total])), num),
    roleMapObjectAssign: members.filter(m => /_ACTIONS$|^TILES$/.test(m.root) && m.how === 'Object.assign').length,
    roleMapObjectAssignFiles: new Set(members.filter(m => /_ACTIONS$|^TILES$/.test(m.root) && m.how === 'Object.assign').map(m => m.file)).size,
    moneyChains: multi.filter(c => c.money).length,
    hazards: Object.fromEntries(Object.entries(hz).map(([k, v]) => [k, v.length])),
  };
  return {
    tool: 'redef', version: 2, rules: { backend: 'load-time statements of one ES module (top level, bare blocks, if/else/try/catch/finally, for/while/do/switch bodies, statement IIFEs, bodies of bundle functions called as top-level statements); locals, params and loop variables shadow; hoisting is bundle-wide', frontend: 'classic scripts sharing one global scope; un-shadowed assignments anywhere count for function-valued globals, plus window.X=, window[n]= and Object.assign(window, {..}) keys; hoisting per script', members: 'X.p=, X[k]=, push/unshift/splice, Object.assign(X,..) of an earlier global; a loop variable over a literal list counts once per listed global (loop)', wrap: 'new value reads the old one: alias captured in the same file before (frontend: within 3000 chars), typeof-guarded alias, window[n] captured, or the old value passed into an IIFE', money: 'chain name or an identifier/short string of any step contains pay*|price*|total*|cash*|refund*|settle*|share*|cheq*|chq*|petty* or the word disc|discount|fin|finance|inv|invoice|inventory' },
    summary, chains, members: members.map(m => ({ root: m.root, how: m.how, path: m.path || undefined, at: m.file + ':' + m.line, fn: m.fn || undefined })),
    memberTargets: sortObj(Object.fromEntries(Object.entries(memberTargets).map(([k, v]) => [k, { total: v.total, files: v.files, byHow: sortObj(v.byHow) }])), x => x.total),
    htmlPatches: htmlPatches.map(h => ({ name: h.name, at: h.file + ':' + h.line })), hazards: hz,
    files: { patchOnly, sideEffectOnly, commentOnly, perFile: files },
  };
}
function sortObj(o, val) { const e = Object.entries(o); e.sort((a, b) => (val ? val(b[1]) - val(a[1]) : 0) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); return Object.fromEntries(e); }
const num = x => x;

// ---------------------------------------------------------------- text
function text(R) {
  const s = R.summary, o = []; const p = x => o.push(x);
  p(`redef ${s.repo}: ${s.files} files, ${s.globalNames} global names`);
  p(`names defined >1: ${s.namesDefinedMoreThanOnce}   (cross-file ${s.crossFileChains}, same-file only ${s.sameFileOnlyChains}, with a wrapper ${s.wrapperChains})`);
  p(`re-definitions: ${s.redefinitionEvents} = WRAP ${s.wrap} + REPLACE ${s.replace} + REDECL ${s.redecl}   wrap via ${JSON.stringify(s.wrapVia)}`);
  p(`inside the biggest file ${s.biggestFile.file} (${s.biggestFile.bytes} B): ${s.biggestFile.redefinitionsInside} re-definitions`);
  p(`chains by length: ${Object.entries(s.chainLengthHistogram).map(([k, v]) => k + ':' + v).join(' ')}`);
  p(`longest: ${s.longest.join(', ')}`);
  p(`patch-only files ${s.patchOnlyFiles}, side-effect-only files ${s.sideEffectOnlyFiles}, comment-only files ${s.commentOnlyFiles}`);
  if (R.files.patchOnly.length) p('  patch-only: ' + R.files.patchOnly.join(' '));
  if (R.files.commentOnly.length) p('  comment-only: ' + R.files.commentOnly.join(' '));
  if (R.files.sideEffectOnly.length) p('  side-effect-only: ' + R.files.sideEffectOnly.join(' '));
  p(`HTML-string patches: ${s.htmlStringPatches} in ${s.htmlStringPatchFiles} files  ${Object.entries(s.htmlStringPatchesByName).slice(0, 10).map(([k, v]) => k + ' ' + v).join(', ')}`);
  p(`member patches: ${s.memberPatches} on ${s.memberPatchTargets} targets; role maps ${Object.entries(s.roleMapPatches).map(([k, v]) => k + ' ' + v).join(', ') || 'none'} (of which Object.assign ${s.roleMapObjectAssign} in ${s.roleMapObjectAssignFiles} files)`);
  for (const [k, v] of Object.entries(R.memberTargets).slice(0, 25)) p(`  ${k} ${v.total} (${Object.entries(v.byHow).map(([a, b]) => a + ' ' + b).join(', ')}; ${v.files} files)`);
  const mc = R.chains.filter(c => c.money); p(`money-touching chains: ${mc.length}`);
  p('  ' + mc.map(c => c.name + '[' + c.len + ']').join(' '));
  const hz = R.hazards; for (const h of hz.unbalancedBrackets) p(`UNBALANCED brackets in ${h.file}: ${h.count} (the counts below are unreliable for this file)`);
  p(`hazards: ${Object.entries(s.hazards).map(([k, v]) => k + ' ' + v).join(', ')}`);
  for (const h of hz.wrapperBeforeDeclaration) p(`  wrapper before declaration: ${h.name} ${h.kind} at ${h.at}, declared at ${h.declaredAt}`);
  for (const h of hz.sameScriptDuplicateDeclarations) p(`  duplicate declaration: ${h.name} ${h.at.join(' ')} -> live ${h.live}`);
  for (const h of hz.crossScriptRedeclarations) p(`  cross-script re-declaration: ${h.name} ${h.at.join(' ')}`);
  for (const h of hz.eagerBindings.slice(0, 30)) p(`  eager binding: ${h.name} at ${h.at} binds ${h.binds}${h.missesLater.length ? '; misses ' + h.missesLater.length + ' later layer(s) from ' + h.missesLater[0] : ''}`);
  if (hz.eagerBindings.length > 30) p(`  ... ${hz.eagerBindings.length - 30} more eager bindings in the JSON`);
  const fl = hz.forwardReferences.filter(h => h.loadTime && !h.typeofGuarded); p(`  forward references: ${hz.forwardReferences.length} (load-time, not typeof-guarded: ${fl.length})`);
  for (const h of fl.slice(0, 20)) p(`    ${h.name} used at ${h.at}, defined later at ${h.definedAt} (${h.decl})${h.call ? ' CALL' : ''}`);
  for (const h of hz.undeclaredAssignments) p(`  assignment to an undeclared name: ${h.name} at ${h.at}`);
  return o.join('\n') + '\n';
}

// ---------------------------------------------------------------- compare
function compare(a, b) {
  const o = []; const p = x => o.push(x);
  const flat = (x, pre = '') => Object.entries(x).flatMap(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) ? flat(v, pre + k + '.') : typeof v === 'number' ? [[pre + k, v]] : []);
  if (a.summary.repo !== b.summary.repo) return null;
  const A = new Map(flat(a.summary)), B = new Map(flat(b.summary));
  p(`redef compare (${a.summary.repo}): ${[...new Set([...A.keys(), ...B.keys()])].length} numbers`);
  for (const k of [...new Set([...A.keys(), ...B.keys()])].sort()) { const x = A.get(k) ?? 0, y = B.get(k) ?? 0; if (x !== y) p(`  ${k}: ${x} -> ${y} (${y - x > 0 ? '+' : ''}${y - x})`); }
  const noLines = st => JSON.stringify(st.map(s => ({ ...s, at: s.at.replace(/:\d+$/, ''), via: s.via ? s.via.replace(/ .*$/, '') : undefined, calledFrom: s.calledFrom ? s.calledFrom.replace(/:\d+ /, ' ') : undefined }))); let moved = 0;
  const ca = new Map(a.chains.map(c => [c.name, c])), cb = new Map(b.chains.map(c => [c.name, c]));
  for (const n of [...new Set([...ca.keys(), ...cb.keys()])].sort()) { const x = ca.get(n), y = cb.get(n); const lx = x ? x.len : 0, ly = y ? y.len : 0; if (lx !== ly) p(`  chain ${n}: ${lx} -> ${ly}`); else if (x && y && noLines(x.steps) !== noLines(y.steps)) p(`  chain ${n}: steps changed (${lx})`); else if (x && y && JSON.stringify(x.steps) !== JSON.stringify(y.steps)) moved++; }
  if (moved) p(`  ${moved} chain(s) only moved (line numbers or local alias names changed)`);
  if (o.length === 1) p('  no change');
  return o.join('\n') + '\n';
}

// ---------------------------------------------------------------- cli
const argv = process.argv.slice(2); const opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
if (argv.includes('--compare')) { const i = argv.indexOf('--compare'); const a = JSON.parse(fs.readFileSync(argv[i + 1], 'utf8')), b = JSON.parse(fs.readFileSync(argv[i + 2], 'utf8')); const out = compare(a, b); if (out === null) { console.error(`redef --compare: different repos (${a.summary.repo} vs ${b.summary.repo}); compare two runs of the same repo`); process.exit(2); } process.stdout.write(out); process.exit(0); }
const valued = new Set(['--json', '--text', '--max']); const pos = argv.filter((x, i) => !x.startsWith('--') && !valued.has(argv[i - 1]));
const root = path.resolve(pos[0] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const R = analyze(root);
const J = JSON.stringify(R, null, 1) + '\n';
if (opt('--json')) fs.writeFileSync(opt('--json'), J);
const tx = text(R); if (opt('--text')) fs.writeFileSync(opt('--text'), tx); if (!argv.includes('--quiet')) process.stdout.write(tx);
if (opt('--max') !== undefined) { const n = Number(opt('--max')); const v = R.summary.namesDefinedMoreThanOnce; if (v > n) { console.log(`FAIL names defined >1: ${v} > max ${n}`); process.exit(1); } console.log(`ok names defined >1: ${v} <= max ${n}`); }
