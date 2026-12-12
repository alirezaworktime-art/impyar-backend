#!/bin/bash
# deploy.sh <dev|staging|demo|production> <version> <md5> <file> [built]   (run by .github/workflows/deploy.yml, or deploy/deploy.ps1)
#   built = unix time of the newest commit in the build (both repos); a build older than the one installed is refused.
# Installs CODE only (one md5-pinned worker file built in GitHub Actions). The database is never written by a deploy: the app
# adds its own tables/columns on start; this script only reads the database (backup before, data check after).
# Same guards as the yazd production deploy (see lib.sh):
#   - one deploy per instance at a time (lock, a second one waits); never stopped halfway (signals ignored)
#   - the instance must be marked with this environment name ($R/ENV); demo and production take ONLY the md5 staging runs
#   - a missing or suddenly empty database: rescue copy, service blocked from starting, BLOCKED, nothing installed
#   - free space; service stopped (seconds) → database backup, self-contained, quick_check'ed, complete; worker backup
#   - install → start → /health 200 "ok" (40 s) → live md5 → snapshot of the database → 0 errors in the service log
#   - data check (lib.sh data_check, backup vs the snapshot): no money row lost, changed without its edit stamp or invented,
#     no plan with payments lost, no table missing/emptied. Otherwise: code rolled back, backup kept, BLOCKED (the database
#     is NOT restored automatically: nobody's entry is ever removed by a deploy; the owner decides)
#   - unhealthy → code rolled back, then the same data check (the new code ran for a moment)
#   - keeps the last 10 deploy backups (only files this script made)
#   - the GitHub log is public: steps and OK/FAILED only; numbers, table names and tool output go to $R/deploy-<ts>.private
set -uo pipefail
. "$(dirname "$0")/lib.sh"
ENV=${1:-}; VER=${2:-}; MD5=${3:-}; F=${4:-}; BUILT=${5:-0}
env_map "$ENV" || { echo "usage: deploy.sh dev|staging|demo|production|imp-<clinic> <version> <md5> <file> [built]"; exit 2; }
[[ "$VER" =~ ^[0-9A-Za-z.+-]{1,40}$ ]] && [[ "$MD5" =~ ^[0-9a-f]{32}$ ]] && [[ "$BUILT" =~ ^[0-9]{1,12}$ ]] || { echo "bad version, md5 or build time"; exit 2; }
fail() { echo "FAILED: $*"; [ -n "${PRIV:-}" ] && p "FAILED: $*"; exit 1; }
marked "$ENV" || { echo "FAILED: no instance marked '$ENV' on this server (nothing changed). dev/staging: run the rename first; demo/production: not set up yet"; exit 1; }
TS=$(date +%Y%m%d-%H%M%S)
umask 077; mkdir -p $R; chmod 700 $R; PRIV=$R/deploy-$TS.private; : > $PRIV
p() { printf '%s\n' "$*" >> $PRIV; }
trap '' TERM HUP INT     # a deploy is never stopped halfway
echo "== deploy $ENV $VER md5 $MD5 ($(date '+%F %T'))"
mkdir -p "${LOCK%/*}"; exec 9>$LOCK
flock -n 9 || { echo "another deploy of $ENV is running: waiting for it (max 30 min)"; flock -w 1800 9 || fail "the other deploy did not finish in 30 min"; }
[ -f $R/BLOCKED ] && fail "deploys of $ENV are blocked since an earlier deploy found missing or changed data — the owner must check first ($R/BLOCKED on the server, then remove it)"
[ -f "$BLK" ] && fail "the service is blocked from starting (missing database) — the owner must restore the database first"

# ---- 1. the file (nothing on the server changes in this step)
[ -f "$F" ] || fail "no uploaded file"
[ "$(md5sum "$F" | cut -d' ' -f1)" = "$MD5" ] || fail "md5 of the uploaded file is not $MD5"
if [ "$ENV" = demo ] || [ "$ENV" = production ] || [[ "$ENV" == imp-* ]]; then   # imp-*: a clinic (setup-clinic.sh)
  STG=$ROOT/opt/clinics/staging
  # staging must have FINISHED this build with every check green (not mid-deploy, not interrupted, not blocked):
  # wait for a running staging deploy, look, then let staging go again
  exec 8>$ROOT/run/impyar-deploy-staging.lock; flock -w 1800 8 || fail "a staging deploy is still running after 30 min"
  [ "$(cat $STG/deploy/ENV 2>/dev/null)" = staging ] && [ "$(md5sum $STG/app/worker.js 2>/dev/null | cut -d' ' -f1)" = "$MD5" ] \
    || fail "this build is not what staging runs: deploy it to staging and check it first"
  [ "$(cat $STG/deploy/deployed.md5 2>/dev/null)" = "$MD5" ] && [ ! -f $STG/deploy/attempt.env ] && [ ! -f $STG/deploy/BLOCKED ] \
    || fail "staging has this build but its deploy did not finish with every check green: fix staging first"
  exec 8>&-
fi
node --check "$F" >>$PRIV 2>&1 || fail "syntax check (node --check)"
[ "$(stat -c %s "$F")" -gt ${MIN_SIZE:-1000000} ] || fail "the file is too small to be the app"
LIVE=$(md5sum $APP/worker.js 2>/dev/null | cut -d' ' -f1 || true)
if [ "${FORCE:-0}" != 1 ] && [ "$LIVE" = "$MD5" ] && [ "$(cat $R/deployed.md5 2>/dev/null)" = "$MD5" ] && health; then
  echo "$ENV already runs this build (deployed and checked earlier, healthy now): nothing to do"; rm -f "$F"; echo DEPLOY-DONE; exit 0; fi
LASTB=$(cat $R/deployed.built 2>/dev/null || echo 0); [[ "$LASTB" =~ ^[0-9]+$ ]] || LASTB=0
[ "$BUILT" -gt 0 ] && [ "$BUILT" -lt "$LASTB" ] && [ "${FORCE:-0}" != 1 ] && fail "this build is older than the one installed (a newer push was deployed first): nothing changed"
# the owner rolled this very build back: a push that does not change the site (impyar-tablet, docs only: same md5) must
# not put it back. Only a different build (a real fix) or FORCE=1 by hand installs it again.
if [ "${FORCE:-0}" != 1 ] && [[ "$(cat $R/deployed.md5 2>/dev/null)" == rolled-back-* ]] \
   && [ "$(grep '^NEW_MD5=' $R/last-deploy.env 2>/dev/null | cut -d= -f2)" = "$MD5" ]; then
  fail "this build was rolled back by the owner and the site code did not change since: nothing changed (push a fix, or FORCE=1 by hand)"; fi
# an earlier run of this same build stopped halfway (link/server down): its record names the real previous version
A_MD5=""; A_PREV=""; A_WB=""; [ -f $R/attempt.env ] && . $R/attempt.env
if [ "$LIVE" = "$MD5" ]; then
  echo "note: the file is installed but its deploy was not completed: running every check again"
  if [ "$A_MD5" = "$MD5" ] && [ -f "$A_WB" ]; then LIVE=$A_PREV; p "previous version from the interrupted run: $A_PREV"; fi
fi

# ---- 2. database (read only)
FIRST=0; [ -f $APP/worker.js ] || FIRST=1          # first install = no worker was ever installed in this instance
NEWDB=0; PC=0
if [ ! -f $DB ]; then
  [ $FIRST = 1 ] && { echo "first install and no database: the app creates an empty one on start"; NEWDB=1; } || block "the database file is missing"
else
  E=$(q $DB "select count(*) from plans" 2>&1) && PC=$E || PC=x
  if [ "$PC" = x ]; then
    case "$E" in *"no such table"*) [ $FIRST = 1 ] && NEWDB=1 || block "the database has no plans table (a new, empty database)";;
      *) p "plans count error: $E"; fail "could not read the database (busy or damaged) — nothing changed; try again";; esac
  elif [ "$PC" = 0 ] && [ $FIRST = 0 ]; then
    LP=$(cat $R/last-plans 2>/dev/null || echo unknown)
    case "$LP" in 0) ;; ''|*[!0-9]*) fail "the database has no plans and this instance has no record of how many it had — nothing changed (if 0 is right: echo 0 > $R/last-plans)";;
      *) block "the database has no plans but this instance had data";; esac
  fi
fi

# ---- 3. backups: service stopped (nothing writes), database (self-contained, checked) and running worker
BDB=$BK/deploy-$VER-$TS.db; WB=$BK/worker-before-$VER-$TS.js
mkdir -p $BK
[ "$LIVE" != "$(md5sum $APP/worker.js 2>/dev/null | cut -d' ' -f1)" ] && [ -f "$A_WB" ] && cp "$A_WB" $WB   # interrupted run: its worker backup
[ -f $WB ] || { [ -f $APP/worker.js ] && cp $APP/worker.js $WB; }
if [ $NEWDB = 0 ]; then
  NEED=$(( $(stat -c %s $DB) + $(stat -c %s $DB-wal 2>/dev/null || echo 0) )); AV=$(df --output=avail -B1 $BK | tail -1 | tr -d ' ')
  [ "$AV" -gt $(( NEED * 2 + ${MIN_FREE:-500000000} )) ] || fail "not enough free disk space for the database backup (nothing changed)"
  systemctl stop $SVC || true        # seconds: the backup then holds exactly what the old code left; any later change is the new code's or a user's
  bfail() { rm -f $BDB; restart; health && fail "$1 — service started again, nothing changed" || fail "$1 — AND the service did not come back: check the server now"; }
  sqlite3 -cmd ".timeout 15000" $DB ".backup '$BDB'" 2>>$PRIV || bfail "database backup failed"
  sqlite3 $BDB "pragma journal_mode=delete" >/dev/null 2>>$PRIV || bfail "database backup: journal mode"
  [ "$(q $BDB 'pragma quick_check' 2>&1)" = ok ] || bfail "the database backup does not pass quick_check"
  BP=$(q $BDB "select count(*) from plans" 2>>$PRIV) && [ "$BP" -ge "$PC" ] 2>/dev/null || bfail "the database backup is incomplete"
  p "db backup $BDB $(du -h $BDB | cut -f1)"; echo "service stopped; database backed up and checked (quick_check ok)"
fi
chown $RUN_USER:$RUN_USER $BK/*-$TS.* 2>/dev/null || true; chmod 640 $BK/*-$TS.* 2>/dev/null || true
{ printf 'A_TS=%q\nA_MD5=%q\nA_PREV=%q\nA_WB=%q\n' "$TS" "$MD5" "$LIVE" "$WB"; } > $R/attempt.env

# ---- 4. install → start → health (code rolled back if not healthy)
rollback_code() {
  echo "ROLLING BACK the code: $1"
  if [ -f $WB ]; then install -o $RUN_USER -g $RUN_USER -m 644 $WB $APP/worker.js || true; restart
    if health && [ "$(md5sum $APP/worker.js | cut -d' ' -f1)" = "$LIVE" ]; then echo "rolled back: the previous version runs again"; else echo "ROLLBACK NOT CONFIRMED — check the server now"; fi
  else echo "no previous worker to roll back to"; fi; }
keep_block() { # BAD → the backup from just before is kept (never deleted by the keep-10 rule) and further deploys are blocked
  KB=$BK/keep-$VER-$TS.db; mv $BDB $KB
  printf '%s\n' "$(date '+%F %T') deploy $VER ($TS): $BAD — backup from just before kept: $KB; code back on ${LIVE:-none} (details: $PRIV)" > $R/BLOCKED; }
SNAP=$R/snap-$TS.db
snapshot() { rm -f $SNAP; sqlite3 -cmd ".timeout 15000" $DB ".backup '$SNAP'" 2>>$PRIV || cp $DB $SNAP; }
check_data() { # $1 = what happened; data check of the backup against a snapshot taken now
  [ $NEWDB = 0 ] || return 0
  snapshot; data_check $BDB $SNAP; rm -f $SNAP
  [ -z "$BAD" ] && return 0
  keep_block; echo "data check: $BAD — the backup from just before is kept, further deploys are BLOCKED until the owner checks"; return 1; }
T0=$(date '+%F %T')
install -o $RUN_USER -g $RUN_USER -m 644 "$F" $APP/worker.js || { rollback_code "could not install the worker"; fail "install"; }
[ "${TEST_BREAK:-0}" = 1 ] && echo "this is not javascript" >> $APP/worker.js   # tests only (tests/deploy), never set on a server
restart
if ! health || [ "$(md5sum $APP/worker.js | cut -d' ' -f1)" != "$MD5" ]; then
  W="not healthy after restart (service $(systemctl is-active $SVC))"; check_data "$W"; rollback_code "$W"
  printf '%s\n' "$TS $ENV $VER FAILED health" >> $R/deploy.log; fail "$W"
fi
echo "healthy: service active, /health 200 ok, md5 ok"
[ -n "${TEST_SQL:-}" ] && sqlite3 -cmd ".timeout 15000" $DB "$TEST_SQL"   # tests only (tests/deploy): a user's work right after the start
# the database vanished or was emptied after the start (wrong path, new code): the previous code back in place, then block
if [ $NEWDB = 0 ]; then
  GONE=""; [ -f $DB ] || GONE="the database file disappeared after the install"
  [ -z "$GONE" ] && [ "$(q $DB 'select count(*) from plans' 2>/dev/null || echo x)" = 0 ] && [ "$PC" != 0 ] && GONE="the database is empty after the install"
  if [ -n "$GONE" ]; then [ -f $WB ] && install -o $RUN_USER -g $RUN_USER -m 644 $WB $APP/worker.js; block "$GONE (previous code put back, not started)"; fi
fi

# ---- 5. data: every row of the backup must still be there, no money changed or invented by the new code
if [ $NEWDB = 0 ]; then
  if ! check_data "after the install"; then
    rollback_code "data check: $BAD"
    printf '%s\n' "$TS $ENV $VER BLOCKED data" >> $R/deploy.log
    fail "data check: $BAD compared with the backup taken just before — code rolled back, the backup is kept, further deploys are BLOCKED until the owner checks (do not just run it again)"
  fi
  [ -n "$WARN" ] && echo "note: a few rows were removed or added right after the start (normal user work; details on the server)"
  echo "data check: no money entry lost, changed or invented, no plan with payments lost, no table lost"
fi
sleep ${LOG_SETTLE:-2}   # give the new code time to log a start error (tests: 0)
E=$(journalctl -u $SVC --since "$T0" --no-pager -o cat 2>/dev/null | grep -iE 'error|exception|unhandled' | grep -viE '^(Stopping|Stopped|Started|Starting) ' || true)
if [ -n "$E" ]; then printf '%s\n' "$E" | head -n 50 >> $PRIV; check_data "log errors"; rollback_code "errors in the service log since the restart"
  printf '%s\n' "$TS $ENV $VER FAILED log errors" >> $R/deploy.log; fail "errors in the service log since the restart (lines on the server)"; fi
echo "service log since the restart: 0 errors"

# ---- 6. record (rollback.sh uses last-deploy.env), keep the last 10 backups, clean the upload
{ printf 'TS=%q\nVER=%q\nBDB=%q\nWB=%q\nPREV_MD5=%q\nNEW_MD5=%q\n' "$TS" "$VER" "$([ $NEWDB = 0 ] && echo $BDB)" "$([ -f $WB ] && echo $WB)" "$LIVE" "$MD5"; } > $R/last-deploy.env
printf '%s\n' "$MD5" > $R/deployed.md5; [ "$BUILT" -gt "$LASTB" ] && printf '%s\n' "$BUILT" > $R/deployed.built
rm -f $R/attempt.env
q $DB "select count(*) from plans" > $R/last-plans 2>/dev/null || true
printf '%s\n' "$TS $ENV $VER $MD5 (was ${LIVE:-none}) OK" >> $R/deploy.log
for g in "$BK/deploy-*.db" "$BK/worker-before-*.js"; do ls -1t $g 2>/dev/null | tail -n +11 | xargs -r rm -f || true; done
ls -1t $R/deploy-*.private 2>/dev/null | tail -n +31 | xargs -r rm -f || true
rm -f "$F"
echo "OK: $ENV runs $VER md5 $MD5 (rollback point $TS)"
echo DEPLOY-DONE
