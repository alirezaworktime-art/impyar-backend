#!/bin/bash
# deploy.sh <dev|staging|demo|production> <version> <md5> <file>     (run by .github/workflows/deploy.yml, or by deploy/deploy.ps1)
# One IMPYar instance per environment; this script only ever touches that instance's folder, service, port and DB.
# Rules (hot co §6):
#   - demo and production take ONLY the exact file (same md5) that staging is running right now.
#   - every deploy: md5 + syntax → DB present and healthy → free space → checked DB backup + worker backup → install → restart →
#     health + live md5 + 0 errors in the service log → MONEY SAME (counts and money sums before = after).
#   - unhealthy → code rolled back. Money differs → code AND DB rolled back, a rescue copy of the new DB kept, BLOCKED, exit 1.
#   - DB missing or empty → nothing installed, service not touched, BLOCKED.
#   - public log (GitHub) shows steps and OK/FAILED only; numbers go to the server log $D/backups/deploy-<ts>.log.
#   - keeps the last 10 backups of this instance only.
set -uo pipefail
ENV=${1:-}; VER=${2:-}; MD5=${3:-}; F=${4:-}
case "$ENV" in
  dev)        K=dev;     URL=https://dev.impyar.ir;;
  staging)    K=staging; URL=https://staging.impyar.ir;;
  demo)       K=demo;    URL=https://demo.impyar.ir;;
  production) echo "production (https://impyar.ir, the root domain) is not set up yet: the root still serves the landing site, which moves to landing.impyar.ir first. stop"; exit 1;;
  *) echo "usage: deploy.sh dev|staging|demo|production <version> <md5> <file>"; exit 1;;
esac
STG=/opt/clinics/staging/app/worker.js
D=/opt/clinics/$K; DB=$D/data/clinic.db; TS=$(date +%Y%m%d-%H%M%S); LOG=$D/backups/deploy-$TS.log
[ -d $D/app ] && [ -f /etc/clinics/$K.env ] || { echo "instance $K is not set up on this server: stop (nothing changed)"; exit 1; }
exec 9>/run/impyar-deploy-$K.lock; flock -w 600 9 || { echo "another deploy of $K is running: stop"; exit 1; }
say() { echo "$*"; echo "$(date +%T) $*" >> $LOG; }     # public + server log
note() { echo "$(date +%T) $*" >> $LOG; }             # server log only (numbers)
touch $LOG; chmod 600 $LOG
say "deploy $ENV $VER md5 $MD5"
[ -f "$F" ] || { say "no uploaded file: stop"; exit 1; }
[ "$(md5sum "$F" | cut -d' ' -f1)" = "$MD5" ] || { say "md5 of the uploaded file is not $MD5: stop"; exit 1; }
if [ "$ENV" = demo ] || [ "$ENV" = production ]; then
  [ "$(md5sum $STG 2>/dev/null | cut -d' ' -f1)" = "$MD5" ] || { say "this build is not what staging runs: deploy it to staging and check it first. BLOCKED"; exit 1; }
fi
node --check "$F" || { say "syntax check FAILED: stop"; exit 1; }
LIVE=$(md5sum $D/app/worker.js | cut -d' ' -f1)
[ "$LIVE" = "$MD5" ] && { say "$ENV already runs this build: nothing to do"; echo DEPLOY-DONE; exit 0; }
# the database must be there and healthy before anything is installed
if [ ! -s "$DB" ] || [ "$(sqlite3 $DB 'pragma integrity_check' 2>&1)" != ok ]; then
  say "database missing, empty or damaged: nothing installed. BLOCKED"; exit 1; fi
NEED=$(( $(stat -c %s $DB) * 2 / 1024 + 102400 )); FREE=$(df -Pk $D/backups | awk 'NR==2{print $4}')
[ "$FREE" -gt "$NEED" ] || { say "not enough free disk space for the backup: stop"; exit 1; }
Q="select 'plans', count(*), coalesce(sum(total),0) from plans union all select 'pays', count(*), coalesce(sum(amount),0) from pays union all select 'exp', count(*), coalesce(sum(amount),0) from exp union all select 'refunds', count(*), coalesce(sum(amount),0) from refunds union all select 'appts', count(*), 0 from appts union all select 'tasks', count(*), 0 from tasks"
M1="$(sqlite3 $DB "$Q" | tr '\n' ' ')"; note "before: $M1"
BDB=$D/backups/before-$VER-$TS.db; BW=$D/backups/worker.before-$VER-$TS.js
echo ".backup $BDB" | sqlite3 $DB
[ "$(sqlite3 $BDB 'pragma integrity_check' 2>&1)" = ok ] || { say "database backup did not check out: stop (nothing installed)"; exit 1; }
cp $D/app/worker.js $BW; chown clinic:clinic $BDB $BW; chmod 640 $BDB $BW
echo "$TS $ENV $VER $MD5 (was $LIVE) backup $TS" >> $D/backups/deploy.log
say "backup OK ($TS)"
restore_code() { install -m 644 -o clinic -g clinic $BW $D/app/worker.js; systemctl restart clinic@$K; sleep 2; }
systemctl stop clinic@$K
install -m 644 -o clinic -g clinic "$F" $D/app/worker.js
systemctl start clinic@$K; sleep 3
PORT=$(grep '^PORT=' /etc/clinics/$K.env | cut -d= -f2)
ok=1
[ "$(systemctl is-active clinic@$K)" = active ] || ok=0
curl -s -o /dev/null --max-time 10 http://127.0.0.1:$PORT/ || ok=0
[ "$(md5sum $D/app/worker.js | cut -d' ' -f1)" = "$MD5" ] || ok=0
ERR=$(journalctl -u clinic@$K --since "$(date -d "-20 sec" '+%F %T')" -p err --no-pager -q 2>/dev/null | wc -l); note "service log errors: $ERR"
[ "$ERR" = 0 ] || ok=0
if [ ! -s "$DB" ]; then   # the database vanished or was emptied after the start: keep what is there, block the service
  systemctl stop clinic@$K; [ -e "$DB" ] && cp "$DB" $D/backups/rescue-after-$VER-$TS.db
  restore_code; systemctl stop clinic@$K
  say "database missing/empty after install: code rolled back, service STOPPED, backup $BDB. BLOCKED"; echo "$TS $ENV $VER BLOCKED db missing" >> $D/backups/deploy.log; exit 1
fi
if [ $ok = 0 ]; then
  restore_code; say "NOT HEALTHY: rolled back to the previous code (service $(systemctl is-active clinic@$K)). FAILED"
  echo "$TS $ENV $VER FAILED health" >> $D/backups/deploy.log; exit 1
fi
M2="$(sqlite3 $DB "$Q" | tr '\n' ' ')"; note "after:  $M2"
if [ "$M1" != "$M2" ]; then
  systemctl stop clinic@$K
  echo ".backup $D/backups/rescue-after-$VER-$TS.db" | sqlite3 $DB
  echo ".restore $BDB" | sqlite3 $DB; chown clinic:clinic $DB $D/backups/*$TS*
  restore_code
  say "MONEY DIFFERS: code AND database rolled back (service $(systemctl is-active clinic@$K)); rescue copy kept. BLOCKED"
  echo "$TS $ENV $VER BLOCKED money differs" >> $D/backups/deploy.log; exit 1
fi
say "MONEY SAME"
echo "$TS $ENV $VER OK" >> $D/backups/deploy.log
rm -f "$F"
# keep the last 10 backups of THIS instance (db + worker of the same stamp)
ls -1 $D/backups/ | sed -nE 's/^before-.*-([0-9]{8}-[0-9]{6})\.db$/\1/p' | sort -u | head -n -10 | while read t; do
  rm -f $D/backups/before-*-$t.db $D/backups/worker.before-*-$t.js; done
say "health OK, live md5 $MD5, rollback stamp $TS"
echo DEPLOY-DONE
