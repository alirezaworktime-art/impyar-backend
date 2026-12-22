// Runs every test suite against one bundle (default dist/worker.js) and prints one line per suite (4 at a time; TEST_PAR=1 = one by one). Exit code 1 if any suite fails.
// usage: node tools/test-all.mjs [bundle]      needs: npm install (playwright-core) and Chrome (CHROME=/path if not /usr/bin/google-chrome)
import { fileURLToPath } from 'node:url'; import { spawn } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), bundle = path.resolve(process.argv[2] || path.join(root, 'dist/worker.js'));
if (!fs.existsSync(bundle)) { console.log('no bundle: ' + bundle + ' (run: node tools/build.mjs)'); process.exit(1); }
const SUITES = [['sec/t-sec1.mjs', 'امنیت: فیلدهای داخلی _'], ['dm9/t-dm9.mjs', 'راهنمای شروع و زبانه‌های مالی'], ['dm9/t-dm4.mjs', 'منوی یکپارچه‌ی مالی'], ['dm8/t-dm8.mjs', 'اتوماسیون‌ها (مالی)'], ['dm7/t-dm7.mjs', 'سرعت و فشرده‌سازی'], ['dm6/t-dm6.mjs', 'درخواست پرداخت، تنخواه، تحویل صندوق (مالی)'], ['dm5/t-dm5.mjs', '۲۶ سناریوی بیمار و دفترها (مالی)'], ['money2/t-money2.mjs', '۲۲ کار مالی و انبار که تست دیگری نمی‌فرستد (API)'], ['dm7/t-dm3.mjs', 'مسیر کامل بیمار'], ['dm7/t-lb1.mjs', 'لابراتوار']];
const st = await new Promise(done => { const p = spawn(process.execPath, [path.join(root, 'tools/structure-check.mjs')], { stdio: 'inherit' }); p.on('close', done) }); // no patches, readable names
let bad = st ? 1 : 0; const t0 = Date.now(), queue = [...SUITES], PAR = Math.max(1, Number(process.env.TEST_PAR) || 4); // suites run side by side, each with its own server, database and Chrome
const run = f => new Promise(done => { const p = spawn(process.execPath, ['--no-warnings', path.basename(f)], { cwd: path.join(root, 'tests', path.dirname(f)), env: { ...process.env, WORKER: bundle } });
  let out = ''; const kill = setTimeout(() => p.kill(), 900000); p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', status => { clearTimeout(kill); done({ status, out }) }); });
const worker = async () => { while (queue.length) { const [f, label] = queue.shift(), t = Date.now(), r = await run(f);
  const o = r.out, ok = r.status === 0 && /ALL OK\s*$/.test(o.trim()), fails = o.split('\n').filter(l => /^FAIL /.test(l));
  console.log((ok ? 'ALL OK  ' : 'FAILED  ') + f.padEnd(18) + String(Math.round((Date.now() - t) / 1000)).padStart(4) + 's  ' + label); if (!ok) { bad++; console.log((fails.length ? fails : o.trim().split('\n').slice(-6)).map(l => '    ' + l.slice(0, 300)).join('\n')); } } };
await Promise.all(Array.from({ length: PAR }, worker));
console.log(bad ? `\n${bad} suite(s) FAILED` : `\nEVERY SUITE ALL OK (${SUITES.length} suites, ${Math.round((Date.now() - t0) / 1000)}s)`); process.exit(bad ? 1 : 0);
