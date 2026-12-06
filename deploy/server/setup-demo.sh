#!/bin/bash
# One-time (owner's yes): create the IMPYar demo instance for demo.impyar.ir. Same shape as setup-production.sh.
# Its first database is a COPY of staging (staging keeps running and is only read: an online sqlite backup, never written).
# staging itself started as a copy of the old demo database (same sample accounts and data), so demo gets them back.
#   instance demo: /opt/clinics/demo, service clinic@demo, port $PORT (default 8808), marker deploy/ENV
#   worker: the whole app folder staging runs now (so the deploy's "demo = the md5 staging runs" holds from the start)
#   env: staging's env file with this instance's paths and port (its other settings are staging's; never printed here)
#   nginx: a new own file clinic-demo for demo.impyar.ir only (noindex), with the certificate lines of the shared impyar.ir
#        certificate (it covers demo.impyar.ir; checked with openssl; not re-issued, not changed).
#        impyar.ir / www.impyar.ir are NOT touched: the root site file (impyar-root) keeps serving them. If impyar-root, while
#        enabled, also lists demo.impyar.ir, only that one name is taken out of its server_name lines (backup kept; its other
#        names are checked to be exactly the same after). An old, NOT enabled clinic-demo file (it pointed to the old demo
#        port) is moved aside into the backup folder, never deleted.
# Each step checks; any doubt → stop; a failure after the start undoes everything (folder kept aside, never deleted).
# Safe to run again: a demo instance already marked, healthy and served is reported and left as it is.
# usage: setup-demo.sh check [port]   (changes nothing)   |   setup-demo.sh run [port]
set -uo pipefail
. "$(dirname "$0")/lib.sh"
MODE=${1:-check}; PORT=${2:-8808}; TS=$(date +%Y%m%d-%H%M%S); NG=$ROOT/etc/nginx; HN=demo.impyar.ir
[[ "$PORT" =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65535 ] || { echo "usage: setup-demo.sh check|run [port]"; exit 2; }
case "$MODE" in check|run) ;; *) echo "usage: setup-demo.sh check|run [port]"; exit 2;; esac
umask 077; mkdir -p $ROOT/root; PRIV=$ROOT/root/impyar-setup-demo-$TS.private; : > $PRIV
p() { printf '%s\n' "$*" >> $PRIV; }
fail() { echo "STOP: $*"; p "STOP: $*"; exit 1; }
ROOTF=impyar-root; NEW=clinic-demo                     # nginx files: the root site (impyar.ir, www) / the demo site
names() { grep -hoE '^[[:space:]]*server_name[^;]*;' "$1" | sed -E 's/^[[:space:]]*server_name//; s/;//' | tr -s '[:space:]' '\n' | grep -v '^$' | sort -u; }
serves() { grep -qsE "^[[:space:]]*server_name[^;]*[[:space:]]$2[;[:space:]]" "$1"; }   # file $1 names host $2

env_map staging; SD=$D; SDB=$DB; SENVF=$ENVF; SAPP=$APP; SSVC=$SVC; SLOCK=$LOCK; SR=$R
SOK=0; marked staging && SOK=1                  # marked() reads the variables of the last env_map: check staging now
env_map demo
echo "== setup demo ($MODE) $(date '+%F %T'), port $PORT"

# ---- already done?
if marked demo && [ -L $NG/sites-enabled/$NEW ] && [ $NG/sites-enabled/$NEW -ef $NG/sites-available/$NEW ] && grep -qs "setup-demo.sh" $NG/sites-available/$NEW && health; then
  echo "OK  demo already set up (marked, healthy, served by $NEW): nothing to do"; exit 0
fi
# ---- checks (change nothing)
[ ! -e $D ] && [ ! -e $ENVF ] || fail "demo already partly exists ($D or its env file): look first, nothing changed"
[ "$(systemctl is-active $SVC 2>/dev/null)" = active ] && fail "$SVC is running without a demo instance: look first"
[ $SOK = 1 ] || fail "staging instance is not there / not marked"
staging_ok() { # run before, and again once the deploy locks are held (a staging deploy may have run in between)
  [ "$(systemctl is-active $SSVC)" = active ] || fail "clinic@staging is not running"
  [ -f $SR/BLOCKED ] && fail "staging is BLOCKED by a deploy: look first"
  [ -f $SR/attempt.env ] && fail "a staging deploy did not finish (attempt.env): look first"
  [ "$(q $SDB 'pragma quick_check' 2>&1)" = ok ] || fail "staging database does not pass quick_check"
  SPL=$(q $SDB "select count(*) from plans" 2>>$PRIV) || fail "staging database cannot be read"
  p "staging plans: $SPL"
  SMD5=$(md5sum $SAPP/worker.js | cut -d' ' -f1)
  [ -n "$(cat $SR/deployed.md5 2>/dev/null)" ] && [ "$(cat $SR/deployed.md5)" != "$SMD5" ] && fail "staging runs a file its last deploy did not record (deployed.md5): look first"
  return 0; }
staging_ok
grep -qx "PORT=$PORT" $ROOT/etc/clinics/*.env 2>/dev/null && fail "port $PORT is already used by another instance"
grep -qs "127.0.0.1:$PORT[;/ ]" $NG/sites-enabled/* && fail "port $PORT is already used in an enabled nginx file"
[ "$(curl -s -o /dev/null -m 3 -w '%{http_code}' http://127.0.0.1:$PORT/ 2>/dev/null)" = 000 ] || fail "something already answers on port $PORT"
# the old clinic-demo file: only if it is NOT enabled (then it is moved aside); an enabled one = look first
OLDDEMO=0
if [ -e $NG/sites-available/$NEW ] || [ -e $NG/sites-enabled/$NEW ] || [ -L $NG/sites-enabled/$NEW ]; then
  [ -e $NG/sites-enabled/$NEW ] || [ -L $NG/sites-enabled/$NEW ] && fail "nginx file $NEW is already enabled: look first"
  OLDDEMO=1; p "old $NEW (not enabled) names: $(names $NG/sites-available/$NEW | tr '\n' ' ')"
fi
# the root site file: its certificate lines are reused; if enabled and it names demo.impyar.ir, only that name comes out
[ -f $NG/sites-available/$ROOTF ] || fail "nginx file $ROOTF (the root site, with the shared certificate lines) missing"
ROOTON=0; [ -L $NG/sites-enabled/$ROOTF ] && [ $NG/sites-enabled/$ROOTF -ef $NG/sites-available/$ROOTF ] && ROOTON=1
[ -e $NG/sites-enabled/$ROOTF ] && [ $ROOTON = 0 ] && fail "$ROOTF is enabled but not as a link to sites-available/$ROOTF: look first"
RON=$(names $NG/sites-available/$ROOTF | tr '\n' ' ')
EDITROOT=0
if [ $ROOTON = 1 ] && serves $NG/sites-available/$ROOTF $HN; then
  EDITROOT=1
  # every server_name line naming demo must keep at least one other name
  grep -hE "^[[:space:]]*server_name[^;]*[[:space:]]$HN[;[:space:]]" $NG/sites-available/$ROOTF | sed -E 's/^[[:space:]]*server_name//; s/;.*//' | while read -r l; do
    [ -n "$(echo "$l" | tr -s ' ' '\n' | grep -v '^$' | grep -vx "$HN")" ] || exit 1; done || fail "$ROOTF has a server block for $HN alone: look first"
fi
for f in $NG/sites-enabled/* $NG/conf.d/*.conf; do [ -e "$f" ] || continue
  case "$f" in */sites-enabled/$ROOTF) continue;; esac
  serves "$f" $HN && fail "another enabled nginx file ($(basename $f)) also serves $HN: look first"; done
CERT=$(grep -hE '^[[:space:]]*ssl_certificate[[:space:]]' $NG/sites-available/$ROOTF | head -1 | sed -E 's/^[[:space:]]*ssl_certificate[[:space:]]+//; s/;.*//')
KEY=$(grep -hE '^[[:space:]]*ssl_certificate_key[[:space:]]' $NG/sites-available/$ROOTF | head -1 | sed -E 's/^[[:space:]]*ssl_certificate_key[[:space:]]+//; s/;.*//')
[ -n "$CERT" ] && [ -n "$KEY" ] || fail "$ROOTF has no https certificate lines to reuse"
[ -f "$ROOT$CERT" ] && [ -f "$ROOT$KEY" ] || fail "certificate files named in $ROOTF are not there"
openssl x509 -in "$ROOT$CERT" -noout -ext subjectAltName 2>>$PRIV | grep -qE "DNS:$HN(,|\$)" || fail "the shared certificate does not cover $HN"
openssl x509 -in "$ROOT$CERT" -noout -checkend 604800 >/dev/null 2>>$PRIV || fail "the shared certificate ends within 7 days: look first"
OPT=$(grep -hE '^[[:space:]]*include[[:space:]]+[^;]*options-ssl-nginx.conf' $NG/sites-available/$ROOTF | head -1 | sed -E 's/^[[:space:]]*//')
DH=$(grep -hE '^[[:space:]]*ssl_dhparam[[:space:]]' $NG/sites-available/$ROOTF | head -1 | sed -E 's/^[[:space:]]*//')
nginx -t 2>>$PRIV || fail "nginx config is not valid before we start"
NEED=$(( $(stat -c %s $SDB) * 3 + ${MIN_FREE:-500000000} )); AV=$(df --output=avail -B1 $ROOT/opt/clinics | tail -1 | tr -d ' ')
[ "$AV" -gt "$NEED" ] || fail "not enough free disk space"
code_of() { [ "${SKIP_NGINX_CHECK:-0}" = 1 ] && { echo skip; return; }; curl -s -o /dev/null -m 10 -w '%{http_code}' --resolve $1:443:127.0.0.1 https://$1/ 2>/dev/null; }
ROOTCODE=$(code_of impyar.ir); WWWCODE=$(code_of www.impyar.ir)
echo "OK  staging running, database ok, worker $SMD5; port $PORT free; certificate $(basename $(dirname $CERT)) covers $HN"
echo "    $ROOTF ($([ $ROOTON = 1 ] && echo enabled || echo not enabled)) serves: $RON; $([ $EDITROOT = 1 ] && echo "only '$HN' will be taken out of it" || echo "it is not changed")"
[ $OLDDEMO = 1 ] && echo "    old $NEW file (not enabled) will be moved aside to the backup folder"
[ "$MODE" = run ] || { echo "CHECK OK (nothing changed). Run with: run $PORT"; exit 0; }

# ---- run
trap '' TERM HUP INT
mkdir -p $ROOT/run; exec 7>$SLOCK 8>$LOCK
flock -w 600 7 && flock -w 600 8 || fail "a deploy of staging or demo is running: try again later"
staging_ok                                         # again, now that no staging deploy can run
SAFE=$ROOT/root/impyar-setup-demo-$TS; mkdir -p $SAFE; WROTE=0   # WROTE=1 once our own clinic-demo is written
cp -p $NG/sites-available/$ROOTF $SAFE/$ROOTF.bak; ls -l $NG/sites-enabled > $SAFE/sites-enabled.before 2>&1
undo() { # $1 = reason. Nothing is deleted: the new folder is kept aside.
  systemctl stop $SVC >/dev/null 2>&1; systemctl disable $SVC >/dev/null 2>&1
  [ -e $D ] && mv $D $SAFE/demo-folder.failed
  [ -f $ENVF ] && mv $ENVF $SAFE/demo.env.failed
  if [ $WROTE = 1 ]; then rm -f $NG/sites-enabled/$NEW; [ -f $NG/sites-available/$NEW ] && mv $NG/sites-available/$NEW $SAFE/$NEW.failed; fi
  [ -f $SAFE/$NEW.old ] && [ ! -e $NG/sites-available/$NEW ] && mv $SAFE/$NEW.old $NG/sites-available/$NEW
  cmp -s $SAFE/$ROOTF.bak $NG/sites-available/$ROOTF || cp -p $SAFE/$ROOTF.bak $NG/sites-available/$ROOTF
  nginx -t 2>>$PRIV && systemctl reload nginx
  fail "$1 — undone: demo removed (kept aside in $SAFE), $ROOTF as before"; }

# 1. folder, database copy (online backup of staging: staging keeps running), worker, env, marker
install -d -o $RUN_USER -g $RUN_USER -m 750 $D $D/app $D/data $D/backups
install -d -m 700 $R
BDB=$D/backups/from-staging-$TS.db
sqlite3 -cmd ".timeout 15000" $SDB ".backup '$BDB'" 2>>$PRIV || undo "copy of the staging database failed"
sqlite3 $BDB "pragma journal_mode=delete" >/dev/null 2>>$PRIV || true
[ "$(q $BDB 'pragma quick_check' 2>&1)" = ok ] || undo "copy of the staging database does not pass quick_check"
for f in $SD/data/* $SD/data/.[!.]*; do [ -e "$f" ] || continue; case "$(basename "$f")" in clinic.db|clinic.db-wal|clinic.db-shm|clinic.db-journal) continue;; esac
  cp -a "$f" $D/data/ 2>>$PRIV || undo "copy of staging's data files failed"; done
cp $BDB $DB && chmod 640 $DB || undo "could not place the database"
cp -a $SAPP/. $APP/ 2>>$PRIV || undo "could not copy staging's app folder"
[ "$(md5sum $APP/worker.js 2>/dev/null | cut -d' ' -f1)" = "$SMD5" ] || undo "could not place the worker"
chown -R $RUN_USER:$RUN_USER $D/app $D/data $D/backups 2>>$PRIV || true
sed "s#/opt/clinics/staging/#/opt/clinics/demo/#g; s#/opt/clinics/staging\$#/opt/clinics/demo#; s#^PORT=.*#PORT=$PORT#" $SENVF > $ENVF; chmod 600 $ENVF
[ "$(port)" = "$PORT" ] && ! grep -q '/opt/clinics/staging' $ENVF || undo "env file of demo not right"
printf '%s\n' demo > $R/ENV
# 2. start
systemctl enable $SVC >/dev/null 2>&1; restart
health || undo "clinic@demo did not come up healthy"
[ "$(md5sum $APP/worker.js | cut -d' ' -f1)" = "$SMD5" ] || undo "worker md5 is not staging's"
SNAP=$D/backups/check-$TS.db; sqlite3 -cmd ".timeout 15000" $DB ".backup '$SNAP'" 2>>$PRIV || undo "snapshot for the data check failed"
data_check $BDB $SNAP; rm -f $SNAP
[ -z "$BAD" ] || undo "data of demo is not the copy of staging ($BAD)"
echo "OK  clinic@demo active, /health ok, worker = staging's, data = the copy of staging"
# 3. nginx: own file for demo.impyar.ir; the old clinic-demo aside; demo's name out of impyar-root (only if it named it)
[ $OLDDEMO = 1 ] && { mv $NG/sites-available/$NEW $SAFE/$NEW.old || undo "could not move the old $NEW aside"; }
WROTE=1; cat > $NG/sites-available/$NEW <<N
# IMPYar demo ($HN) — written by setup-demo.sh $TS. Certificate: the shared impyar.ir one (not changed here).
server {
  listen 80;
  listen [::]:80;
  server_name $HN;
  return 301 https://$HN\$request_uri;
}
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  server_name $HN;
  ssl_certificate $CERT;
  ssl_certificate_key $KEY;
${OPT:+  $OPT}
${DH:+  $DH}
  client_max_body_size 25m;
  add_header X-Robots-Tag "noindex, nofollow" always;
  gzip on; gzip_types application/json application/javascript text/css image/svg+xml application/manifest+json; gzip_min_length 1024;
  location / {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header CF-Connecting-IP \$remote_addr;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 60s;
  }
}
N
if [ $EDITROOT = 1 ]; then
  # only on server_name lines: the token demo.impyar.ir goes, every other character of the file stays
  sed -E -i "/^[[:space:]]*server_name[[:space:]]/ { s/[[:space:]]$(echo $HN | sed 's/\./\\./g')([[:space:]]|;)/\1/g }" $NG/sites-available/$ROOTF || undo "could not edit $ROOTF"
  AFTER=$(names $NG/sites-available/$ROOTF | tr '\n' ' '); WANT=$(names $SAFE/$ROOTF.bak | grep -vx "$HN" | tr '\n' ' ')
  [ "$AFTER" = "$WANT" ] || undo "$ROOTF names after the edit are not the same minus $HN"
  serves $NG/sites-available/$ROOTF $HN && undo "$ROOTF still names $HN"
  [ "$(diff $SAFE/$ROOTF.bak $NG/sites-available/$ROOTF | grep -c '^[<>]')" -le "$(( $(grep -c "$HN" $SAFE/$ROOTF.bak) * 2 ))" ] || undo "$ROOTF changed in more lines than its $HN names"
  echo "OK  '$HN' taken out of $ROOTF (impyar.ir / www lines otherwise the same; backup $SAFE/$ROOTF.bak)"
fi
S1=$(md5sum $ROOT/etc/letsencrypt/renewal/impyar.ir.conf 2>/dev/null | cut -d' ' -f1)
ln -s $NG/sites-available/$NEW $NG/sites-enabled/$NEW
nginx -t 2>>$PRIV || undo "nginx test failed with $NEW"
systemctl reload nginx
# demo.impyar.ir through nginx must now reach demo; impyar.ir / www answer as before. SKIP_NGINX_CHECK=1 only in tests/deploy
if [ "${SKIP_NGINX_CHECK:-0}" != 1 ]; then OKN=0
  for i in $(seq 1 15); do case "$(curl -s -m 10 --resolve $HN:443:127.0.0.1 https://$HN/health 2>/dev/null)" in *'"ok":true'*) OKN=1; break;; esac; sleep 1; done
  [ $OKN = 1 ] || undo "https://$HN/health through nginx does not reach demo"
  echo "OK  https://$HN/health through nginx → demo"
  [ "$(code_of impyar.ir)" = "$ROOTCODE" ] && [ "$(code_of www.impyar.ir)" = "$WWWCODE" ] || undo "impyar.ir / www.impyar.ir do not answer as before"
  echo "OK  impyar.ir → $ROOTCODE, www.impyar.ir → $WWWCODE (as before)"; fi
S2=$(md5sum $ROOT/etc/letsencrypt/renewal/impyar.ir.conf 2>/dev/null | cut -d' ' -f1); [ "$S1" = "$S2" ] && echo "shared certificate config untouched" || echo "WARN shared certificate config changed: look now"
# 4. records for the deploy scripts
printf '%s\n' "$SMD5" > $R/deployed.md5; cp $SR/deployed.built $R/deployed.built 2>/dev/null || true
q $DB "select count(*) from plans" > $R/last-plans 2>/dev/null || true
printf '%s\n' "$TS setup demo from staging (worker $SMD5, database copy from-staging-$TS.db, port $PORT)" >> $R/deploy.log
for h in demo.impyar.ir impyar.ir landing.impyar.ir staging.impyar.ir dev.impyar.ir; do curl -s -o /dev/null -m 15 -w "$h → %{http_code}\n" https://$h/; done
echo "backups: $SAFE ($ROOTF, sites-enabled list$([ $OLDDEMO = 1 ] && echo ", old $NEW")), database copy $BDB"
echo "next (owner): GitHub environment 'demo' variable ENABLED=yes (then a push of staging to demo deploys it)"
echo SETUP-DEMO-DONE
