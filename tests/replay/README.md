# Backend replay proof (refactor step 0)

Old bundle vs new bundle, on exactly the same recorded requests: **0 response differences, 0 database differences, money sums identical** — or the refactor is not done.

| file | what |
|---|---|
| `record.mjs` | recorder; `tests/srv.mjs` loads it only when `RECORD=<file.jsonl>` is set |
| `det.mjs` | determinism per request: frozen clock, seeded `Math.random` / `crypto.getRandomValues` / `crypto.randomUUID` |
| `db.mjs` | DB snapshot / diff / apply (the tests' direct `h.sql` writes) and the table-by-table dump (counts, money sums, rows) |
| `stream.mjs` | builds `streams/full.jsonl` from the 9 test suites + the golden snapshot |
| `replay.mjs` | replays a stream against two bundles and compares |

## Commands

```
node tools/build.mjs --out dist/ref.mjs     # BEFORE any refactor change: the reference bundle (build --check = same as the release md5)
node tools/build.mjs --out dist/new.mjs     # after a refactor step: the refactored bundle
node tests/replay/stream.mjs --bundle dist/ref.mjs         # record (≈17 min: test-all + golden); --suites dm5/t-dm5.mjs --no-golden for a quick one
node tests/replay/stream.mjs --stats-only                         # stats + md5 of an existing stream (records nothing)
node tests/replay/replay.mjs tests/replay/streams/full.jsonl dist/ref.mjs dist/new.mjs [--out dir]
```

## Recordings are not reproducible — pin the stream

Two recordings of the same tests are NOT identical: the frozen clock of each request is the real wall-clock start time, and the
test servers take random ports (20000-21999, `tests/ex.mjs`), so URLs, headers, bodies and responses change from one recording to
the next (two recordings of the same subset: 101 of 266 responses differed). Determinism holds only **from one stream file**:
replaying the same file gives byte-identical results.

So: record once with the released bundle, note the md5 that `stream.mjs` prints, keep that file as the reference for the whole
refactor, and replay old and new bundles from it. Never re-record between "before" and "after". (Reproducible recordings would
need a fixed `FAKE_NOW` base and fixed ports in the tests; not done.)

`replay.mjs` exits 0 only with `RESULT  SAME`. Files in `--out` (default `tests/replay/out/<A>-vs-<B>/`): `report.txt`,
`A.jsonl`, `B.jsonl` (per-bundle results), `money.json`, `coverage.txt`. All five are byte-identical for the same stream and bundles;
the elapsed time is printed on stdout only.

Extra lines in the report (information; they never change the RESULT on their own):

- `resp money` — sum of every money key in every JSON response, A vs B, and how many responses' money differs. The `money total`
  line covers the database only; money that differs only in a response shows here (and is always a response difference too).
- `test writes that hit no row` — a recorded `h.sql` UPDATE/DELETE matched no row. In B this prints a `NOTE`: B made different
  ids than the recording (see "Random draws" below), so the difference that follows is probably not a real behaviour change.
- `coverage` — router action names found in bundle A (`case 'x'` labels and `action === 'x'` literals; heuristic) that the
  stream never sends. **A SAME says nothing about those paths.** `coverage.txt` lists them (`*` = money-like name).

Printed diffs mask passwords, `phone`/`mobile`/national-id fields and mobile numbers (`09…`, `+98…`); 64-hex shows as `#h`.
`A.jsonl`/`B.jsonl` and the stream keep the (fake) data unmasked.

Record with the **old** (released) bundle; replay old vs new. Any recorded stream can be replayed against any number of later bundles.

## Keep out of git

Streams hold test passwords (in request bodies) and fake patient data; results are large. Add to `.gitignore`:

```
tests/replay/streams/
tests/replay/out/
```

## How it stays deterministic

- While recording, the server handles one request at a time; each request gets a number `n` in its session (one session = one
  server process = one fresh DB). The clock is frozen at the request's start time; `Math.random`, `crypto.getRandomValues`,
  `crypto.randomUUID` are re-seeded from `n`. Replay does the same, so server-made ids are identical to the recording.
- Rows the tests write straight into the database (`h.sql`: plans inserted by `mk()`, password rows, `UPDATE … sign`) are detected
  with `PRAGMA data_version` before each request, diffed against the last snapshot and recorded as `ext` row operations, replayed at
  the same point.
- Each bundle runs in its own child process, with a fresh module instance per session (module-level caches start empty, as in the
  recording). Timer delays in the worker (failed-login slow-downs) are collapsed to 0 ms in replay.

## Normalisation rules (strings only — numbers are never touched)

Used only for the gate; the report also prints raw (un-normalised) difference counts.

| rule | becomes |
|---|---|
| uuid `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` | `#u` |
| 64 / 40 / 32 hex digits containing a letter (hashes, salts, tokens) | `#h` |
| `p2$<iter>$<salt>$<hash>` password hash | `#pw` |
| ISO timestamp `YYYY-MM-DDTHH:MM:SS(.sss)Z` | `#ts` |
| string value of a JSON key / column named `id`, `_id`, `…Id`, `sid`, `uid`, `tok`, `token`, `salt`, `hash`, `sig`, `nonce`, `ph` | `#id` |

On the current snapshot no rule is needed (A vs A is 0 raw differences). They only hide id/hash/time strings in the OUTPUT;
they cannot repair inputs — see "Random draws" below.

## Random draws: keep their number and order

Randomness is seeded per request, so a refactor that draws one more or one less random value (an extra `Math.random()` /
`crypto.randomUUID()`, or a reordered id creation) before an id is made gives B different ids from the recording. Later recorded
inputs still carry the recorded ids: request bodies (e.g. "update task <id>") and the tests' direct `h.sql` writes (keyed by the
recorded primary key) then hit nothing in B. Result: real-looking response and DB differences (proof: one unused `Math.random()` +
`crypto.randomUUID()` in `fx4BalCalc` → 24 response differences, 1 DB difference, and the `NOTE ... matched no row in B` line).
Rule for the refactor: keep the number and order of random draws per request unchanged. If a difference comes with that NOTE,
or the first difference is an id, check the random draws first.

## Money

Money columns = column name contains `amount|price|total|sum|pay|paid|cash|fee|share|disc|refund|balance|debt|credit`
(case-insensitive), plus the exact names `dr` and `cr` (ledger debit/credit in `fin_line`). Summed per table and session, plus the same keys inside JSON text columns (`plans.data.amount`, …). Any
difference fails, and is printed with the delta.

## Known limits

- Coverage: only what the 9 suites + golden send is checked (85 of the router's action names on 1.0.1; 91 names never sent, 22
  of them money-like, e.g. `finInvSave`, `finInvVoid`, `finChqo`, `finMove`, `finRec`, `finPayrollSave`, `posSave`, `invRecv`).
  Also branches inside a sent action may be unexercised (e.g. doctor discount always 0; manager `apptList` with phones).
  Cover those with new tests (then re-record once, before the refactor) or check them by review.
- A refactor that changes the number/order of random draws gives false differences (above).
- Phone masking in printed text covers `09…`/`+98…` numbers and phone-like keys only.
- An `ext` write made by a test WHILE a request runs cannot be separated from the request's own writes; the recorder prints a
  `warn` line and `replay.mjs` reports the count ("recorded overlap warnings") — replay may then differ from the recording
  ("fidelity"), but A and B still get identical inputs.
- GET responses above 64 KB (the page) are compared by sha256 only.
- Requests are replayed one at a time; behaviour that only shows under truly concurrent requests is not covered.
- The test servers use their own random ports (20000-21999, `tests/ex.mjs`).
