# IMPYar API contract

What this backend offers: the one door through which the page (and, inside the tablet shell, the same page) talks to it.
A refactor must keep this contract: same actions, same fields, same who-may-call-what, same money effects.
This repo owns `contract/api.json`; it is generated from `backend/src` only. The page repo keeps a pinned, byte-identical
copy and checks every action name it sends against it (its `tools/contract-check.mjs`, part of its `npm test`). The tablet
bridge (`window.ImplantApp`) is not part of this contract: the tablet repo owns `contract/bridge.json`.

## Files
- `contract/api.json` — every action: handler (file:line, which router), sites (every place the name is compared),
  login needed or not, request fields read (`req.x`), ops (`req.op` sub-operations), `once` (the action runs through
  `once(db, req.sendId, …)`) and `onceOps` (ops that do), money tables read/written plus `money.writeSites`
  (every INSERT/UPDATE/DELETE/REPLACE statement on a money table in the code the action reaches, counted per table and verb),
  role/audit maps it is listed in, money reached through hooks, transport facts (each with its file:line). Generated.
- `tests/perm/baseline.json` — the runtime permission table (role → allowed actions), from `tests/perm/snapshot.mjs`.

## Commands
- `node tools/contract-gen.mjs` — regenerate (after an intended API change; review the diff).
- `node tools/contract-gen.mjs --check` — exit 1 if the committed contract differs (exact, incl. file:line).
- `node tools/contract-gen.mjs --check --semantic` — exit 1 only on a real contract change (ignores locations); use
  during structural refactor steps, where lines move but nothing else may change.
- After an intended change: copy `contract/api.json` byte for byte into the page repo's `contract/api.json` (pinned copy).
- `npm run build && node tests/perm/snapshot.mjs --compare` — exit 1 if any role gained or lost an action.

## Rules
- Transport (below, generated and verified against the code): POST, text/plain JSON `{action, password, as?, ...}`,
  reply `{ok, error}`, `error:'auth'` logs the page out, `_fields` are stripped, 2e6 chars limit except `import`.
- Without login: only `patient`, `intakeGet`, `intakeSubmit` (public pages p.html / f.html), `backup` and `import` (key).
- Money tables: pays, refunds, cash, exp, fin_*, dm6_*, lab_pay, lab_acct, oc_pay. An action that writes them is listed
  with `money.write`; any change to that list needs the money tests (`npm test`) and an owner decision.
- `consultant` has no allowlist (default-allow) — the permission baseline records that as it is.
- Idempotency: `once` / `onceOps` must not shrink. Losing `once` on a money write (payAdd, dm6 pettySpend …) lets a
  double-click write twice.
- `--semantic` ignores locations only. Formatting (spaces, quote style, a quoted map key) never changes the contract;
  map values are stored normalized (a list of names → array).

## Limits (what this contract does NOT prove)
- Money is checked as code shape, not values: which tables, how many write statements per table and verb, which actions
  reach them. It cannot see a changed amount, a changed WHERE clause, a write moved to a branch that never runs, or two
  write paths swapped between ops of the same action (counts are per action, not per op). Those need the money tests
  (`npm test`) and the golden before/after (`tests/golden`). A refactor that merges two identical write statements into
  one function changes `writeSites` on purpose: review it, then regenerate.
- Static and line based: one statement per line as the code is written; ops only through `op` / `req.op`; fields only as
  `req.x`; `once` only as `once(db, …)` on the dispatching line/statement.
- Who may call what at runtime is `tests/perm/snapshot.mjs`, not this file.

## Reading a site kind
`dispatch` returns the handler result · `cond` returns only under an extra condition (e.g. past-dated payAdd) ·
`guard` returns `{ok:false}` (a `?` means conditional) · `hook` only side effects. The handler is the first unconditional
dispatch/guard in request order; `blocked` = that first stop is an error for everyone (removed in this version).

<!-- GENERATED BELOW by tools/contract-gen.mjs — do not edit below this line -->

## Generated summary

Actions: **165** · without login: **5** (backup, import, intakeGet, intakeSubmit, patient) · blocked in this version: **4** · write money tables: **54** (write statements reached: **914**) · once(sendId): **25** actions + ops in **3** · with ops: **25** · unhandled: **0**

### Transport

- **endpoint** — POST / (any path) with the JSON text as body; GET/HEAD serve the site files and /health; other methods → {ok:true,service} (backend/src/core/server-entry.js:17)
- **contentType** — the body is read with request.text() and JSON.parse, whatever the Content-Type; callers send 'text/plain;charset=utf-8' so the browser makes no CORS preflight (backend/src/core/server-entry.js:19)
- **envelope** — { action, password, ...payload } — every call carries the cartable password (req.password); no password → error auth (backend/src/core/action-router.js:15)
- **as** — optional 'as': the cartable chosen by a personal account with several roles; honoured only if user.roles includes it (backend/src/core/action-router.js:28)
- **response** — every reply is JSON (application/json, no-store, CORS headers): { ok: true, ... } or { ok: false, error: <Persian text for the user> } (backend/src/core/shared-helpers.js:5)
- **authError** — error 'auth' = wrong/missing password (or backup/import key); callers treat it as logged out (backend/src/core/action-router.js:18)
- **underscoreStripped** — top-level fields starting with _ are deleted before handle() (server-internal: _role, _user, _ip, _prev ...) (backend/src/core/server-entry.js:19)
- **sizeLimit** — body over 2e6 chars → {ok:false} unless IMPORT_KEY is set and the body contains "action":"import" (backend/src/core/server-entry.js:19)
- **serverError** — an exception → {ok:false, error:"خطای سرور… (کد xxxxxx)"} (backend/src/core/server-entry.js:21)
- **unknownAction** — an action no router knows → {ok:false, error:'عملیات ناشناخته'} (backend/src/core/action-router.js:159)
- **idempotency** — actions marked once:true run through once(db, req.sendId, …): a repeated sendId returns the first result (backend/src/core/send-once.js:2)
- **afterEveryCall** — after handle(): tidyAfterAction, updatePaperFileAfterAction, audit log, event log, resetPlanListCacheOnWrite (see core/server-entry.js); handle itself adds more per action (sites kind hook) (backend/src/core/server-entry.js:20)

### Actions

| action | handler | auth | once | money write | ops | fields |
|---|---|---|---|---|---|---|
| accReport | core/action-router.js:158 | login |  |  |  | from to |
| apptList | core/action-router.js:136 | login |  |  |  | from to |
| apptRef | core/action-router.js:122 | login |  |  | clear set | aid by op |
| apptSave | core/action-router.js:131 | login | yes |  |  | aid appt force sendId task |
| apptSet | core/action-router.js:133 | login |  | lab_acct INSERT |  | aid by doc id note reason sms st unc |
| arc6Meta | archive/early-action-router.js:57 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3 |  |  |
| attIps | core/action-router.js:150 | login |  |  | add del | k label op |
| attMark | core/action-router.js:149 | login |  |  |  | type |
| attMe | core/action-router.js:148 | login |  |  |  |  |
| attReport | core/action-router.js:151 | login |  |  |  | from to |
| auditList | core/action-router.js:112 | login |  |  |  | act before from limit to user |
| backup | core/action-router.js:5 | none |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3, lab_acct INSERT |  | after key max part |
| bookLost | core/action-router.js:135 | login |  |  |  | by id |
| bookUndo | core/action-router.js:95 | login |  |  |  | id |
| cashClose | core/action-router.js:156 | login |  | cash INSERT (+hooks: dm6_hand) |  | by counted day note |
| cashDay | core/action-router.js:155 | login |  |  |  | day |
| confirm | core/action-router.js:79 | login | yes |  |  | by fileName next record sendId sign |
| discharge | core/action-router.js:134 | login |  |  |  | by care id note rxc rxcOnly |
| dm6 | archive/early-action-router.js:9 | login | ops: docAdd pettyBack pettyGive pettySpend reqNew | dm6_doc INSERT, dm6_doc UPDATE, dm6_hand UPDATE, dm6_petty INSERT, dm6_petty UPDATE, dm6_req INSERT×3, dm6_req UPDATE×4, exp INSERT×2, fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3 (+hooks: dm6_req) | auto docAdd docDel docGet handOk load pettyBack pettyDel pettyGive pettySpend recDel recSave reqAmt reqCancel reqDec reqNew reqPay | act amount by cat day did dom file holder id kind note now ok op pay payee pid ref rid sendId src title |
| evUndo | core/action-router.js:99 | login |  |  |  | by eid |
| events | core/action-router.js:98 | login |  |  |  | id limit |
| expAdd | core/action-router.js:153 | login | yes | exp INSERT |  | by e sendId |
| expDel | core/action-router.js:154 | login |  | exp UPDATE |  | eid |
| fileAdd | core/action-router.js:107 | login | yes |  |  | by file id sendId |
| fileDel | core/action-router.js:109 | login |  |  |  | fid |
| fileGet | core/action-router.js:108 | login |  |  |  | fid |
| finBudget | finance/finance-router.js:39 | login |  | fin_budget DELETE, fin_budget INSERT | save | months op rows |
| finCatSave | finance/finance-router.js:17 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5 |  | t x |
| finCatalog | finance/finance-router.js:16 | login |  |  (+hooks: fin_acc fin_bank fin_cost fin_doc fin_emp fin_fee fin_line fin_payee fin_svc pays) |  |  |
| finChqo | finance/finance-router.js:23 | login |  | fin_chqo INSERT, fin_chqo UPDATE×3, fin_doc INSERT, fin_line INSERT | bounce new paid undo void | by c day id op |
| finChqoList | finance/finance-router.js:24 | login |  |  |  |  |
| finDash | finance/finance-router.js:33 | login |  |  |  | months |
| finDocVoid | finance/finance-router.js:25 | login |  | fin_doc UPDATE, fin_line UPDATE, fin_payroll UPDATE |  | by did note |
| finInvList | finance/finance-router.js:21 | login |  |  |  | from party q to |
| finInvSave | finance/finance-router.js:19 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 |  | by inv |
| finInvVoid | finance/finance-router.js:20 | login |  | fin_doc UPDATE, fin_inv UPDATE, fin_line UPDATE, pays UPDATE |  | by iid note |
| finJournal | finance/finance-router.js:27 | login |  |  |  | from src to void |
| finLedger | finance/finance-router.js:29 | login |  |  |  | acc from party to |
| finMove | finance/finance-router.js:22 | login | yes | fin_doc INSERT, fin_line INSERT |  | by m sendId |
| finParties | finance/finance-router.js:30 | login |  |  |  | acc all to |
| finPayee | finance/finance-router.js:31 | login |  |  |  | from pid to |
| finPayroll | finance/finance-router.js:41 | login |  |  |  | from month to |
| finPayrollSave | finance/finance-router.js:42 | login |  | fin_doc INSERT, fin_line INSERT, fin_payroll INSERT, fin_payroll UPDATE |  | by day month post rows |
| finProfit | finance/finance-router.js:34 | login |  |  |  | from to |
| finRec | finance/finance-router.js:26 | login |  | fin_line UPDATE |  | lid on |
| finStatements | finance/finance-router.js:32 | login |  |  |  | from to |
| finSuggest | finance/finance-router.js:18 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×5, fin_payee INSERT, fin_svc INSERT×7 (+hooks: fin_acc fin_bank fin_cost fin_doc fin_emp fin_fee fin_line fin_payee fin_svc pays) |  | day id |
| finSync | finance/finance-router.js:15 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_line INSERT, fin_payee INSERT×2, fin_svc INSERT×5, pays UPDATE×6 |  |  |
| finTax | finance/finance-router.js:40 | login |  |  |  | from m1 m2 to |
| finTrial | finance/finance-router.js:28 | login |  |  |  | from to |
| finXl | finance/finance-router.js:35 | login |  |  |  | from to |
| finXlForm | finance/finance-router.js:36 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×5, fin_payee INSERT, fin_svc INSERT×7 |  | day id |
| finXlSheet | finance/finance-router.js:38 | login |  |  |  | from kind to |
| finXlWork | finance/finance-router.js:37 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 | add del list | all by day doc id init note op plan qty svc |
| fx4Allow | core/action-router.js:92 | login | yes |  |  | by id reason sendId step |
| fx4Refund | core/action-router.js:93 | login | yes | refunds INSERT |  | amount by id note sendId |
| fx4RefundCancel | core/action-router.js:94 | login |  | refunds UPDATE |  | note rid |
| fx5SurgCancel | core/action-router.js:83 | login | yes |  |  | by id reason sendId |
| fx7aBack | archive/early-action-router.js:49 | login |  |  |  | by id note |
| fx7aLeft | archive/early-action-router.js:48 | login |  |  |  | by id note |
| fx7aName | archive/early-action-router.js:50 | login |  |  |  | id name |
| fxArc | core/action-router.js:84 | login | yes | pays INSERT×2, pays UPDATE×3 |  | ackDup ackFile ackTotal arc by id sendId |
| fxFile | core/action-router.js:81 | login |  |  | next | file id op |
| fxNote | core/action-router.js:82 | login | yes; ops: add |  | add del edit list | author by id img kind nid op sendId stage text to |
| get | core/action-router.js:69 | login |  |  |  | id |
| import | core/action-router.js:12 | none |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3, lab_acct INSERT |  | count items key settings tables wipe |
| intakeDel | core/action-router.js:142 | login |  |  |  | tok |
| intakeGet | core/action-router.js:10 | none |  |  |  | tok |
| intakeNew | core/action-router.js:141 | login |  |  |  | by name phone |
| intakeSubmit | core/action-router.js:11 | none |  |  |  | consent p sign tok |
| inv3 | core/action-router.js:66 | login |  |  | assetEvent assetLog assetSave assets chart cin consign cset gen genNew kitIn kitOut kitSave kitlog kits list loan loanret | a asst by chk cost cover day days from id inv item k kind kit min n name note op plan pname price sup to unit who |
| invBudget | core/action-router.js:63 | login |  |  |  | rows |
| invCat | core/action-router.js:57 | login |  |  | list map out | b by d item l on op sys |
| invCount | core/action-router.js:61 | login | yes |  |  | by c sendId |
| invFin | core/action-router.js:56 | login |  | fin_cost INSERT | buy cost costSave items | from op rows to |
| invGet | core/action-router.js:55 | login |  |  |  | ver |
| invItem | core/action-router.js:67 | login |  |  |  | hide id min unit |
| invMove | core/action-router.js:65 | login | yes |  |  | by day inv item n note price sendId spec sup type |
| invPo | core/action-router.js:64 | login | yes; ops: new |  | cancel get list new | by id note op po sendId |
| invRecv | core/action-router.js:60 | login | yes |  |  | by r sendId |
| invReport | core/action-router.js:58 | login |  |  |  | f from kind p to |
| invSup | core/action-router.js:62 | login |  |  |  | s |
| lab4Find | core/action-router.js:118 | login |  |  |  | by q |
| lab4New | core/action-router.js:116 | login | yes | lab_acct INSERT |  | acct box by clinic due id lid name order sendId |
| lab4Pats | core/action-router.js:117 | login |  |  |  | by q |
| lab5 | core/action-router.js:119 | login |  | lab_acct DELETE, lab_acct INSERT×2, lab_acct UPDATE×6, lab_pay INSERT×2, lab_pay UPDATE | accept acceptFor acctDel acctSave acctShow acctUse agg assign back balances boot boxAdd boxDel boxDelMany boxSave boxes bstats del deptChange done edit ev facDel facGet facMake facSt facUnrow facs fileDel files finishAll inv invGet invSet ledger list m40mine macs madd mdel migProp migRun moein mset note onote opts out outBack outs pay pay6 payDel perf plistSave procDel procUse quick renew renewals reopen report reproc ret retUndo seen setSave skip staffSave test testClear undel | acct accts act active acts amount box by chq chqday co colors cont cost day days dept disc dm docs dpct fac facNo file force free from has id ids items kind lfrom lid limit lines lto mat matinfo method mfrom mode n name next no nos note op p page pairs part payer proc q reason row sid st staff start stat sum text title to type uid user view void wt wts x |
| labDefs | core/action-router.js:129 | login |  |  | colors dept get proc wt | by op x |
| labFile | core/action-router.js:128 | login |  | lab_acct INSERT | attach begin chunk del get plist | by d fid gz i kind lid n name op pid size |
| labList | core/action-router.js:120 | login |  | lab_acct INSERT |  | by ver |
| labNew | core/action-router.js:114 | login | yes | lab_acct INSERT |  | by due duePast dup2 id lid order sendId |
| labOrder | core/action-router.js:127 | login |  |  |  | by lid |
| labRet | core/action-router.js:130 | login |  |  |  | by from to |
| labSet | core/action-router.js:115 | login |  | lab_acct INSERT |  | by due duePast lid note st |
| labStart | core/action-router.js:125 | login |  | lab_acct INSERT |  | asg box by colors designer from lid note parts prio proc wt |
| labStep | core/action-router.js:126 | login |  | lab_acct INSERT | accept assign back done note quick reopen skip | by lid next op sid text uid |
| lb | archive/early-action-router.js:15 | login |  |  | arrived due list | due lid op |
| lf | BLOCKED core/action-router.js:42 | login |  |  | act img list new seen ship | cause causeTxt clinic desc field id images issue k op outcome part patient pri pt ship teeth text |
| lfPw | BLOCKED core/action-router.js:42 | login |  |  |  | pw who |
| list | core/action-router.js:68 | login |  |  |  | by |
| m14Cat | core/action-router.js:92 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3 |  |  |
| m14Save | core/action-router.js:92 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5 |  | t x |
| m1Rep | core/action-router.js:157 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3 | drMap drMapSave drRep drRxc ptDel ptInfo ptRest ptTrash | by from id map op rxc tid to |
| m43Apply | archive/early-action-router.js:36 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_share DELETE, fin_share INSERT, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 |  | after by note rows |
| m43Get | archive/early-action-router.js:36 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_share DELETE, fin_share INSERT, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 |  | after by note rows |
| m43Save | archive/early-action-router.js:36 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_share DELETE, fin_share INSERT, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 |  | after by note rows |
| m50PayMode | archive/early-action-router.js:34 | login |  |  |  | by id mode parts total |
| m51Dup | archive/early-action-router.js:32 | login |  |  |  | file id nid |
| m52SurgDisc | archive/early-action-router.js:30 | login |  |  | info off on | by id op |
| m54Close | archive/early-action-router.js:28 | login |  |  | close open | by id note op reason |
| m54Pat | archive/early-action-router.js:25 | login |  |  | get set | by id op x |
| m54Surg | BLOCKED archive/early-action-router.js:24 | login |  |  |  | by id n x |
| mgrReport | core/action-router.js:59 | login |  |  |  | f from kind p to |
| oc | BLOCKED core/action-router.js:42 | login |  | oc_pay INSERT, oc_pay UPDATE×2 | chq clinic del load pat patNew pats pay plan3 pros prosDel sel ses3 sesDel session undel work | c clinic cst from id ids name op p phone pick q s same t to w x |
| patLink | core/action-router.js:139 | login |  |  |  | id off renew snap |
| patient | core/action-router.js:9 | none |  |  |  | tok |
| payAdd | core/action-router.js:102 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5, pays INSERT×4, pays UPDATE×7 |  | id pay pid sendId |
| paySet | core/action-router.js:103 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5, pays UPDATE×8, refunds UPDATE×2 |  | by note pay pid rfAck st |
| pdfFull | core/action-router.js:70 | login |  |  |  | id |
| perf | core/action-router.js:152 | login |  |  |  | from to |
| ping | core/action-router.js:52 | login |  |  |  |  |
| pl10Brand | core/action-router.js:92 | login |  |  |  | brand cash id parts total |
| posList | core/action-router.js:96 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5, pays UPDATE×4 |  |  |
| posSave | core/action-router.js:97 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5 |  | x |
| prosAct | core/action-router.js:106 | login |  | lab_acct INSERT | doc fail impr ok pause redo reimp repair resume rfix rlab skip stop type | abut by cont doc ex1 id kind meth months note op removed ret shade teeth type until |
| prosList | core/action-router.js:113 | login |  |  |  |  |
| prosMap | core/action-router.js:105 | login |  |  |  | by id map note |
| prosRef | core/action-router.js:121 | login |  |  | clear set | aid by id op |
| prosSess | core/action-router.js:124 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, lab_acct INSERT, pays INSERT, pays UPDATE×7 |  | aid amt by cem due duePast dup2 id imp lid map note order pt redo result sameDay sendId work |
| prosSet | core/action-router.js:104 | login |  | lab_acct INSERT |  | by id note rep stage |
| pwShared | archive/early-action-router.js:45 | login |  |  |  | ack by note off role st |
| pwSharedGet | archive/early-action-router.js:45 | login |  |  |  | ack by note off role st |
| q7Plan | core/action-router.js:92 | login |  |  |  | cash id parts pick total |
| q9Allow | core/action-router.js:92 | login | yes |  |  | by id reason sendId |
| queue | core/action-router.js:71 | login |  |  |  | qh ver |
| queueAdd | core/action-router.js:72 | login |  |  |  | by id intake patient |
| queueDelete | core/action-router.js:75 | login |  |  |  | id |
| queueOpen | core/action-router.js:76 | login |  |  |  | id |
| queueReopen | core/action-router.js:74 | login |  |  |  | id patient |
| queueUpdate | core/action-router.js:73 | login |  |  |  | id patient |
| refundList | core/action-router.js:90 | login |  |  |  |  |
| refundPay | core/action-router.js:91 | login |  | refunds UPDATE |  | by method rid |
| rxGet | core/action-router.js:143 | login |  |  |  |  |
| rxGive | core/action-router.js:145 | login |  |  |  | by id ids |
| rxSave | core/action-router.js:144 | login |  |  |  | by items |
| save | core/action-router.js:78 | login |  |  |  | record |
| sendDoc | core/action-router.js:123 | login |  |  |  | by id kind name phone |
| setFile | core/action-router.js:80 | login |  |  |  | emailStatus id |
| setPhoto | core/action-router.js:88 | login |  |  |  | id photo |
| settings | core/action-router.js:85 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee DELETE, fin_fee INSERT×6, fin_payee INSERT×2, fin_svc INSERT×4, fin_svc UPDATE |  | settings |
| settleDone | core/action-router.js:101 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5, pays INSERT, pays UPDATE×7, refunds INSERT, refunds UPDATE×2 |  | actual by id note pays refund sendId waive |
| stats | core/action-router.js:140 | login |  |  |  |  |
| surgEdit | archive/early-action-router.js:42 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7, refunds UPDATE×2 |  | actual brand by finish id n note planned sendId session |
| surgEditList | archive/early-action-router.js:41 | login |  |  |  |  |
| surgFix | archive/early-action-router.js:39 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7, refunds UPDATE×2 |  | actual by id n note sendId session |
| surgSave | core/action-router.js:89 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7, refunds UPDATE×2 |  | actual brand by finish id planned sendId session |
| surgStop | core/action-router.js:100 | login |  | refunds UPDATE×2 |  | by ex1 id note |
| taskDone | core/action-router.js:87 | login |  |  |  | by days how id note undo why |
| toConsult | core/action-router.js:77 | login | yes |  |  | record sendId |
| toSurgery | core/action-router.js:86 | login |  |  |  | id |
| undecided | core/action-router.js:137 | login | yes |  |  | by note reason record sendId |
| undecidedSet | core/action-router.js:138 | login |  |  |  | id note reason to |
| userList | core/action-router.js:110 | login |  |  |  |  |
| userSave | core/action-router.js:111 | login |  |  |  | by u |
| wbSnooze | core/action-router.js:147 | login |  |  |  | by days id kind note |
| winback | core/action-router.js:146 | login |  |  |  |  |

