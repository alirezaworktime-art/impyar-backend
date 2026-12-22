# Golden safety net (tests/golden)

Records what one bundle does on fake data with a fixed clock (2026-11-15 10:00 Tehran), seeded random and numbered uuids,
so two bundles (before / after a refactor) can be compared. Nothing here talks to a real server; each run starts its own
test server (tests/ex.mjs) on a free port 9200..9249.

| file | what |
|---|---|
| `snap.mjs` | read paths: every role x desk/phone x every tile (+ the first rows each tile opens): screenshot (named role-view-tile[-row], no running counter), the visible text of the page (`texts.json`), UI requests, page errors, console errors, caught exceptions; then the whole DB (counts, money sums, normalised rows). Never presses save/confirm/pay/... Before each shot it waits for: no UI request in flight, the «ذخیره شد» pill window over, the page text unchanged for 600 ms; a row whose element is gone is clicked after going back to the tile. `summary.json` (`complete: true`) is written last. |
| `flows.mjs` | write paths through the real page: plan create, price + save, confirm, payments, booking cancel, discharge, lab arrived, payment request, impression (lab order), stock count, refund, refund pay, expense, close till, manager approve. Per step: requests + server answer, errors, every question sheet answered (`ask`, or `(no question sheet)`), money fingerprint, whether the step's own request (action:op for lb / dm6) was sent AND its last answer was ok; then the whole DB. Exit 4 when a step is broken. |
| `cmp.mjs` | compares two runs (snap and, when present, flows) |
| `x2.mjs` | runs the SAME bundle twice and writes `noise.json` (tool noise) |
| `selftest.mjs` | no Chrome, ~20 s: synthetic runs for every masking case found by review (missing files, unknown writes, removed sheets, broken steps, text money, one-sided screens, noise in both directions); must say `SELFTEST ALL OK` after any change to cmp / x2 / common |
| `pxdiff.mjs` | pixel difference of a screenshot pair (count, max delta, box) |
| `common.mjs` | shared: fixed clock / random / port, recorders, request tracker (`settle`), DB dump, noise policy |
| `noise.json` | measured tool noise for the current bundle and machine |

## Commands (backend repo root; the bundle comes from `node tools/build.mjs --out dist/ref.mjs`)

```
# PowerShell: $env:WORKER='dist/ref.mjs'      bash: export WORKER=dist/ref.mjs
node tests/golden/snap.mjs  before          # -> tests/golden/out/before/        (~8-10 min)
node tests/golden/flows.mjs before          # -> tests/golden/out/before.flows/  (~3 min)
# ... build the changed bundle, WORKER=dist/new.mjs, same two commands with label "after"
node tests/golden/cmp.mjs before after --noise tests/golden/noise.json
```

New noise baseline (after the machine, Chrome or the golden scripts change; same bundle!):

```
node tests/golden/x2.mjs base                       # base-a, base-b (snap + flows), writes noise.json
node tests/golden/snap.mjs base-c; node tests/golden/flows.mjs base-c
node tests/golden/cmp.mjs base-a base-c --noise tests/golden/noise.json    # must exit 0 (and base-c base-a too)
node tests/golden/x2.mjs --pair base-a base-c --merge                       # only if the new difference is truly tool noise
node tests/golden/selftest.mjs                                              # SELFTEST ALL OK
```

`npm run golden:x2 -- base`, `npm run golden:flows -- <label>`, `npm run golden:snap -- <label>`, `npm run golden:cmp -- A B --noise tests/golden/noise.json` do the same (WORKER must be set).

Run golden runs one at a time (timing sensitive; Chrome at C:/Program Files/Google/Chrome or `CHROME=`).

## noise.json

Differences between two runs of the same bundle (x2.mjs), so cmp can report them apart:

- `screens["snap/<file>.png"] = { n, mx, box }`: a differing screenshot is noise only while its pixel difference stays inside
  `box` (+8 px) with max delta <= max(mx, 8). A box may cover at most 12 % of the screen (`MAX_BOX_SHARE`), and a box over
  2 % only with max delta <= 64 (`BIG_BOX_SHARE`, `BIG_BOX_MX`); larger ones and size changes are never accepted. Pixels are
  only a layout check: the visible TEXT of every screen is compared exactly and is never noise (clock times hh:mm masked,
  because the test clock runs on with real time; nothing else).
- `items`: exact ids `<snap|flows>|<area>|<key>` (a whole request line with its body, an error line with where it happened,
  one exact normalised DB row). x2 takes them from BOTH directions (an error only in run A is noise too) and its final check
  runs cmp A B and cmp B A.
- `patterns` (hand written, kept by x2): `{ tag, area: errors, key: <regex, anchored>, why }` for caught exceptions that land
  on a different tile each run. A pattern never matches a page error, console error, ask, dialog or note.
- `movingReads` (hand written, kept by x2): known reads (`common.mjs READ` only; anything else is ignored with a message) that
  the page sends from a timer or a throttled background load (`surgEditList` 30 s after a queue update, `prosList`, `lb:list`),
  so the row they land on depends on timing. Their `where` is compared at role/view level (`surgery/desk/*`); body and count
  are still compared exactly.
- **Never noise** whatever the file says (`common.mjs neverNoise`): DB money sums, row counts, missing table / run / file /
  step, an incomplete run (`summary.json` without `complete: true`), a broken flow step (in either run, even when both are
  broken the same way), a flow step's money fingerprint or missing / not-ok own request, screen text, a screenshot in one run
  only, ask / dialog / flow / shotfail events (gone ones too), and **any request that is not a known read**: requests are an
  allowlist (`common.mjs READ`: get, list, queue, events, posList, apptList, m1Rep, accReport, cashDay, refundList, fin*
  lists, invGet, labList, labDefs, prosList, surgEditList, dm6:load, lb:list, fxNote:list, labFile:plist, m54Pat:get, ...);
  an unknown action, any other op, or a body that is not JSON is a possible write. x2 refuses to write such items (REFUSED,
  exit 1): fix the tool, never mask.

## Reading cmp output

```
== snap: A vs B
same   screenshots: ...            identical
noise  screenshots: ..., 3 differ (3 listed noise)    only listed noise -> does not fail
DIFF   requests: ..., first difference at #n          real difference, the lines follow
...
== flows: A.flows vs B.flows
DIFF   flow steps: ... step accountant/refund: MONEY after the step pays {...} vs {...}
DIFF   database: ... table pays: MONEY {...} vs {...}
```

Last line: `GOLDEN IDENTICAL`, `GOLDEN IDENTICAL except N listed noise` (exit 0) or `N difference(s) — M of them MONEY`
(exit 1). `out/<A>-vs-<B>.html` shows every differing screenshot side by side. `--json f` writes every difference.
`info` lines (page / console errors or caught exceptions gone, same requests in another order) never fail. A gone question
sheet or dialog is a DIFF. A broken flow step fails cmp even when it is broken in both runs; flows.mjs exits 4 on it.

## Known limits

- Screenshot noise is a box tolerance: a real layout change inside a listed box with a small delta is not seen on that
  screen (its text, requests, errors and DB still are). Text in inputs (values) is not part of innerText.
- Before every screenshot snap.mjs brings timer-loaded data up to date, because x2 showed it differing between two runs of
  one bundle: the queue is fetched now (`pollQueue(true)`; the list drawn by a poll that landed while the page was still parsing
  keeps the old «نزد پزشک» label otherwise), the inventory role's stock is loaded once (`pollInventory(true)`; the home KPIs were 0
  until the first timer poll), and the accountant's section menu (`#dm4Nav`) is drawn when a late list redrew the view without
  it. So a refactor that breaks only the page's own timer refresh of these is not seen by snap (flows and the DB still are).
  Before the visible text is read, the app's queued word fixes are applied (`flushTextTidyQueue`), else a title drawn a moment before
  reads «انکاوری» in one run and «آنکاوری» in the other.
- A page left paused by the caught-exception recorder is resumed by a watchdog (common.mjs `watch`), and one snap screenshot
  may take at most 90 s: a hung page becomes a `shotfail` event (never noise) and the run goes on instead of being killed.
- Requests are compared as a bag; a pure reordering is reported as info only.
- Flows follow fixed seeded scenarios (tests/dm5/seed.mjs); a UI change that renames a selector breaks the step (shown as
  broken / missing request), it is not adapted.
- DB normalisation masks ids, tokens and timestamps (columns in `common.mjs` ID, uuid / ISO time / epoch-ms patterns),
  never numbers.
- Noise is per machine and Chrome version; rerun x2 after either changes.

Known timing case: `accountant-phone-chq.png` may differ by scroll position only (same text, requests, data). The page scrolls to «چک‌های سررسید»
50 ms after drawing, and the refunds card arrives above it at about the same moment on localhost (2.0.0 does the same when that answer takes 30 ms or more).
