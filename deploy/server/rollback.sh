#!/bin/bash
# rollback.sh <dev|staging|demo> <code|all> [stamp]   (Run-workflow button; only on the owner's word)
#   code: the worker from before the last successful deploy (or the given stamp). The database is not touched.
#   all : the same AND the database from just before that deploy. Entries made since are removed from the live DB:
#         a safety copy of the current DB is made first (rescue-before-rollback-<now>.db).
set -uo pipefail
ENV=${1:-}; WHAT=${2:-}; ST=${3:-}
case "$ENV" in dev) K=dev;; staging) K=staging;; demo) K=demo;; *) echo "usage: rollback.sh dev|staging|demo code|all [stamp]"; exit 1;; esac
case "$WHAT" in code|all) ;; *) echo "usage: rollback.sh $ENV code|all [stamp]"; exit 1;; esac
D=/opt/clinics/$K; DB=$D/data/clinic.db; NOW=$(date +%Y%m%d-%H%M%S)
exec 9>/run/impyar-deploy-$K.lock; flock -w 600 9 || { echo "a deploy of $K is running: stop"; exit 1; }
[ -n "$ST" ] || ST=$(grep ' OK$' $D/backups/deploy.log | tail -1 | cut -d' ' -f1)
BW=$(ls $D/backups/worker.before-*-$ST.js 2>/dev/null | head -1); BDB=$(ls $D/backups/before-*-$ST.db 2>/dev/null | head -1)
[ -n "$ST" ] && [ -s "$BW" ] || { echo "no backup to roll back to: stop (nothing changed)"; exit 1; }
if [ "$WHAT" = all ]; then
  [ -s "$BDB" ] && [ "$(sqlite3 $BDB 'pragma integrity_check')" = ok ] || { echo "database backup $ST missing or damaged: stop (nothing changed)"; exit 1; }
fi
cp $D/app/worker.js $D/backups/worker.rescue-before-rollback-$NOW.js
systemctl stop clinic@$K
if [ "$WHAT" = all ]; then
  echo ".backup $D/backups/rescue-before-rollback-$NOW.db" | sqlite3 $DB
  echo ".restore $BDB" | sqlite3 $DB; chown clinic:clinic $DB
fi
install -m 644 -o clinic -g clinic $BW $D/app/worker.js; chown clinic:clinic $D/backups/*$NOW*
systemctl start clinic@$K; sleep 3
echo "$NOW $ENV ROLLBACK-$WHAT to $ST" >> $D/backups/deploy.log
echo "rolled back $WHAT to the state before deploy $ST; service: $(systemctl is-active clinic@$K); safety copies: *rescue-before-rollback-$NOW*"
[ "$(systemctl is-active clinic@$K)" = active ] && echo ROLLBACK-DONE || { echo "service not active after rollback: FAILED"; exit 1; }
