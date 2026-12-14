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

- **endpoint** — POST / (any path) with the JSON text as body; GET/HEAD serve the site files and /health; other methods → {ok:true,service} (backend/src/core/140-entry.js:17)
- **contentType** — the body is read with request.text() and JSON.parse, whatever the Content-Type; callers send 'text/plain;charset=utf-8' so the browser makes no CORS preflight (backend/src/core/140-entry.js:19)
- **envelope** — { action, password, ...payload } — every call carries the cartable password (req.password); no password → error auth (backend/src/core/022-xl3.js:224)
- **as** — optional 'as': the cartable chosen by a personal account with several roles; honoured only if user.roles includes it (backend/src/core/022-xl3.js:237)
- **response** — every reply is JSON (application/json, no-store, CORS headers): { ok: true, ... } or { ok: false, error: <Persian text for the user> } (backend/src/core/001-core2.js:17)
- **authError** — error 'auth' = wrong/missing password (or backup/import key); callers treat it as logged out (backend/src/core/022-xl3.js:227)
- **underscoreStripped** — top-level fields starting with _ are deleted before handle() (server-internal: _role, _user, _ip, _prev ...) (backend/src/core/140-entry.js:19)
- **sizeLimit** — body over 2e6 chars → {ok:false} unless IMPORT_KEY is set and the body contains "action":"import" (backend/src/core/140-entry.js:19)
- **serverError** — an exception → {ok:false, error:"خطای سرور… (کد xxxxxx)"} (backend/src/core/140-entry.js:21)
- **unknownAction** — an action no router knows → {ok:false, error:'عملیات ناشناخته'} (backend/src/core/022-xl3.js:368)
- **idempotency** — actions marked once:true run through once(db, req.sendId, …): a repeated sendId returns the first result (backend/src/finance/021-pros2.js:466)
- **afterEveryCall** — after handle(): fx5After, arc6After, audit log, event log, perf2Wrote (see core/140-entry); handle wrappers add more per action (sites kind hook) (backend/src/core/140-entry.js:20)

### Actions

| action | handler | auth | once | money write | ops | fields |
|---|---|---|---|---|---|---|
| accReport | core/022-xl3.js:367 | login |  |  |  | from to |
| apptList | core/022-xl3.js:345 | login |  |  |  | from to |
| apptRef | core/022-xl3.js:331 | login |  |  | clear set | aid by op |
| apptSave | core/022-xl3.js:340 | login | yes |  |  | aid appt force sendId task |
| apptSet | core/022-xl3.js:342 | login |  | lab_acct INSERT |  | aid by doc id note reason sms st unc |
| arc6Meta | archive/036-arc6.js:295 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3 |  |  |
| attIps | core/022-xl3.js:359 | login |  |  | add del | k label op |
| attMark | core/022-xl3.js:358 | login |  |  |  | type |
| attMe | core/022-xl3.js:357 | login |  |  |  |  |
| attReport | core/022-xl3.js:360 | login |  |  |  | from to |
| auditList | core/022-xl3.js:321 | login |  |  |  | act before from limit to user |
| backup | core/022-xl3.js:214 | none |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3, lab_acct INSERT |  | after key max part |
| bookLost | core/022-xl3.js:344 | login |  |  |  | by id |
| bookUndo | core/022-xl3.js:304 | login |  |  |  | id |
| cashClose | core/022-xl3.js:365 | login |  | cash INSERT (+hooks: dm6_hand) |  | by counted day note |
| cashDay | core/022-xl3.js:364 | login |  |  |  | day |
| confirm | core/022-xl3.js:288 | login | yes |  |  | by fileName next record sendId sign |
| discharge | core/022-xl3.js:343 | login |  |  |  | by care id note rxc rxcOnly |
| dm6 | archive/036-arc6.js:247 | login | ops: docAdd pettyBack pettyGive pettySpend reqNew | dm6_doc INSERT, dm6_doc UPDATE, dm6_hand UPDATE, dm6_petty INSERT, dm6_petty UPDATE, dm6_req INSERT×3, dm6_req UPDATE×4, exp INSERT×2, fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3 (+hooks: dm6_req) | auto docAdd docDel docGet handOk load pettyBack pettyDel pettyGive pettySpend recDel recSave reqAmt reqCancel reqDec reqNew reqPay | act amount by cat day did dom file holder id kind note now ok op pay payee pid ref rid sendId src title |
| evUndo | core/022-xl3.js:308 | login |  |  |  | by eid |
| events | core/022-xl3.js:307 | login |  |  |  | id limit |
| expAdd | core/022-xl3.js:362 | login | yes | exp INSERT |  | by e sendId |
| expDel | core/022-xl3.js:363 | login |  | exp UPDATE |  | eid |
| fileAdd | core/022-xl3.js:316 | login | yes |  |  | by file id sendId |
| fileDel | core/022-xl3.js:318 | login |  |  |  | fid |
| fileGet | core/022-xl3.js:317 | login |  |  |  | fid |
| finBudget | core/022-xl3.js:155 | login |  | fin_budget DELETE, fin_budget INSERT | save | months op rows |
| finCatSave | core/022-xl3.js:133 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5 |  | t x |
| finCatalog | core/022-xl3.js:132 | login |  |  (+hooks: fin_acc fin_bank fin_cost fin_doc fin_emp fin_fee fin_line fin_payee fin_svc pays) |  |  |
| finChqo | core/022-xl3.js:139 | login |  | fin_chqo INSERT, fin_chqo UPDATE×3, fin_doc INSERT, fin_line INSERT | bounce new paid undo void | by c day id op |
| finChqoList | core/022-xl3.js:140 | login |  |  |  |  |
| finDash | core/022-xl3.js:149 | login |  |  |  | months |
| finDocVoid | core/022-xl3.js:141 | login |  | fin_doc UPDATE, fin_line UPDATE, fin_payroll UPDATE |  | by did note |
| finInvList | core/022-xl3.js:137 | login |  |  |  | from party q to |
| finInvSave | core/022-xl3.js:135 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 |  | by inv |
| finInvVoid | core/022-xl3.js:136 | login |  | fin_doc UPDATE, fin_inv UPDATE, fin_line UPDATE, pays UPDATE |  | by iid note |
| finJournal | core/022-xl3.js:143 | login |  |  |  | from src to void |
| finLedger | core/022-xl3.js:145 | login |  |  |  | acc from party to |
| finMove | core/022-xl3.js:138 | login | yes | fin_doc INSERT, fin_line INSERT |  | by m sendId |
| finParties | core/022-xl3.js:146 | login |  |  |  | acc all to |
| finPayee | core/022-xl3.js:147 | login |  |  |  | from pid to |
| finPayroll | core/022-xl3.js:157 | login |  |  |  | from month to |
| finPayrollSave | core/022-xl3.js:158 | login |  | fin_doc INSERT, fin_line INSERT, fin_payroll INSERT, fin_payroll UPDATE |  | by day month post rows |
| finProfit | core/022-xl3.js:150 | login |  |  |  | from to |
| finRec | core/022-xl3.js:142 | login |  | fin_line UPDATE |  | lid on |
| finStatements | core/022-xl3.js:148 | login |  |  |  | from to |
| finSuggest | core/022-xl3.js:134 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×5, fin_payee INSERT, fin_svc INSERT×7 (+hooks: fin_acc fin_bank fin_cost fin_doc fin_emp fin_fee fin_line fin_payee fin_svc pays) |  | day id |
| finSync | core/022-xl3.js:131 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_line INSERT, fin_payee INSERT×2, fin_svc INSERT×5, pays UPDATE×6 |  |  |
| finTax | core/022-xl3.js:156 | login |  |  |  | from m1 m2 to |
| finTrial | core/022-xl3.js:144 | login |  |  |  | from to |
| finXl | core/022-xl3.js:151 | login |  |  |  | from to |
| finXlForm | core/022-xl3.js:152 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×5, fin_payee INSERT, fin_svc INSERT×7 |  | day id |
| finXlSheet | core/022-xl3.js:154 | login |  |  |  | from kind to |
| finXlWork | core/022-xl3.js:153 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 | add del list | all by day doc id init note op plan qty svc |
| fx4Allow | core/022-xl3.js:301 | login | yes |  |  | by id reason sendId step |
| fx4Refund | core/022-xl3.js:302 | login | yes | refunds INSERT |  | amount by id note sendId |
| fx4RefundCancel | core/022-xl3.js:303 | login |  | refunds UPDATE |  | note rid |
| fx5SurgCancel | core/022-xl3.js:292 | login | yes |  |  | by id reason sendId |
| fx7aBack | archive/036-arc6.js:287 | login |  |  |  | by id note |
| fx7aLeft | archive/036-arc6.js:286 | login |  |  |  | by id note |
| fx7aName | archive/036-arc6.js:288 | login |  |  |  | id name |
| fxArc | core/022-xl3.js:293 | login | yes | pays INSERT×2, pays UPDATE×3 |  | ackDup ackFile ackTotal arc by id sendId |
| fxFile | core/022-xl3.js:290 | login |  |  | next | file id op |
| fxNote | core/022-xl3.js:291 | login | yes; ops: add |  | add del edit list | author by id img kind nid op sendId stage text to |
| get | core/022-xl3.js:278 | login |  |  |  | id |
| import | core/022-xl3.js:221 | none |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3, lab_acct INSERT |  | count items key settings tables wipe |
| intakeDel | core/022-xl3.js:351 | login |  |  |  | tok |
| intakeGet | core/022-xl3.js:219 | none |  |  |  | tok |
| intakeNew | core/022-xl3.js:350 | login |  |  |  | by name phone |
| intakeSubmit | core/022-xl3.js:220 | none |  |  |  | consent p sign tok |
| inv3 | core/022-xl3.js:275 | login |  |  | assetEvent assetLog assetSave assets chart cin consign cset gen genNew kitIn kitOut kitSave kitlog kits list loan loanret | a asst by chk cost cover day days from id inv item k kind kit min n name note op plan pname price sup to unit who |
| invBudget | core/022-xl3.js:272 | login |  |  |  | rows |
| invCat | core/022-xl3.js:266 | login |  |  | list map out | b by d item l on op sys |
| invCount | core/022-xl3.js:270 | login | yes |  |  | by c sendId |
| invFin | core/022-xl3.js:265 | login |  | fin_cost INSERT | buy cost costSave items | from op rows to |
| invGet | core/022-xl3.js:264 | login |  |  |  | ver |
| invItem | core/022-xl3.js:276 | login |  |  |  | hide id min unit |
| invMove | core/022-xl3.js:274 | login | yes |  |  | by day inv item n note price sendId spec sup type |
| invPo | core/022-xl3.js:273 | login | yes; ops: new |  | cancel get list new | by id note op po sendId |
| invRecv | core/022-xl3.js:269 | login | yes |  |  | by r sendId |
| invReport | core/022-xl3.js:267 | login |  |  |  | f from kind p to |
| invSup | core/022-xl3.js:271 | login |  |  |  | s |
| lab4Find | core/022-xl3.js:327 | login |  |  |  | by q |
| lab4New | core/022-xl3.js:325 | login | yes | lab_acct INSERT |  | acct box by clinic due id lid name order sendId |
| lab4Pats | core/022-xl3.js:326 | login |  |  |  | by q |
| lab5 | core/022-xl3.js:328 | login |  | lab_acct DELETE, lab_acct INSERT×2, lab_acct UPDATE×6, lab_pay INSERT×2, lab_pay UPDATE | accept acceptFor acctDel acctSave acctShow acctUse agg assign back balances boot boxAdd boxDel boxDelMany boxSave boxes bstats del deptChange done edit ev facDel facGet facMake facSt facUnrow facs fileDel files finishAll inv invGet invSet ledger list m40mine macs madd mdel migProp migRun moein mset note onote opts out outBack outs pay pay6 payDel perf plistSave procDel procUse quick renew renewals reopen report reproc ret retUndo seen setSave skip staffSave test testClear undel | acct accts act active acts amount box by chq chqday co colors cont cost day days dept disc dm docs dpct fac facNo file force free from has id ids items kind lfrom lid limit lines lto mat matinfo method mfrom mode n name next no nos note op p page pairs part payer proc q reason row sid st staff start stat sum text title to type uid user view void wt wts x |
| labDefs | core/022-xl3.js:338 | login |  |  | colors dept get proc wt | by op x |
| labFile | core/022-xl3.js:337 | login |  | lab_acct INSERT | attach begin chunk del get plist | by d fid gz i kind lid n name op pid size |
| labList | core/022-xl3.js:329 | login |  | lab_acct INSERT |  | by ver |
| labNew | core/022-xl3.js:323 | login | yes | lab_acct INSERT |  | by due duePast dup2 id lid order sendId |
| labOrder | core/022-xl3.js:336 | login |  |  |  | by lid |
| labRet | core/022-xl3.js:339 | login |  |  |  | by from to |
| labSet | core/022-xl3.js:324 | login |  | lab_acct INSERT |  | by due duePast lid note st |
| labStart | core/022-xl3.js:334 | login |  | lab_acct INSERT |  | asg box by colors designer from lid note parts prio proc wt |
| labStep | core/022-xl3.js:335 | login |  | lab_acct INSERT | accept assign back done note quick reopen skip | by lid next op sid text uid |
| lb | archive/036-arc6.js:259 | login |  |  | arrived due list | due lid op |
| lf | BLOCKED core/022-xl3.js:251 | login |  |  | act img list new seen ship | cause causeTxt clinic desc field id images issue k op outcome part patient pri pt ship teeth text |
| lfPw | BLOCKED core/022-xl3.js:251 | login |  |  |  | pw who |
| list | core/022-xl3.js:277 | login |  |  |  | by |
| m14Cat | core/022-xl3.js:301 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3 |  |  |
| m14Save | core/022-xl3.js:301 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5 |  | t x |
| m1Rep | core/022-xl3.js:366 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee INSERT×3, fin_payee INSERT, fin_svc INSERT×3 | drMap drMapSave drRep drRxc ptDel ptInfo ptRest ptTrash | by from id map op rxc tid to |
| m43Apply | archive/036-arc6.js:274 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_share DELETE, fin_share INSERT, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 |  | after by note rows |
| m43Get | archive/036-arc6.js:274 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_share DELETE, fin_share INSERT, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 |  | after by note rows |
| m43Save | archive/036-arc6.js:274 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_share DELETE, fin_share INSERT, fin_svc INSERT×8, pays INSERT, pays UPDATE×7 |  | after by note rows |
| m50PayMode | archive/036-arc6.js:272 | login |  |  |  | by id mode parts total |
| m51Dup | archive/036-arc6.js:270 | login |  |  |  | file id nid |
| m52SurgDisc | archive/036-arc6.js:268 | login |  |  | info off on | by id op |
| m54Close | archive/036-arc6.js:266 | login |  |  | close open | by id note op reason |
| m54Pat | archive/036-arc6.js:263 | login |  |  | get set | by id op x |
| m54Surg | BLOCKED archive/036-arc6.js:262 | login |  |  |  | by id n x |
| mgrReport | core/022-xl3.js:268 | login |  |  |  | f from kind p to |
| oc | BLOCKED core/022-xl3.js:251 | login |  | oc_pay INSERT, oc_pay UPDATE×2 | chq clinic del load pat patNew pats pay plan3 pros prosDel sel ses3 sesDel session undel work | c clinic cst from id ids name op p phone pick q s same t to w x |
| patLink | core/022-xl3.js:348 | login |  |  |  | id off renew snap |
| patient | core/022-xl3.js:218 | none |  |  |  | tok |
| payAdd | core/022-xl3.js:311 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5, pays INSERT×4, pays UPDATE×7 |  | id pay pid sendId |
| paySet | core/022-xl3.js:312 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5, pays UPDATE×8, refunds UPDATE×2 |  | by note pay pid rfAck st |
| pdfFull | core/022-xl3.js:279 | login |  |  |  | id |
| perf | core/022-xl3.js:361 | login |  |  |  | from to |
| ping | core/022-xl3.js:261 | login |  |  |  |  |
| pl10Brand | core/022-xl3.js:301 | login |  |  |  | brand cash id parts total |
| posList | core/022-xl3.js:305 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5, pays UPDATE×4 |  |  |
| posSave | core/022-xl3.js:306 | login |  | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5 |  | x |
| prosAct | core/022-xl3.js:315 | login |  | lab_acct INSERT | doc fail impr ok pause redo reimp repair resume rfix rlab skip stop type | abut by cont doc ex1 id kind meth months note op removed ret shade teeth type until |
| prosList | core/022-xl3.js:322 | login |  |  |  |  |
| prosMap | core/022-xl3.js:314 | login |  |  |  | by id map note |
| prosRef | core/022-xl3.js:330 | login |  |  | clear set | aid by id op |
| prosSess | core/022-xl3.js:333 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, lab_acct INSERT, pays INSERT, pays UPDATE×7 |  | aid amt by cem due duePast dup2 id imp lid map note order pt redo result sameDay sendId work |
| prosSet | core/022-xl3.js:313 | login |  | lab_acct INSERT |  | by id note rep stage |
| pwShared | archive/036-arc6.js:283 | login |  |  |  | ack by note off role st |
| pwSharedGet | archive/036-arc6.js:283 | login |  |  |  | ack by note off role st |
| q7Plan | core/022-xl3.js:301 | login |  |  |  | cash id parts pick total |
| q9Allow | core/022-xl3.js:301 | login | yes |  |  | by id reason sendId |
| queue | core/022-xl3.js:280 | login |  |  |  | qh ver |
| queueAdd | core/022-xl3.js:281 | login |  |  |  | by id intake patient |
| queueDelete | core/022-xl3.js:284 | login |  |  |  | id |
| queueOpen | core/022-xl3.js:285 | login |  |  |  | id |
| queueReopen | core/022-xl3.js:283 | login |  |  |  | id patient |
| queueUpdate | core/022-xl3.js:282 | login |  |  |  | id patient |
| refundList | core/022-xl3.js:299 | login |  |  |  |  |
| refundPay | core/022-xl3.js:300 | login |  | refunds UPDATE |  | by method rid |
| rxGet | core/022-xl3.js:352 | login |  |  |  |  |
| rxGive | core/022-xl3.js:354 | login |  |  |  | by id ids |
| rxSave | core/022-xl3.js:353 | login |  |  |  | by items |
| save | core/022-xl3.js:287 | login |  |  |  | record |
| sendDoc | core/022-xl3.js:332 | login |  |  |  | by id kind name phone |
| setFile | core/022-xl3.js:289 | login |  |  |  | emailStatus id |
| setPhoto | core/022-xl3.js:297 | login |  |  |  | id photo |
| settings | core/022-xl3.js:294 | login |  | fin_acc INSERT×2, fin_bank INSERT×3, fin_fee DELETE, fin_fee INSERT×6, fin_payee INSERT×2, fin_svc INSERT×4, fin_svc UPDATE |  | settings |
| settleDone | core/022-xl3.js:310 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_payee INSERT×2, fin_svc INSERT×5, pays INSERT, pays UPDATE×7, refunds INSERT, refunds UPDATE×2 |  | actual by id note pays refund sendId waive |
| stats | core/022-xl3.js:349 | login |  |  |  |  |
| surgEdit | archive/036-arc6.js:280 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7, refunds UPDATE×2 |  | actual brand by finish id n note planned sendId session |
| surgEditList | archive/036-arc6.js:279 | login |  |  |  |  |
| surgFix | archive/036-arc6.js:277 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7, refunds UPDATE×2 |  | actual by id n note sendId session |
| surgSave | core/022-xl3.js:298 | login | yes | fin_acc INSERT×4, fin_acc UPDATE, fin_bank INSERT×4, fin_bank UPDATE×3, fin_cost INSERT, fin_doc INSERT, fin_doc UPDATE, fin_emp INSERT, fin_fee DELETE×2, fin_fee INSERT×7, fin_inv INSERT, fin_inv UPDATE, fin_line INSERT, fin_line UPDATE, fin_payee INSERT×2, fin_svc INSERT×8, pays INSERT, pays UPDATE×7, refunds UPDATE×2 |  | actual brand by finish id planned sendId session |
| surgStop | core/022-xl3.js:309 | login |  | refunds UPDATE×2 |  | by ex1 id note |
| taskDone | core/022-xl3.js:296 | login |  |  |  | by days how id note undo why |
| toConsult | core/022-xl3.js:286 | login | yes |  |  | record sendId |
| toSurgery | core/022-xl3.js:295 | login |  |  |  | id |
| undecided | core/022-xl3.js:346 | login | yes |  |  | by note reason record sendId |
| undecidedSet | core/022-xl3.js:347 | login |  |  |  | id note reason to |
| userList | core/022-xl3.js:319 | login |  |  |  |  |
| userSave | core/022-xl3.js:320 | login |  |  |  | by u |
| wbSnooze | core/022-xl3.js:356 | login |  |  |  | by days id kind note |
| winback | core/022-xl3.js:355 | login |  |  |  |  |

