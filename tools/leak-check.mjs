// Leak check (hot co §3): every blob reachable from any git ref (= current files AND history) + untracked, not-ignored files.
// Prints only WHERE and WHAT KIND — never the value. Exit 1 if anything is found that is not in tools/leak-allow.json.
// usage: node tools/leak-check.mjs            (run before every push / release)
import { fileURLToPath } from 'node:url'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', a, { cwd: root, maxBuffer: 1 << 30 });
const RULES = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['github token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['aws key', /\bAKIA[0-9A-Z]{16}\b/],
  ['cloudflare/api token', /\b(CF_API_TOKEN|CLOUDFLARE_API_TOKEN|api[_-]?token)\s*[:=]\s*['"][A-Za-z0-9_\-]{20,}['"]/i],
  ['secret assignment', /\b(password|passwd|secret|api[_-]?key|BACKUP_HASH|IMPORT_KEY|ADMIN_KEY)\s*[:=]\s*['"][^'"\s]{8,}['"]/i],
  ['sha-256 constant', /['"][0-9a-f]{64}['"]/],
  ['ssh connection with key file', /ssh[^\n]{0,80}\s-i\s+\S+/],
  // server address / SSH port: the real values live only in gitignored local files and GitHub secrets
  ['public ip address', /(?<![\d./])(?!(?:0|10|127)\.)(?!192\.168\.)(?!169\.254\.)(?!172\.(?:1[6-9]|2\d|3[01])\.)(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(?![\d.])/],
  ['ssh port', /\b(?:ssh|scp)\b[^\n]{0,80}\s-[pP]\s*\d{2,5}\b|^\s*Port\s+\d{2,5}\s*$|\bPort=\d{2,5}\b|ssh:\/\/[^\s/]*:\d{2,5}\b|-Port\s+\d{2,5}\b|\bSSH_PORT\s*[:=]\s*['"]?\d{2,5}\b|"port"\s*:\s*\d{2,5}\b/i],
];
const allow = JSON.parse(fs.readFileSync(path.join(root, 'tools/leak-allow.json'), 'utf8'));
const allowed = (file, kind) => allow.find(a => a.kind === kind && (a.file === file || (a.prefix && file.startsWith(a.prefix))));
// blob -> first path it was seen at, over all refs and all commits
const blobs = new Map();
for (const line of git('rev-list', '--all', '--objects').toString().split('\n')) { const i = line.indexOf(' '); if (i > 0) { const id = line.slice(0, i), p = line.slice(i + 1); if (!blobs.has(id)) blobs.set(id, p); } }
const kinds = execFileSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], { cwd: root, input: [...blobs.keys()].join('\n'), maxBuffer: 1 << 30 }).toString().trim().split('\n').map(l => l.split(' '));
// 'tracked' = this exact content is in the current files (index); 'history' = only in older commits or other branches
const head = new Set(git('ls-files', '-s').toString().split('\n').filter(Boolean).map(l => l.split(/\s+/)[1]));
const untracked = git('ls-files', '--others', '--exclude-standard').toString().split('\n').filter(Boolean);
const hits = [], seen = new Set();
// key / secret FILES by name (also binary ones such as an Android keystore): never in git, whatever their content
const KEYFILE = /(\.(jks|keystore|p12|pfx|pem|key)$|(^|\/)(keystore\.properties|\.env(\.(?!example$)[^/]+)?|id_(rsa|dsa|ecdsa|ed25519)(\.[^/]*)?|impyar-deploy(\.[^/]*)?)$|(^|\/)deploy\/keys\/)/i;
const scan = (where, file, buf) => {
  if (KEYFILE.test(file) && !/\.pub$/.test(file)) { hits.push({ kind: 'key or secret file', file, where, line: 0 }); return; }
  if (buf.subarray(0, 16).toString('latin1') === 'SQLite format 3\u0000') { hits.push({ kind: 'database file', file, where, line: 0 }); return; }
  if (buf.length > 40 << 20) return;
  let txt = buf.toString('utf8');
  if (txt.includes('\u0000')) { // UTF-16 text (Windows PowerShell 5.1 writes it by default) is scanned too; other binary files are skipped
    const le = buf[0] === 0xff && buf[1] === 0xfe, be = buf[0] === 0xfe && buf[1] === 0xff;
    if (!le && !be) return;
    txt = be ? Buffer.from(buf).swap16().toString('utf16le') : buf.toString('utf16le'); }
  txt = txt.replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660));   // Persian / Arabic digits
  const lines = txt.split('\n');
  for (const [kind, re] of RULES) for (let n = 0; n < lines.length; n++) if (re.test(lines[n])) { const k = kind + '|' + file + '|' + (n + 1); if (seen.has(k)) continue; seen.add(k); hits.push({ kind, file, where, line: n + 1 }); }
};
for (const [id, type, size] of kinds) { if (type !== 'blob' || Number(size) > 40 << 20) continue; const file = blobs.get(id); scan(head.has(id) ? 'tracked' : 'history', file, git('cat-file', 'blob', id)); }
for (const f of untracked) { try { scan('untracked', f, fs.readFileSync(path.join(root, f))); } catch (e) { } }
let bad = 0;
for (const h of hits) { const a = allowed(h.file, h.kind); if (!a) bad++;
  console.log((a ? 'ALLOWED ' : 'LEAK    ') + h.kind.padEnd(28) + (h.file + (h.line ? ':' + h.line : '')).padEnd(46) + h.where + (a ? '  — ' + a.reason : '')); }
console.log(bad ? `\n${bad} possible leak(s) — value not shown; fix or add a reasoned entry to tools/leak-allow.json` : `\nLEAK CHECK OK (${blobs.size} objects, ${untracked.length} untracked files; ${hits.length} allowed)`);
process.exit(bad ? 1 : 0);
