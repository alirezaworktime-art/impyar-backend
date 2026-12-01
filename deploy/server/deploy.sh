#!/bin/bash
# deploy.sh <staging|production> <version> <md5>     the file is /tmp/up/worker-demo-<version>.mjs
# Rule: production only takes the exact file (same md5) that is running on staging right now.
# Every deploy: check md5 + syntax → back up the database and the running worker → install → restart → compare the money before and after.
set -e
ENV=$1; VER=$2; MD5=$3; U=/root/impyar-up; F=$U/worker-demo-$VER.mjs   # sec: private root-only upload dir (was /tmp/up)
case "$ENV" in staging) K=demostg; URL=https://staging.impyar.ir;; production) K=demo; URL=https://test.impyar.ir;; *) echo "usage: deploy.sh staging|production version md5"; exit 1;; esac
D=/opt/clinics/$K; DB=$D/data/clinic.db; TS=$(date +%Y%m%d-%H%M%S)
[ -f "$F" ] || { echo "no file $F"; exit 1; }
[ "$(md5sum $F | cut -d' ' -f1)" = "$MD5" ] || { echo "md5 of the uploaded file is not $MD5, stop"; exit 1; }
if [ "$ENV" = production ]; then
  [ "$(md5sum /opt/clinics/demostg/app/worker.js | cut -d' ' -f1)" = "$MD5" ] || { echo "this file is not what staging is running: deploy it to staging and have it approved first, stop"; exit 1; }
fi
node --check $F
LIVE=$(md5sum $D/app/worker.js | cut -d' ' -f1); [ "$LIVE" = "$MD5" ] && { echo "$ENV already runs $VER ($MD5)"; rm -f $F; exit 0; }
Q="select 'plans', count(*), coalesce(sum(total),0) from plans union all select 'pays', count(*), coalesce(sum(amount),0) from pays union all select 'exp', count(*), coalesce(sum(amount),0) from exp union all select 'refunds', count(*), coalesce(sum(amount),0) from refunds union all select 'appts', count(*), 0 from appts union all select 'tasks', count(*), 0 from tasks"
M1="$(sqlite3 $DB "$Q" | tr '\n' ' ')"
echo ".backup $D/backups/before-$VER-$TS.db" | sqlite3 $DB
cp --update=none $D/app/worker.js $D/backups/worker.before-$VER-$TS.js; chown clinic:clinic $D/backups/*$TS*
echo "$TS $ENV $VER $MD5 (was $LIVE)" >> $D/backups/deploy.log
systemctl stop clinic@$K
install -m 644 -o clinic -g clinic $F $D/app/worker.js
[ "$ENV" = production ] && rm -f $F
systemctl start clinic@$K; sleep 3; ST=$(systemctl is-active clinic@$K); echo "service clinic@$K: $ST"
if [ "$ST" != active ] || ! curl -s -o /dev/null --max-time 10 http://127.0.0.1:$(grep '^PORT=' /etc/clinics/$K.env | cut -d= -f2)/; then
  echo "NOT HEALTHY → rolling back to the previous worker"; install -m 644 -o clinic -g clinic $D/backups/worker.before-$VER-$TS.js $D/app/worker.js; systemctl restart clinic@$K; sleep 2; echo "rolled back, service: $(systemctl is-active clinic@$K)"; exit 1
fi
M2="$(sqlite3 $DB "$Q" | tr '\n' ' ')"; echo "before: $M1"; echo "after:  $M2"; 
if [ "$M1" != "$M2" ]; then   # hot co: data check fails -> automatic rollback of code AND database, then BLOCK (nothing is lost: the new state is kept as a rescue copy)
  echo "MONEY DIFFERS -> BLOCKED: rolling back code and database"
  systemctl stop clinic@$K
  echo ".backup $D/backups/rescue-after-$VER-$TS.db" | sqlite3 $DB
  echo ".restore $D/backups/before-$VER-$TS.db" | sqlite3 $DB
  install -m 644 -o clinic -g clinic $D/backups/worker.before-$VER-$TS.js $D/app/worker.js; chown clinic:clinic $DB $D/backups/*$TS*
  systemctl start clinic@$K; sleep 2
  echo "rolled back, service: $(systemctl is-active clinic@$K); money now: $(sqlite3 $DB "$Q" | tr '\n' ' ')"
  echo "rescue copy of the blocked state: $D/backups/rescue-after-$VER-$TS.db"; echo "$TS $ENV $VER BLOCKED money differs" >> $D/backups/deploy.log; exit 1
fi
echo "MONEY SAME"
echo "live md5: $(md5sum $D/app/worker.js | cut -d' ' -f1)"
curl -s -o /dev/null -w "$URL → %{http_code}\n" --max-time 10 $URL/ || true
echo "rollback file: $D/backups/worker.before-$VER-$TS.js · database copy: $D/backups/before-$VER-$TS.db"
echo DEPLOY-DONE
