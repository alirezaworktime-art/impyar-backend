// Records a release: builds, checks that the build is reproducible (two builds, same md5), and writes releases/<version>.json.
// The md5 written here is the one the deploy scripts insist on, on staging and on production.
// usage: node tools/release.mjs "<one line: what changed>"      (version comes from the VERSION file)
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), R = f => path.join(root, f);
const ver = fs.readFileSync(R('VERSION'), 'utf8').trim(), note = process.argv[2] || ''; if (!/^\d+\.\d+\.\d+$/.test(ver)) throw new Error('VERSION must be x.y.z');
const rel = R('releases/' + ver + '.json'); if (fs.existsSync(rel)) { console.log('release ' + ver + ' is already recorded; raise VERSION for a new one'); process.exit(1); }
const md5 = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
execFileSync(process.execPath, [R('tools/build.mjs')], { stdio: 'ignore' }); const a = md5(R('dist/worker.js'));
execFileSync(process.execPath, [R('tools/build.mjs'), '--out', R('dist/.again.js')], { stdio: 'ignore' }); const b = md5(R('dist/.again.js')); fs.rmSync(R('dist/.again.js'));
if (a !== b) throw new Error('build is not reproducible');
fs.writeFileSync(rel, JSON.stringify({ version: ver, md5: a, bytes: fs.statSync(R('dist/worker.js')).size, date: new Date().toISOString(), node: process.version, note }, null, 1) + '\n');
fs.copyFileSync(R('dist/worker.js'), R('dist/worker-demo-' + ver + '.mjs')); console.log('release ' + ver + '  md5 ' + a);
