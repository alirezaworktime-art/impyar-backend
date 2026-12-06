// Separated check: is this repo really on its own? (exit test of the repo split; the same file lives in every repo)
// usage: node tools/separated-check.mjs [--with <otherRepoDir>]... [--all] [--fresh [--site <dir>]] [--tmp <dir>]
//   checks this repo (the folder above tools/). Give the other repos with --with to compare files across repos; --all also runs
//   every check on those repos. Another repo is only read (never written), and only when it is given with --with. Prints a table and the details; exit 1 on any FAIL. INFO and ALLOW never fail.
//   (a) identical  no file of one repo has the same md5 as a file of another, except paths in tools/separated-allow.json
//                  "identical" (needs --with; empty files and empty JSON data ([] or {}) are ignored: no content to share)
//                  a pinned: an "identical" entry with "pinned": <owner kind> (a pinned contract copy) must be byte-identical
//                  in every given repo that has the file (FAIL on any drift, with each repo's md5); needs the owner or two
//                  holders among the repos given.
//   (b) refs       no build/test/tool file names a sibling repo: "../<prefix>-*", <PREFIX>_<OTHER> env vars, or another repo's
//                  name in code/config (FAIL); a mention inside a pure comment line is INFO. *.md and history/ are not scanned.
//                  Exception, INFO "compat (deploy CI)": the "compat" entries of tools/separated-allow.json (repo kind + path +
//                  a line pattern, {P} = prefix, {U} = PREFIX) are fallbacks that the older CI workflows still use; those
//                  workflows belong to the deploy session, so the fallback may stay until they pass the inputs explicitly.
//                  A compat entry is optional for the repo: the repo builds and tests without the sibling (see (d)).
//                  Also INFO "deploy-owned CI": any line under .github/, deploy/ or tests/deploy/ (the deploy session's files).
//   (c) content    backend: no page code in backend/src, no frontend files (bundles in dist/, history/patches/*/cli-*.js|css,
//                  page patchers patch-*.mjs, *.png under tests/). frontend: no server code (env.DB, SQL prepare) in src/public;
//                  role-literal checks (role==='x') outside a *contract* file are counted as INFO. tablet: no web code (.js/.css/.html)
//                  outside tools/ and .github/.
//   (d) fresh      only with --fresh: copies the repo alone (tracked/not-ignored files + node_modules, nothing downloaded) to a new
//                  folder under --tmp (default the OS temp dir), with no sibling repo and no <PREFIX>_* repo env vars, and runs
//                  "npm run build" (if the repo has one) and "npm test" there. The copy is deleted afterwards. The random temp
//                  path is printed as <tmp> and step times go to stderr only, so stdout is byte-identical between runs.
//                  The backend's build needs the BUILT site (the frontend's dist: site-assets.json), an input, not a sibling
//                  repo: pass it with --site <dir> (given to the copy as <PREFIX>_SITE); without --site the backend's fresh
//                  check FAILs with "needs site build input" and runs nothing. <PREFIX>_SITE from the caller's environment
//                  is never passed on (only --site), so a fresh run cannot pick up a sibling by accident.
// Files are listed with "git ls-files -co --exclude-standard" when the repo is a git work tree, otherwise by walking the folder
// with a simple .gitignore reader. Plain node, no dependencies; deterministic (sorted) output. Repos are always shown in the
// order backend, frontend, tablet, so the same repo set gives the same stdout whichever repo runs the check (with --all).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import os from 'node:os';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const argv = process.argv.slice(2), has = k => argv.includes(k), vals = k => argv.flatMap((a, i) => a === k && argv[i + 1] ? [argv[i + 1]] : []);
const SELF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), KINDS = ['backend', 'frontend', 'tablet'];
const md5 = b => crypto.createHash('md5').update(b).digest('hex'), posix = p => p.split(path.sep).join('/');
// ---- repos: kind and product prefix come from package.json "name" (<prefix>-<kind>), so this file names no repo itself
function repo(dir) {
  const root = path.resolve(dir), pj = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const m = /^(.+)-(backend|frontend|tablet)$/.exec(pj.name || ''); if (!m) throw new Error(root + ': package.json name is not <prefix>-backend|frontend|tablet');
  return { root, name: pj.name, prefix: m[1], kind: m[2], scripts: pj.scripts || {}, files: listFiles(root) };
}
function gitignore(root) {
  const f = path.join(root, '.gitignore'); if (!fs.existsSync(f)) return () => false;
  const rx = fs.readFileSync(f, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#') && !l.startsWith('!')).map(l => {
    const dir = l.endsWith('/'), p = l.replace(/\/+$/, ''), anch = p.includes('/'), q = p.replace(/^\//, '');
    const g = q.split('**').map(s => s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')).join('.*');
    return new RegExp((anch ? '^' : '(^|/)') + g + (dir ? '/' : '($|/)'));
  });
  return p => rx.some(r => r.test(p));
}
function listFiles(root) {
  if (fs.existsSync(path.join(root, '.git'))) {
    const r = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 256 << 20 });
    if (r.status === 0) return r.stdout.split('\0').filter(f => f && fs.existsSync(path.join(root, f))).sort();
  }
  const ign = gitignore(root), out = [];
  const walk = (d, pre) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const p = pre + e.name; if (e.name === '.git' || e.name === 'node_modules' || ign(p + (e.isDirectory() ? '/' : ''))) continue;
    if (e.isDirectory()) walk(path.join(d, e.name), p + '/'); else if (e.isFile()) out.push(p); } };
  walk(root, ''); return out;
}
// ---- results
const rows = [], details = []; let fails = 0;
const put = (st, r, chk, msg, lines = []) => { rows.push([st, r.kind, chk, msg]); if (st === 'FAIL') fails++; if (lines.length) details.push([st + '  ' + r.kind + ' ' + chk + ': ' + msg, lines]); };
const byKind = (x, y) => KINDS.indexOf(x.kind) - KINDS.indexOf(y.kind);   // fixed repo order: output does not depend on which repo runs it
const self = repo(SELF), others = vals('--with').map(repo).sort(byKind), all = [self, ...others].sort(byKind), targets = has('--all') ? all : [self];
for (const r of all) if (all.filter(x => x.kind === r.kind).length > 1) throw new Error('two repos of kind ' + r.kind);
const allow = new Map(), compat = new Map(), pinned = new Map(); for (const r of all) { const f = path.join(r.root, 'tools/separated-allow.json'); if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f, 'utf8')); for (const e of j.identical || []) { allow.set(e.path, e.reason); if (e.pinned) pinned.set(e.path, e.pinned); }
  for (const e of j.compat || []) compat.set(e.kind + ':' + e.path, e); }
const read = (r, f) => fs.readFileSync(path.join(r.root, f));
const isText = b => !b.subarray(0, 8000).includes(0);
const emptyData = b => b.length < 64 && /^\s*(\[\s*\]|\{\s*\})\s*$/.test(b.toString('utf8'));   // [] or {}: nothing that could be shared
// (a) identical files across repos
{ const by = new Map();
  for (const r of all) for (const f of r.files) { const b = read(r, f); if (!b.length || emptyData(b)) continue; const h = md5(b); (by.get(h) || by.set(h, []).get(h)).push([r, f]); }
  const groups = [...by.values()].filter(g => new Set(g.map(x => x[0].kind)).size > 1);
  for (const t of targets) {
    if (!others.length) { put('SKIP', t, 'a identical', 'no other repo given (--with <dir>)'); continue; }
    const mine = groups.filter(g => g.some(x => x[0] === t));
    const bad = mine.filter(g => !g.every(([, f]) => allow.has(f))), ok = mine.filter(g => g.every(([, f]) => allow.has(f)));
    const show = g => g.map(([r, f]) => r.kind + ':' + f).join('  =  ');
    if (ok.length) put('ALLOW', t, 'a identical', ok.length + ' allowlisted shared file(s)', ok.map(g => show(g) + '   (' + allow.get(g[0][1]) + ')'));
    put(bad.length ? 'FAIL' : 'PASS', t, 'a identical', bad.length + ' identical file(s) shared with another repo', bad.map(show));
    // pinned copies: every given repo that holds the file has the same bytes as the owner (drift = FAIL)
    const pin = [...pinned].sort((x, y) => x[0] < y[0] ? -1 : 1).map(([p, owner]) => { const have = all.filter(r => r.files.includes(p));
      return have.length > 1 && have.includes(t) ? { p, owner, hs: have.map(r => [r.kind, md5(read(r, p))]) } : null; }).filter(Boolean);
    const drift = pin.filter(x => new Set(x.hs.map(h => h[1])).size > 1);
    if (pin.length) put(drift.length ? 'FAIL' : 'PASS', t, 'a pinned', drift.length + ' of ' + pin.length + ' pinned copy(ies) differ from the owner (' + pin.map(x => x.p).join(', ') + ')',
      drift.map(x => x.p + ':  ' + x.hs.map(([k, h]) => k + (k === x.owner ? ' (owner) ' : ' ') + h).join('  vs  ')));
  }
}
// (b) references to sibling repos
for (const t of targets) {
  const oth = KINDS.filter(k => k !== t.kind), P = t.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), U = t.prefix.toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const strong = new RegExp('\\.\\.[\\\\/]+' + P + '-|\\b' + U + '_(' + KINDS.map(k => k.toUpperCase()).join('|') + ')\\b');
  const name = new RegExp('\\b' + P + '-(' + oth.join('|') + ')\\b'), comment = /^\s*(\/\/|#|\*|\/\*|<!--|rem\b)/i;
  // compat (deploy CI): a listed file's lines that match its pattern ({P} = prefix, {U} = PREFIX, both regex-escaped) are INFO
  // deploy-owned CI (.github/, deploy/, tests/deploy/): sibling refs there are INFO; those files belong to the deploy session
  const hit = [], info = [], cinfo = [], dinfo = [], DEPLOY = /^(\.github|deploy|tests\/deploy)\//;
  const cx = f => { const e = compat.get(t.kind + ':' + f); return e && { e, rx: new RegExp(e.match.split('{P}').join(P).split('{U}').join(U)) }; };
  for (const f of t.files) { const c = cx(f); if (/\.md$/i.test(f) || /^history\//.test(f)) continue; const b = read(t, f); if (!isText(b)) continue;
    b.toString('utf8').split(/\r?\n/).forEach((l, i) => { if (!strong.test(l) && !name.test(l)) return; const s = f + ':' + (i + 1) + '  ' + l.trim().slice(0, 160);
      if (c && c.rx.test(l)) { if (!c.said) { c.said = 1; cinfo.push(f + ': ' + c.e.reason); } cinfo.push('  ' + s); return; }
      if (DEPLOY.test(f)) { dinfo.push(s); return; }
      (strong.test(l) || !comment.test(l) ? hit : info).push(s); }); }
  if (dinfo.length) put('INFO', t, 'b refs', dinfo.length + ' line(s) in ' + new Set(dinfo.map(s => s.split(':')[0])).size + ' file(s): deploy-owned CI (owner: deploy session)', dinfo);
  if (cinfo.length) { const n = cinfo.filter(s => s.startsWith('  ')).length;
    put('INFO', t, 'b refs', n + ' line(s) in ' + (cinfo.length - n) + ' file(s): compat (deploy CI) fallback, see separated-allow.json', cinfo); }
  if (info.length) put('INFO', t, 'b refs', info.length + ' comment line(s) mention another repo by name', info);
  put(hit.length ? 'FAIL' : 'PASS', t, 'b refs', hit.length + ' line(s) reference a sibling repo (' + [...new Set(hit.map(s => s.split(':')[0]))].length + ' file(s))', hit);
}
// (c) content that belongs to another repo
const grepFiles = (t, files, rx) => files.flatMap(f => { const b = read(t, f); if (!isText(b)) return [];
  const g = new RegExp(rx.source, rx.flags.includes('g') ? rx.flags : rx.flags + 'g');
  return b.toString('utf8').split(/\r?\n/).flatMap((l, i) => [...l.matchAll(g)].map(m => f + ':' + (i + 1) + '  ' + m[0])); });
const fileCount = l => [...new Set(l.map(s => s.split(':')[0]))].length;
for (const t of targets) {
  if (t.kind === 'backend') {
    const pc = grepFiles(t, t.files.filter(f => /^backend\/src\//.test(f)), /document\.|window\.|innerHTML|addEventListener|<script|<style/);
    put(pc.length ? 'FAIL' : 'PASS', t, 'c page code', pc.length + ' page-code match(es) in backend/src (' + fileCount(pc) + ' file(s))', pc);
    const fe = t.files.filter(f => /^dist\/.*\.m?js$/.test(f) || /^history\/patches\/(.*\/)?cli-[^/]*\.(js|css)$/.test(f) || /(^|\/)patch-[^/]*\.mjs$/.test(f) || /^tests\/.*\.png$/i.test(f));
    const kinds = { 'dist bundles': f => /^dist\//.test(f), 'history cli-*': f => /\/cli-[^/]*$/.test(f), 'page patchers patch-*.mjs': f => /(^|\/)patch-[^/]*\.mjs$/.test(f), 'tests *.png': f => /^tests\//.test(f) };
    put(fe.length ? 'FAIL' : 'PASS', t, 'c frontend files', fe.length ? Object.entries(kinds).map(([k, fn]) => k + ' ' + fe.filter(fn).length).join(', ') : '0 frontend files', fe);
  } else if (t.kind === 'frontend') {
    const src = t.files.filter(f => /^(src|public)\//.test(f) && !/contract/i.test(path.posix.basename(f)) && /\.(m?js|html)$/.test(f));
    const sv = grepFiles(t, src.filter(f => !/\.min\.mjs$/.test(f)), /\benv\.DB\b|\.prepare\(\s*['"`]\s*(SELECT|INSERT|UPDATE|DELETE)/i);
    put(sv.length ? 'FAIL' : 'PASS', t, 'c server code', sv.length + ' server-code match(es) in src/public', sv);
    const rl = grepFiles(t, src.filter(f => /^src\//.test(f)), /\brole\s*[!=]==?\s*['"][A-Za-z_]+['"]|['"][A-Za-z_]+['"]\s*[!=]==?\s*[\w.]*\brole\b/);
    put('INFO', t, 'c role literals', rl.length + ' role-literal check(s) in ' + fileCount(rl) + ' file(s) outside a contract file', rl);
  } else {
    const web = t.files.filter(f => /\.(m?js|css|html?)$/i.test(f) && !/^(tools|\.github)\//.test(f));
    put(web.length ? 'FAIL' : 'PASS', t, 'c web code', web.length + ' web file(s) outside tools/', web);
  }
}
// (d) fresh: the repo alone builds and tests
if (has('--fresh')) for (const t of targets) {
  // the backend needs the built site as an input (J3): only --site gives it; checked before anything is copied
  const site = vals('--site')[0], sd = site ? path.resolve(site) : '';
  if (t.kind === 'backend' && !sd) { put('FAIL', t, 'd fresh', "needs site build input: pass --site <the frontend's built dist> (its build reads site-assets.json, never the frontend repo; step J3); nothing run"); continue; }
  if (t.kind === 'backend' && !fs.existsSync(path.join(sd, 'site-assets.json'))) { put('FAIL', t, 'd fresh', 'needs site build input: the --site folder has no site-assets.json (run the frontend build first); nothing run'); continue; }
  const base = fs.mkdtempSync(path.join(path.resolve(vals('--tmp')[0] || os.tmpdir()), 'sepcheck-')), dst = path.join(base, path.basename(t.root));
  try {
    for (const f of t.files) { fs.mkdirSync(path.dirname(path.join(dst, f)), { recursive: true }); fs.copyFileSync(path.join(t.root, f), path.join(dst, f)); }
    if (fs.existsSync(path.join(t.root, 'node_modules'))) fs.cpSync(path.join(t.root, 'node_modules'), path.join(dst, 'node_modules'), { recursive: true });
    // no <PREFIX>_<KIND> repo variables and no <PREFIX>_SITE from the caller; the backend gets <PREFIX>_SITE only from --site
    const U = t.prefix.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_', env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !(k.startsWith(U) && [...KINDS, 'site'].some(x => k === U + x.toUpperCase()))));
    if (t.kind === 'backend') env[U + 'SITE'] = sd;
    const bx = new RegExp(base.split(/[\\/]+/).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+'), 'gi'), mask = l => l.replace(bx, '<tmp>');   // random temp path -> <tmp>
    const tmp = path.join(base, 'tmp'); fs.mkdirSync(tmp); Object.assign(env, { TMP: tmp, TEMP: tmp, TMPDIR: tmp });
    const steps = (t.scripts.build ? [['run', 'build']] : []).concat(t.scripts.test ? [['test']] : []), log = [], skipped = [];
    let ok = steps.length > 0, what = steps.length ? '' : 'no build or test script';
    for (const s of steps) { const t0 = Date.now(), r = spawnSync('npm', s, { cwd: dst, env, encoding: 'utf8', shell: true, maxBuffer: 64 << 20, timeout: 1800000 });
      const o = ((r.stdout || '') + (r.stderr || '')).trim().split(/\r?\n/).filter(l => l && !/^> /.test(l));
      skipped.push(...o.filter(l => /^skip\b/i.test(l)).map(mask)); log.push('npm ' + s.join(' ') + ' → exit ' + r.status, ...o.slice(-8).map(l => '    ' + mask(l).slice(0, 200)));
      process.stderr.write('[time] ' + t.kind + ' npm ' + s.join(' ') + ' ' + Math.round((Date.now() - t0) / 1000) + 's\n');   // timings on stderr only
      what += (what ? ', ' : '') + 'npm ' + s.join(' ') + ' ' + (r.status === 0 ? 'ok' : 'exit ' + r.status); if (r.status !== 0) { ok = false; break; } }
    put(ok ? 'PASS' : 'FAIL', t, 'd fresh', what + ' (repo alone in a temp folder' + (t.kind === 'backend' ? ', site from --site' : '') + ')', log);
    if (skipped.length) put('INFO', t, 'd fresh', skipped.length + ' line(s) say "skip" (a test step that may need a sibling repo)', skipped);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
} else for (const t of targets) put('SKIP', t, 'd fresh', 'not run (add --fresh)');
// ---- report
const W = [5, 8, 16]; console.log('STATUS REPO     CHECK            RESULT'); for (const r of rows) console.log(r.slice(0, 3).map((c, i) => c.padEnd(W[i])).join(' ') + ' ' + r[3]);
for (const [h, l] of details) { console.log('\n' + h); for (const s of l) console.log('    ' + s); }
console.log('\n' + (fails ? fails + ' check(s) FAILED' : 'SEPARATED: ALL CHECKS PASS') + '  (' + targets.map(t => t.kind).join(', ') + (others.length && !has('--all') ? '; compared with ' + others.map(o => o.kind).join(', ') : '') + ')');
process.exit(fails ? 1 : 0);
