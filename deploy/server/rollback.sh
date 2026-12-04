#!/bin/bash
# rollback.sh <dev|staging|demo|production> <code|all>     (Run-workflow button; only on the owner's word)
#   code: the worker from just before the last deploy. The database is not touched.
#   all : the same AND the database from just before the last deploy. The service is stopped first and a checked safety copy of
#         the database as it is now is made (backups/before-rollback-*.db, never deleted automatically): whatever was entered
#         after the deploy is removed from the live database but stays in that copy.
# Uses what deploy.sh recorded in $R/last-deploy.env; refuses if the instance no longer runs that deploy or it was already
# rolled back. If the old version does not come up healthy, the deployed version (and its database) is put back.
# Public log: steps and OK/FAILED only; numbers in $R/rollback-<ts>.private.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
ENV=${1:-}; MODE=${2:-}
env_map "$ENV" || { echo "usage: rollback.sh dev|staging|demo|production code|all"; exit 2; }
case "$MODE" in code|all) ;; *) echo "usage: rollback.sh $ENV code|all"; exit 2;; esac
fail() { echo "FAILED: $*"; [ -n "${PRIV:-}" ] && p "FAILED: $*"; exit 1; }
marked "$ENV" || fail "no instance marked '$ENV' on this server (nothing changed)"
NOW=$(date +%Y%m%d-%H%M%S); umask 077; PRIV=$R/rollback-$NOW.private; : > $PRIV
p() { printf '%s\n' "$*" >> $PRIV; }
trap '' TERM HUP INT
echo "== rollback ($MODE) $ENV ($(date '+%F %T'))"
mkdir -p "${LOCK%/*}"; exec 9>$LOCK
flock -n 9 || { echo "a deploy of $ENV is running: waiting for it (max 30 min)"; flock -w 1800 9 || fail "the other run did not finish in 30 min"; }
[ -f $R/BLOCKED ] && fail "the last deploy was BLOCKED by its data check: its code is already rolled back, and the database from just before it is kept (see $R/BLOCKED on the server). A rollback now would go back one more version (and its older database) — the owner decides with a look first. Nothing changed"
[ -f "$BLK" ] && fail "the service is blocked from starting (missing database) — restore the database first. Nothing changed"
[ -f $R/last-deploy.env ] || fail "no recorded deploy to roll back"
TS=""; VER=""; BDB=""; WB=""; PREV_MD5=""; NEW_MD5=""; RB_DONE=0
. $R/last-deploy.env
[ "${RB_DONE:-0}" = 1 ] && fail "the last deploy ($VER of $TS) was already rolled back"
[ -n "$WB" ] && [ -f "$WB" ] || fail "the worker from before $VER is not on the server any more"
[ "$(md5sum $APP/worker.js | cut -d' ' -f1)" = "$NEW_MD5" ] || fail "$ENV does not run the last deploy ($VER) any more — nothing changed"
OWN=$(stat -c '%U:%G' $DB 2>/dev/null || echo $RUN_USER:$RUN_USER); MOD=$(stat -c '%a' $DB 2>/dev/null || echo 640)
if [ $MODE = all ]; then
  [ -n "$BDB" ] && [ -f "$BDB" ] || fail "the database backup from before $VER is not on the server — use 'code'"
  # the database goes back to the moment of that deploy: refuse when that is long ago (days of entries would leave the live database)
  AGE=$(( $(date +%s) - $(stat -c %Y "$BDB") ))
  [ "$AGE" -le $(( ${MAX_AGE_H:-24} * 3600 )) ] || fail "the last deploy ($VER) was $(( AGE / 3600 )) hours ago: rollback-all would remove every entry since then from the live database. Not done from the button — the owner and Claude do it by hand if really needed (rollback-code is still possible). Nothing changed"
  [ "$(q $BDB 'pragma quick_check' 2>&1)" = ok ] || fail "the database backup from before $VER does not pass quick_check — nothing changed"
  NEED=$(( $(stat -c %s $DB) * 2 + ${MIN_FREE:-500000000} )); AV=$(df --output=avail -B1 $BK | tail -1 | tr -d ' ')
  [ "$AV" -gt "$NEED" ] || fail "not enough free disk space for the safety copy — nothing changed"
fi
echo "rolling back deploy $VER ($TS)"
CUR=$BK/rollback-from-$VER-$NOW.js; cp $APP/worker.js $CUR
SAFE=""
if [ $MODE = all ]; then
  systemctl stop $SVC || true                      # nothing writes now: the safety copy below is complete
  SAFE=$BK/before-rollback-$VER-$NOW.db
  sqlite3 -cmd ".timeout 15000" $DB ".backup '$SAFE'" 2>>$PRIV || { restart; fail "safety copy of the current database failed — service started again, nothing changed"; }
  sqlite3 $SAFE "pragma journal_mode=delete" >/dev/null 2>>$PRIV || true
  [ "$(q $SAFE 'pragma quick_check' 2>&1)" = ok ] || { restart; fail "safety copy does not pass quick_check — service started again, nothing changed"; }
  p "safety copy $SAFE; plans now/backup: $(q $SAFE 'select count(*) from plans') / $(q $BDB 'select count(*) from plans'); pays now/backup: $(q $SAFE "select count(*)||' '||coalesce(sum(amount),0) from pays") / $(q $BDB "select count(*)||' '||coalesce(sum(amount),0) from pays")"
  echo "service stopped; current database saved (safety copy, checked)"
  cp $BDB $DB.rollback && chown $OWN $DB.rollback && chmod $MOD $DB.rollback || { rm -f $DB.rollback; restart; fail "could not prepare the database — service started again, nothing changed"; }
  rm -f $DB-wal $DB-shm; mv -f $DB.rollback $DB
  echo "database put back to the state from just before $VER"
fi
install -o $RUN_USER -g $RUN_USER -m 644 $WB $APP/worker.js
restart
if ! health || [ "$(md5sum $APP/worker.js | cut -d' ' -f1)" != "$PREV_MD5" ]; then
  echo "the previous version did not come up healthy: putting the deployed version back"
  install -o $RUN_USER -g $RUN_USER -m 644 $CUR $APP/worker.js
  if [ -n "$SAFE" ]; then systemctl stop $SVC || true; cp $SAFE $DB.back && chown $OWN $DB.back && chmod $MOD $DB.back && rm -f $DB-wal $DB-shm && mv -f $DB.back $DB; fi
  restart; health && fail "rollback did not work; the deployed version (and its database) runs again — nothing lost" || fail "rollback did not work AND the deployed version is not healthy — check the server now"
fi
printf 'RB_DONE=1\n' >> $R/last-deploy.env
printf '%s\n' "rolled-back-$VER" > $R/deployed.md5     # a later deploy of the same build runs every check again
q $DB "select count(*) from plans" > $R/last-plans 2>/dev/null || true
printf '%s\n' "$NOW $ENV ROLLBACK-$MODE of $VER ($TS)" >> $R/deploy.log
echo "rolled back $MODE: the version from before $VER runs (service active, /health 200 ok, md5 ok)$([ -n "$SAFE" ] && echo "; safety copy of the database kept")"
echo ROLLBACK-DONE
