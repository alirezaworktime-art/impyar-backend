#!/bin/bash
# preflight.sh <dev|staging|demo|production> [md5]   checks everything a deploy needs and CHANGES NOTHING on the running system.
# Public log: one line per check, OK or FAIL; numbers in $R/preflight-<ts>.private. Exit 1 if any check fails.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
ENV=${1:-}; MD5=${2:-}
env_map "$ENV" || { echo "usage: preflight.sh dev|staging|demo|production [md5]"; exit 2; }
[ -z "$MD5" ] || [[ "$MD5" =~ ^[0-9a-f]{32}$ ]] || { echo "bad md5"; exit 2; }
echo "== preflight $ENV ($(date '+%F %T')) — nothing is changed"
if ! marked "$ENV"; then echo "FAIL  instance marked '$ENV' (dev/staging: run the rename first; demo/production: not set up yet)"; echo "PREFLIGHT FAILED"; exit 1; fi
umask 077; PRIV=$R/preflight-$(date +%Y%m%d-%H%M%S).private; : > $PRIV
p() { printf '%s\n' "$*" >> $PRIV; }
BAD=0; ck() { local name=$1; shift; if "$@" >>$PRIV 2>&1; then echo "OK    $name"; else echo "FAIL  $name"; BAD=1; fi; }
echo "OK    instance marked '$ENV'"
ck "tools: node, sqlite3, flock, curl, md5sum" bash -c "command -v node sqlite3 flock curl md5sum"
ck "no deploy running" flock -n $LOCK true
ck "service active, /health 200 ok" health
ck "not blocked by an earlier deploy" bash -c "[ ! -f '$BLK' ] && [ ! -f '$R/BLOCKED' ]"
ck "database present and has data (or a new clinic, recorded empty)" bash -c "[ -f '$DB' ] && n=\$(sqlite3 -readonly -cmd '.timeout 15000' '$DB' 'select count(*) from plans') && echo plans \$n && { [ \"\$n\" -gt 0 ] || [ \"\$(cat $R/last-plans 2>/dev/null)\" = 0 ]; }"
ck "database quick_check" bash -c "[ \"\$(sqlite3 -readonly -cmd '.timeout 15000' '$DB' 'pragma quick_check')\" = ok ]"
ck "free disk space for the deploy backup" bash -c "need=\$(( \$(stat -c %s '$DB') + \$(stat -c %s '$DB-wal' 2>/dev/null || echo 0) )); av=\$(df --output=avail -B1 '$BK' | tail -1 | tr -d ' '); echo need \$need avail \$av; [ \$av -gt \$(( need*2 + ${MIN_FREE:-500000000} )) ]"
ck "running worker readable (rollback starting point)" test -s $APP/worker.js
p "running worker md5 $(md5sum $APP/worker.js 2>/dev/null | cut -d' ' -f1)"
if [ -n "$MD5" ] && { [ "$ENV" = demo ] || [ "$ENV" = production ] || [[ "$ENV" == imp-* ]]; }; then
  ck "staging runs this build" bash -c "[ \"\$(cat '$ROOT/opt/clinics/staging/deploy/ENV' 2>/dev/null)\" = staging ] && [ \"\$(md5sum '$ROOT/opt/clinics/staging/app/worker.js' | cut -d' ' -f1)\" = $MD5 ]"
fi
[ -f $R/last-deploy.env ] && echo "info  last deploy recorded (rollback possible)" || echo "info  no deploy recorded yet (the first deploy records the rollback point)"
[ $BAD = 0 ] && { echo "PREFLIGHT OK — ready to deploy"; exit 0; } || { echo "PREFLIGHT FAILED — do not deploy (details on the server)"; exit 1; }
