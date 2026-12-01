// pixel difference of the same screenshot in two golden runs: count, max channel delta, bounding box
// usage: node tests/golden/pxdiff.mjs <A> <B> <file.png>...
import { chromium } from 'playwright-core'; import fs from 'node:fs';
const [A, B, ...files] = process.argv.slice(2); const b = await chromium.launch({ executablePath: process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome') }); const pg = await b.newPage();
for (const f of files) { const a = fs.readFileSync(`tests/golden/out/${A}/shots/${f}`).toString('base64'), c = fs.readFileSync(`tests/golden/out/${B}/shots/${f}`).toString('base64');
  const r = await pg.evaluate(async ([a, c]) => { const ld = s => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + s }); const [x, y] = await Promise.all([ld(a), ld(c)]);
    const g = i => { const cv = document.createElement('canvas'); cv.width = i.width; cv.height = i.height; const t = cv.getContext('2d'); t.drawImage(i, 0, 0); return t.getImageData(0, 0, i.width, i.height).data };
    const p = g(x), q = g(y); let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, mx = 0; for (let i = 0; i < p.length; i += 4) { const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); if (d) { n++; mx = Math.max(mx, d); const k = i / 4, xx = k % x.width, yy = (k / x.width) | 0; x0 = Math.min(x0, xx); x1 = Math.max(x1, xx); y0 = Math.min(y0, yy); y1 = Math.max(y1, yy) } }
    return { size: x.width + 'x' + x.height, n, mx, box: n ? [x0, y0, x1, y1] : null } }, [a, c]); console.log(f, JSON.stringify(r)) }
await b.close();
