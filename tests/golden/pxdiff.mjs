// pixel difference of the same screenshot in two golden runs: count, max channel delta, bounding box
// usage: node tests/golden/pxdiff.mjs <A> <B> <file.png>...        (labels under tests/golden/out/)
// as a module: const r = await pxDiff([[fileA, fileB], ...])  → [{ size, n, mx, box }]   (one Chrome for all pairs)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const CHROME = process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
export async function pxDiff(pairs) {
  const { chromium } = await import('playwright-core'); const b = await chromium.launch({ executablePath: CHROME }); const out = [];
  try { const pg = await b.newPage();
    for (const [fa, fb] of pairs) { const a = fs.readFileSync(fa).toString('base64'), c = fs.readFileSync(fb).toString('base64');
      out.push(await pg.evaluate(async ([a, c]) => { const ld = s => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + s }); const [x, y] = await Promise.all([ld(a), ld(c)]);
        if (x.width !== y.width || x.height !== y.height) return { size: x.width + 'x' + x.height + ' vs ' + y.width + 'x' + y.height, n: -1, mx: 255, box: [0, 0, Math.max(x.width, y.width) - 1, Math.max(x.height, y.height) - 1] };
        const g = i => { const cv = document.createElement('canvas'); cv.width = i.width; cv.height = i.height; const t = cv.getContext('2d'); t.drawImage(i, 0, 0); return t.getImageData(0, 0, i.width, i.height).data };
        const p = g(x), q = g(y); let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, mx = 0; for (let i = 0; i < p.length; i += 4) { const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); if (d) { n++; mx = Math.max(mx, d); const k = i / 4, xx = k % x.width, yy = (k / x.width) | 0; x0 = Math.min(x0, xx); x1 = Math.max(x1, xx); y0 = Math.min(y0, yy); y1 = Math.max(y1, yy) } }
        return { size: x.width + 'x' + x.height, n, mx, box: n ? [x0, y0, x1, y1] : null } }, [a, c])) } }
  finally { await b.close() }
  return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [A, B, ...files] = process.argv.slice(2); if (!A || !B || !files.length) { console.log('usage: node tests/golden/pxdiff.mjs <A> <B> <file.png>...'); process.exit(2); }
  const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
  const r = await pxDiff(files.map(f => [path.join(OUT, A, 'shots', f), path.join(OUT, B, 'shots', f)])); files.forEach((f, i) => console.log(f, JSON.stringify(r[i])));
}
