// Runs every test suite against one bundle (default dist/worker.js) and prints one line per suite. Exit code 1 if any suite fails.
// usage: node tools/test-all.mjs [bundle]      needs: npm install (playwright-core) and Chrome (CHROME=/path if not /usr/bin/google-chrome)
import { fileURLToPath } from 'node:url'; import { spawnSync } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), bundle = path.resolve(process.argv[2] || path.join(root, 'dist/worker.js'));
if (!fs.existsSync(bundle)) { console.log('no bundle: ' + bundle + ' (run: node tools/build.mjs)'); process.exit(1); }
const SUITES = [['sec/t-sec1.mjs', 'امنیت: فیلدهای داخلی _'], ['dm9/t-dm9.mjs', 'راهنمای شروع و زبانه‌های مالی'], ['dm9/t-dm4.mjs', 'منوی یکپارچه‌ی مالی'], ['dm8/t-dm8.mjs', 'اتوماسیون‌ها (مالی)'], ['dm7/t-dm7.mjs', 'سرعت و فشرده‌سازی'], ['dm6/t-dm6.mjs', 'درخواست پرداخت، تنخواه، تحویل صندوق (مالی)'], ['dm5/t-dm5.mjs', '۲۶ سناریوی بیمار و دفترها (مالی)'], ['money2/t-money2.mjs', '۲۲ کار مالی و انبار که تست دیگری نمی‌فرستد (API)'], ['dm7/t-dm3.mjs', 'مسیر کامل بیمار'], ['dm7/t-lb1.mjs', 'لابراتوار']];
let bad = 0; const t0 = Date.now();
for (const [f, label] of SUITES) { const t = Date.now(), r = spawnSync(process.execPath, ['--no-warnings', path.basename(f)], { cwd: path.join(root, 'tests', path.dirname(f)), env: { ...process.env, WORKER: bundle }, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 900000 });
  const o = (r.stdout || '') + (r.stderr || ''), ok = r.status === 0 && /ALL OK\s*$/.test(o.trim()), fails = o.split('\n').filter(l => /^FAIL /.test(l));
  console.log((ok ? 'ALL OK  ' : 'FAILED  ') + f.padEnd(18) + String(Math.round((Date.now() - t) / 1000)).padStart(4) + 's  ' + label); if (!ok) { bad++; console.log((fails.length ? fails : o.trim().split('\n').slice(-6)).map(l => '    ' + l.slice(0, 300)).join('\n')); } }
console.log(bad ? `\n${bad} suite(s) FAILED` : `\nEVERY SUITE ALL OK (${SUITES.length} suites, ${Math.round((Date.now() - t0) / 1000)}s)`); process.exit(bad ? 1 : 0);
