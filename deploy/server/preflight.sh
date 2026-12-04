#!/bin/bash
# preflight.sh <dev|staging|demo> [md5]   checks everything a deploy needs; changes NOTHING. Prints OK / FAILED lines only.
set -uo pipefail
ENV=${1:-}; MD5=${2:-}
case "$ENV" in dev) K=dev;; staging) K=staging;; demo) K=demo;; *) echo "usage: preflight.sh dev|staging|demo [md5]"; exit 1;; esac
D=/opt/clinics/$K; DB=$D/data/clinic.db; bad=0
chk() { if eval "$2" >/dev/null 2>&1; then echo "OK      $1"; else echo "FAILED  $1"; bad=1; fi; }
chk "instance $K set up" "[ -d $D/app ] && [ -f /etc/clinics/$K.env ]"
chk "service clinic@$K active" "[ \"\$(systemctl is-active clinic@$K)\" = active ]"
chk "answers locally" "curl -s -o /dev/null --max-time 10 http://127.0.0.1:\$(grep '^PORT=' /etc/clinics/$K.env | cut -d= -f2)/"
chk "database present and healthy" "[ -s $DB ] && [ \"\$(sqlite3 $DB 'pragma integrity_check')\" = ok ]"
chk "free space for a backup" "[ \$(df -Pk $D/backups | awk 'NR==2{print \$4}') -gt \$(( \$(stat -c %s $DB) * 2 / 1024 + 102400 )) ]"
chk "no deploy running" "flock -n /run/impyar-deploy-$K.lock true"
chk "sqlite3, node, flock" "command -v sqlite3 && command -v node && command -v flock"
if [ -n "$MD5" ] && { [ "$ENV" = demo ]; }; then chk "staging runs this build" "[ \"\$(md5sum /opt/clinics/staging/app/worker.js | cut -d' ' -f1)\" = $MD5 ]"; fi
[ $bad = 0 ] && echo PREFLIGHT-OK || { echo PREFLIGHT-FAILED; exit 1; }
