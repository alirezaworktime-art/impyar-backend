#!/bin/bash
# One-time (owner's yes): create the IMPYar production instance for the root domain impyar.ir (+ www.impyar.ir).
# Owner, 2026-12-04: production is made after the landing site moved to landing.impyar.ir; its first database is a COPY of
# staging (staging keeps running and is only read: an online sqlite backup, never written).
#   instance production: /opt/clinics/production, service clinic@production, port $PORT (default 8809), marker deploy/ENV
#   worker: the file staging runs now (so the deploy's "demo / production = the md5 staging runs" holds from the start)
#   env: staging's env file with this instance's paths and port (its other settings are staging's: the owner sets
#        production's own keys afterwards — never printed here)
#   nginx: a new own file clinic-production for impyar.ir + www.impyar.ir with the SAME certificate lines the root site uses
#        now (shared impyar.ir certificate: not re-issued, not changed); the root site's link (impyar-root, today the
#        "coming soon" page) is disabled — its file stays in sites-available and a backup is kept. No other site is touched.
# Each step checks; any doubt → stop; a failure after the start undoes everything (folder kept aside, never deleted).
# Safe to run again: a production instance already marked, healthy and served is reported and left as it is.
# usage: setup-production.sh check [port]   (changes nothing)   |   setup-production.sh run [port]
set -uo pipefail
. "$(dirname "$0")/lib.sh"
MODE=${1:-check}; PORT=${2:-8809}; TS=$(date +%Y%m%d-%H%M%S); NG=$ROOT/etc/nginx
[[ "$PORT" =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65535 ] || { echo "usage: setup-production.sh check|run [port]"; exit 2; }
case "$MODE" in check|run) ;; *) echo "usage: setup-production.sh check|run [port]"; exit 2;; esac
umask 077; mkdir -p $ROOT/root; PRIV=$ROOT/root/impyar-setup-production-$TS.private; : > $PRIV
p() { printf '%s\n' "$*" >> $PRIV; }
fail() { echo "STOP: $*"; p "STOP: $*"; exit 1; }
OLD=impyar-root; NEW=clinic-production                 # nginx files: the root site today / the production site
names() { grep -hoE '^[[:space:]]*server_name[^;]*;' "$1" | sed -E 's/^[[:space:]]*server_name//; s/;//' | tr -s '[:space:]' '\n' | grep -v '^$' | sort -u; }

env_map staging; SD=$D; SDB=$DB; SENVF=$ENVF; SAPP=$APP; SSVC=$SVC; SLOCK=$LOCK; SR=$R
SOK=0; marked staging && SOK=1                  # marked() reads the variables of the last env_map: check staging now
env_map production
echo "== setup production ($MODE) $(date '+%F %T'), port $PORT"

# ---- already done?
if marked production && [ -L $NG/sites-enabled/$NEW ] && health; then
  echo "OK  production already set up (marked, healthy, served by $NEW): nothing to do"; exit 0
fi
# ---- checks (change nothing)
[ ! -e $D ] && [ ! -e $ENVF ] || fail "production already partly exists ($D or its env file): look first, nothing changed"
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
grep -qs "127.0.0.1:$PORT[;/ ]" $NG/sites-available/* && fail "port $PORT is already used in an nginx file"
[ "$(curl -s -o /dev/null -m 3 -w '%{http_code}' http://127.0.0.1:$PORT/ 2>/dev/null)" = 000 ] || fail "something already answers on port $PORT"
[ -f $NG/sites-available/$OLD ] || fail "nginx file $OLD (the root site) missing"
[ -L $NG/sites-enabled/$OLD ] && [ $NG/sites-enabled/$OLD -ef $NG/sites-available/$OLD ] || fail "$OLD is not enabled as a link to sites-available/$OLD: look first"
[ ! -e $NG/sites-available/$NEW ] || fail "nginx file $NEW already exists: look first"
ON=$(names $NG/sites-available/$OLD | tr '\n' ' ')
for n in $ON; do case "$n" in impyar.ir|www.impyar.ir) ;; *) fail "$OLD also serves '$n' (not only impyar.ir / www): it is not ours to disable";; esac; done
names $NG/sites-available/$OLD | grep -qx impyar.ir || fail "$OLD does not serve impyar.ir"
CERT=$(grep -hE '^[[:space:]]*ssl_certificate[[:space:]]' $NG/sites-available/$OLD | head -1 | sed -E 's/^[[:space:]]*ssl_certificate[[:space:]]+//; s/;.*//')
KEY=$(grep -hE '^[[:space:]]*ssl_certificate_key[[:space:]]' $NG/sites-available/$OLD | head -1 | sed -E 's/^[[:space:]]*ssl_certificate_key[[:space:]]+//; s/;.*//')
[ -n "$CERT" ] && [ -n "$KEY" ] || fail "$OLD has no https certificate lines to reuse"
[ -f "$ROOT$CERT" ] && [ -f "$ROOT$KEY" ] || fail "certificate files named in $OLD are not there"
OPT=$(grep -hE '^[[:space:]]*include[[:space:]]+[^;]*options-ssl-nginx.conf' $NG/sites-available/$OLD | head -1 | sed -E 's/^[[:space:]]*//')
DH=$(grep -hE '^[[:space:]]*ssl_dhparam[[:space:]]' $NG/sites-available/$OLD | head -1 | sed -E 's/^[[:space:]]*//')
for n in impyar.ir www.impyar.ir; do grep -lsE "^[[:space:]]*server_name[^;]*[[:space:]]$n[;[:space:]]" $NG/sites-enabled/* $NG/conf.d/*.conf | grep -v "/$OLD\$" | grep -q . && fail "another enabled nginx file also serves $n: look first"; done   # the names the new file will claim
nginx -t 2>>$PRIV || fail "nginx config is not valid before we start"
NEED=$(( $(stat -c %s $SDB) * 3 + ${MIN_FREE:-500000000} )); AV=$(df --output=avail -B1 $ROOT/opt/clinics | tail -1 | tr -d ' ')
[ "$AV" -gt "$NEED" ] || fail "not enough free disk space"
echo "OK  staging running, database ok, worker $SMD5; port $PORT free; $OLD serves: $ON; certificate reused: $(basename $(dirname $CERT))"
[ "$MODE" = run ] || { echo "CHECK OK (nothing changed). Run with: run $PORT"; exit 0; }

# ---- run
trap '' TERM HUP INT
mkdir -p $ROOT/run; exec 7>$SLOCK 8>$LOCK
flock -w 600 7 && flock -w 600 8 || fail "a deploy of staging or production is running: try again later"
staging_ok                                         # again, now that no staging deploy can run
SAFE=$ROOT/root/impyar-setup-production-$TS; mkdir -p $SAFE
cp -p $NG/sites-available/$OLD $SAFE/$OLD.bak; ls -l $NG/sites-enabled > $SAFE/sites-enabled.before 2>&1
undo() { # $1 = reason. Nothing is deleted: the new folder is kept aside.
  systemctl stop $SVC >/dev/null 2>&1; systemctl disable $SVC >/dev/null 2>&1
  [ -e $D ] && mv $D $SAFE/production-folder.failed
  [ -f $ENVF ] && mv $ENVF $SAFE/production.env.failed
  rm -f $NG/sites-enabled/$NEW; [ -f $NG/sites-available/$NEW ] && mv $NG/sites-available/$NEW $SAFE/$NEW.failed
  [ -e $NG/sites-enabled/$OLD ] || ln -s $NG/sites-available/$OLD $NG/sites-enabled/$OLD
  nginx -t 2>>$PRIV && systemctl reload nginx
  fail "$1 — undone: production removed (kept aside in $SAFE), root site $OLD served as before"; }

# 1. folder, database copy (online backup of staging: staging keeps running), worker, env, marker
install -d -o $RUN_USER -g $RUN_USER -m 750 $D $D/app $D/data $D/backups
install -d -m 700 $R
BDB=$D/backups/from-staging-$TS.db
sqlite3 -cmd ".timeout 15000" $SDB ".backup '$BDB'" 2>>$PRIV || undo "copy of the staging database failed"
sqlite3 $BDB "pragma journal_mode=delete" >/dev/null 2>>$PRIV || true
[ "$(q $BDB 'pragma quick_check' 2>&1)" = ok ] || undo "copy of the staging database does not pass quick_check"
# other files of staging's data folder (if any), never the live database files
for f in $SD/data/* $SD/data/.[!.]*; do [ -e "$f" ] || continue; case "$(basename "$f")" in clinic.db|clinic.db-wal|clinic.db-shm|clinic.db-journal) continue;; esac
  cp -a "$f" $D/data/ 2>>$PRIV || undo "copy of staging's data files failed"; done
cp $BDB $DB && chmod 640 $DB || undo "could not place the database"
# the whole app folder of staging (worker.js AND the runner the service starts, e.g. server.mjs)
cp -a $SAPP/. $APP/ 2>>$PRIV || undo "could not copy staging's app folder"
[ "$(md5sum $APP/worker.js 2>/dev/null | cut -d' ' -f1)" = "$SMD5" ] || undo "could not place the worker"
chown -R $RUN_USER:$RUN_USER $D/app $D/data $D/backups 2>>$PRIV || true
sed "s#/opt/clinics/staging/#/opt/clinics/production/#g; s#/opt/clinics/staging\$#/opt/clinics/production#; s#^PORT=.*#PORT=$PORT#" $SENVF > $ENVF; chmod 600 $ENVF
[ "$(port)" = "$PORT" ] && ! grep -q '/opt/clinics/staging' $ENVF || undo "env file of production not right"
printf '%s\n' production > $R/ENV
# 2. start
systemctl enable $SVC >/dev/null 2>&1; restart
health || undo "clinic@production did not come up healthy"
[ "$(md5sum $APP/worker.js | cut -d' ' -f1)" = "$SMD5" ] || undo "worker md5 is not staging's"
SNAP=$D/backups/check-$TS.db; sqlite3 -cmd ".timeout 15000" $DB ".backup '$SNAP'" 2>>$PRIV || undo "snapshot for the data check failed"
data_check $BDB $SNAP; rm -f $SNAP
[ -z "$BAD" ] || undo "data of production is not the copy of staging ($BAD)"
echo "OK  clinic@production active, /health ok, worker = staging's, data = the copy of staging"
# 3. nginx: own file, same certificate lines; then the root site's link off
cat > $NG/sites-available/$NEW <<N
# IMPYar production (impyar.ir) — written by setup-production.sh $TS. Certificate: the shared impyar.ir one (not changed here).
server {
  listen 80;
  listen [::]:80;
  server_name impyar.ir www.impyar.ir;
  return 301 https://impyar.ir\$request_uri;
}
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  server_name www.impyar.ir;
  ssl_certificate $CERT;
  ssl_certificate_key $KEY;
${OPT:+  $OPT}
${DH:+  $DH}
  return 301 https://impyar.ir\$request_uri;
}
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  server_name impyar.ir;
  ssl_certificate $CERT;
  ssl_certificate_key $KEY;
${OPT:+  $OPT}
${DH:+  $DH}
  client_max_body_size 25m;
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
S1=$(md5sum $ROOT/etc/letsencrypt/renewal/impyar.ir.conf 2>/dev/null | cut -d' ' -f1)
rm -f $NG/sites-enabled/$OLD; ln -s $NG/sites-available/$NEW $NG/sites-enabled/$NEW
nginx -t 2>>$PRIV || undo "nginx test failed with $NEW"
systemctl reload nginx
# impyar.ir through nginx must now reach production (not the old page); SKIP_NGINX_CHECK=1 only in tests/deploy (no nginx there)
if [ "${SKIP_NGINX_CHECK:-0}" != 1 ]; then OKN=0
  for i in $(seq 1 15); do case "$(curl -s -m 10 --resolve impyar.ir:443:127.0.0.1 https://impyar.ir/health 2>/dev/null)" in *'"ok":true'*) OKN=1; break;; esac; sleep 1; done
  [ $OKN = 1 ] || undo "https://impyar.ir/health through nginx does not reach production"
  echo "OK  https://impyar.ir/health through nginx → production"; fi
S2=$(md5sum $ROOT/etc/letsencrypt/renewal/impyar.ir.conf 2>/dev/null | cut -d' ' -f1); [ "$S1" = "$S2" ] && echo "shared certificate config untouched" || echo "WARN shared certificate config changed: look now"
# 4. records for the deploy scripts
printf '%s\n' "$SMD5" > $R/deployed.md5; cp $SR/deployed.built $R/deployed.built 2>/dev/null || true
q $DB "select count(*) from plans" > $R/last-plans 2>/dev/null || true
printf '%s\n' "$TS setup production from staging (worker $SMD5, database copy from-staging-$TS.db, port $PORT)" >> $R/deploy.log
for h in impyar.ir www.impyar.ir landing.impyar.ir staging.impyar.ir dev.impyar.ir; do curl -s -o /dev/null -m 15 -w "$h → %{http_code}\n" https://$h/; done
echo "backups: $SAFE (nginx $OLD, sites-enabled list), database copy $BDB"
echo "next (owner): production's own keys in /etc/clinics/production.env (they are staging's now); GitHub environment 'production' with ENABLED=yes"
echo SETUP-PRODUCTION-DONE
