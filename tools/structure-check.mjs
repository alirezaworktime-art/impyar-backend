// The code stays readable and free of patches: every function is written once and edited in place, every file says what it does.
//   1. no function is defined twice, wrapped or re-assigned at load (tools/redef.mjs: 0)      2. no name__0 / name__1 chain
//   3. every part is <section>/<kebab-case name>.js, without order numbers or ticket codes; the order lives only in backend/parts.json
// usage: node tools/structure-check.mjs      (first step of npm test)
import { fileURLToPath } from 'node:url'; import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SRC = path.join(ROOT, 'backend/src');
let bad = 0; const ok = (c, m, more = []) => { console.log((c ? 'ok    ' : 'FAIL  ') + m + (c || !more.length ? '' : ': ' + more.slice(0, 5).join(', '))); if (!c) bad++ };
const files = fs.readdirSync(SRC, { recursive: true }).map(f => f.replace(/\\/g, '/')).filter(f => f.endsWith('.js'));
const rd = path.join(os.tmpdir(), 'impyar-redef-be-' + process.pid + '.json'); spawnSync(process.execPath, [path.join(ROOT, 'tools/redef.mjs'), '--json', rd, '--quiet']);
const chains = JSON.parse(fs.readFileSync(rd, 'utf8')).chains.filter(c => c.len > 1); fs.rmSync(rd, { force: true });
ok(!chains.length, 'every function is defined once', chains.map(c => c.name));
ok(files.length > 0, files.length + ' parts');
const layers = files.flatMap(f => [...fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(/^(?:export )?(?:async )?function\s*\*?\s*([\w$]+__\d+)/gm)].map(m => m[1]));
ok(!layers.length, 'no layer chains (name__0, name__1, ...)', layers);
const names = files.filter(f => !/^[a-z-]+\/[a-z][a-z0-9]*(-[a-z0-9]+)*\.js$/.test(f) || /\/\d|\/(?:fix|arc|fx|xl|sec|dm|pa|pl|pk|ux|ex|oc|lb|lf|[a-z])\d+[a-z]?\.js$/.test(f));
ok(!names.length, 'file names say what the file does (section/kebab-case)', names);
const coded = files.flatMap(f => [...fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(/^(?:(?:async )?function\s*\*?\s*([\w$]+)|(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\b|\([^()]*\)\s*=>|[\w$]+\s*=>))/gm)].map(m => m[1] || m[2])).filter(n => /^_?[a-zA-Z]{1,5}\d+[a-z]*([A-Z_]|$)/.test(n));
ok(!coded.length, 'function names say what they do (no ticket codes)', coded);
console.log(bad ? `\n${bad} check(s) FAILED` : '\nSTRUCTURE ALL OK'); process.exit(bad ? 1 : 0);
