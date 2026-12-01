# Hot co profile — IMPYar (commercial clinic treatment-plan product)

Version 1 — 2026-11-30. Forked from: none (independent product; owner: "do not deal with alavi.itpelc.ir changes").
Lines not yet confirmed by the owner are marked "(check)".

## What it is
- Commercial product sold to other clinics. Host: Azardata. Domain: impyar.ir.
- Demo for prospects: planned at **demo.impyar.ir** — that name is today used by another project (`implant-staging`, port 8788):
  do not touch it until the owner moves it. Current demo runs at **test.impyar.ir**.
- Not related to the alavi / impyar-frontend / impyar-backend repos or servers: never read, change or deploy to them.

## Where things are
- Work folder = repo root: `C:\Users\Admin\Desktop\IMPYar main project` (local git only, branch `master`; no remote yet).
- State file: `docs/HANDOFF.md` (current state, open items). Project rules: `CLAUDE.md`. Security review: `docs/SECURITY-REPORT.md`.
  Changes: `CHANGELOG.md` + `VERSION` + `releases/<ver>.json`.
- Secrets: not in the repo (databases and keys live on the server / laptop only). Never print or commit them.
- Backup: `deploy/backup-desktop.ps1` (check path and run after every change).
- Leak check before any push: none yet — to add (open item).
- Untracked `.git-old-100819/` at the root: old git folder, never add or push it; ask before deleting.
- Never touch: other clinic sites on the same server (roshantalab 8801, baseri 8802, sayer 8805, razan), `implant-staging`, alavi.

## Code structure
- Backend: `backend/src/NNN-*.js` joined in `backend/parts.json` order (order = load order; later declaration wins). Entry `140-entry.js`.
  Not yet in feature folders (hot co §4/§5 target; open item).
- Frontend: `frontend/src/index.html` with `@@INCLUDE css|js/...@@`, `frontend/src/{css,js}`, `frontend/public`, `frontend/assets.json`.
  `js/001-perf1.js` is ~1.4 MB (to split by feature).
- Build: `npm run build` → `dist/worker.js` (prints md5). No `--check` mode yet (open item). `npm run release` → reproducible bundle + md5.
- Tests: `npm test` = 8 suites (Playwright via playwright-core + local Chrome); must print `EVERY SUITE ALL OK`. Runs on Windows
  (fixed 2026-11-28). ~8 min. No golden safety net yet (hot co §5.1; open item).
- Map of parts: `docs/MODULES.md`. Old patches: `history/patches` (archive only).

## Servers
- Production (demo): `test.impyar.ir` on Azardata SERVER_IP (SSH port 2060, key only), key `demo`, port 8806, service `clinic@demo`,
  nginx `clinic-test`. Data: fake only (owner, 2026-11-30); live checks still counts-only.
- Staging: key `demostg`, port 8807, service `clinic@demostg` (off), nginx `clinic-demostg`, name `staging.impyar.ir` — DNS not created yet
  (owner: later).
- Same server hosts other clinics: isolation between instances matters (own user/port/DB per clinic) (check).

## Release specifics
- Today: `deploy\deploy.ps1 staging` → test → `deploy\deploy.ps1 production`; server accepts for production only the md5 that was on staging.
- Hot co target (not yet): CI, protected production branch, PR staging → production merged by the owner, rollback buttons.

## Business decisions (short)
- Sold to many clinics → every clinic is a separate instance; no data crosses clinics.
- Money amounts must never change or be lost; every money change is checked by the finance test suites.
