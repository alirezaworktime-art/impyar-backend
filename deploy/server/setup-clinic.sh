#!/bin/bash
# One-time (owner's yes): a NEW IMPYar instance for one clinic, on its own subdomain <name>.impyar.ir. Data never mixes with any
# other instance: own folder, own user-less EMPTY database (the app creates its tables and the default tariffs on start), own
# service, own port, own env file with its own secrets (generated here, never printed), own nginx file, own certificate.
#   instance imp-<name>: /opt/clinics/imp-<name>, service clinic@imp-<name>, env /etc/clinics/imp-<name>.env, marker deploy/ENV
#   code: the whole app folder production runs now (worker.js + the runner), so "same md5 as production/staging" holds from
#        the start and every later production deploy updates this instance too (deploy-production.sh)
#   passwords: NONE are set. Nobody can log in until the owner types them with the .bat (Desktop\Clinics\_tools); the code has
#        no built-in passwords (PW_HASH = {}), checked below: kv has no pw: key and there are no personal accounts.
#   nginx: own file clinic-imp-<name> for <name>.impyar.ir only (noindex). Its certificate: the one already on the server for
#        that name if it covers it for more than 7 days, else a new Let's Encrypt one (certbot certonly --nginx: no nginx file
#        is edited by certbot). Other sites: not touched. An OLD enabled nginx file that serves this name (an earlier clinic on
#        the same subdomain) stops the check; with 'takeover' (the owner's word) only its sites-enabled link is moved into the
#        backup folder: its sites-available file, its instance, its data and its service are NOT touched.
# Each step checks; any doubt → stop; a failure after the start undoes everything (folder kept aside, never deleted).
# Safe to run again: an instance already marked, healthy and served is reported and left as it is.
# usage: setup-clinic.sh check|run <name> <port> [takeover]      e.g. setup-clinic.sh check taj 8811
set -uo pipefail
. "$(dirname "$0")/lib.sh"
MODE=${1:-}; NAME=${2:-}; PORT=${3:-}; TAKE=${4:-}; TS=$(date +%Y%m%d-%H%M%S); NG=$ROOT/etc/nginx
U="usage: setup-clinic.sh check|run <name> <port> [takeover]"
case "$MODE" in check|run) ;; *) echo "$U"; exit 2;; esac
[[ "$NAME" =~ ^[a-z][a-z0-9]{1,19}$ ]] || { echo "$U (name: a-z 0-9, 2-20)"; exit 2; }
case "$NAME" in dev|staging|demo|production|www|landing|sayer|baseri|razan|test|root|mail|api) echo "the name '$NAME' is taken by another site"; exit 2;; esac
[[ "$PORT" =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65535 ] || { echo "$U"; exit 2; }
case "$TAKE" in ''|takeover) ;; *) echo "$U"; exit 2;; esac
E=imp-$NAME; HN=$NAME.impyar.ir; NEW=clinic-$E
umask 077; mkdir -p $ROOT/root; PRIV=$ROOT/root/impyar-setup-$E-$TS.private; : > $PRIV
p() { printf '%s\n' "$*" >> $PRIV; }
fail() { echo "STOP: $*"; p "STOP: $*"; exit 1; }
names() { grep -hoE '^[[:space:]]*server_name[^;]*;' "$1" | sed -E 's/^[[:space:]]*server_name//; s/;//' | tr -s '[:space:]' '\n' | grep -v '^$' | sort -u; }
serves() { grep -qsE "^[[:space:]]*server_name[^;]*[[:space:]]$2[;[:space:]]" "$1"; }   # file $1 names host $2
LE=$ROOT/etc/letsencrypt
cert_ok() { [ -f $LE/live/$HN/fullchain.pem ] && [ -f $LE/live/$HN/privkey.pem ] \
  && openssl x509 -in $LE/live/$HN/fullchain.pem -noout -ext subjectAltName 2>>$PRIV | grep -qE "DNS:$HN(,|\$)" \
  && openssl x509 -in $LE/live/$HN/fullchain.pem -noout -checkend 604800 >/dev/null 2>>$PRIV; }
SITES="impyar.ir www.impyar.ir staging.impyar.ir dev.impyar.ir demo.impyar.ir landing.impyar.ir sayer.impyar.ir lab-feedback.ir"
code_of() { [ "${SKIP_NGINX_CHECK:-0}" = 1 ] && { echo skip; return; }; curl -s -o /dev/null -m 10 -w '%{http_code}' --resolve $1:443:127.0.0.1 https://$1/ 2>/dev/null; }
codes() { local h; for h in $SITES; do printf '%s=%s ' $h "$(code_of $h)"; done; }

env_map production; PD=$D; PDB=$DB; PENVF=$ENVF; PAPP=$APP; PSVC=$SVC; PLOCK=$LOCK; PR=$R
POK=0; marked production && POK=1
env_map $E || fail "lib.sh does not know instance $E"
echo "== setup clinic $E ($HN) $MODE $(date '+%F %T'), port $PORT"

# ---- already done?
if marked $E && [ -L $NG/sites-enabled/$NEW ] && [ $NG/sites-enabled/$NEW -ef $NG/sites-available/$NEW ] && grep -qs "setup-clinic.sh" $NG/sites-available/$NEW && health; then
  echo "OK  $E already set up (marked, healthy, served by $NEW): nothing to do"; exit 0
fi
# ---- checks (change nothing)
[ ! -e $D ] && [ ! -e $ENVF ] || fail "$E already partly exists ($D or its env file): look first, nothing changed"
[ "$(systemctl is-active $SVC 2>/dev/null)" = active ] && fail "$SVC is running without an instance: look first"
[ $POK = 1 ] || fail "production instance is not there / not marked (the new clinic takes production's code)"
prod_ok() { # run before, and again once the production deploy lock is held
  [ "$(systemctl is-active $PSVC)" = active ] || fail "clinic@production is not running"
  [ -f $PR/BLOCKED ] && fail "production is BLOCKED by a deploy: look first"
  [ -f $PR/attempt.env ] && fail "a production deploy did not finish (attempt.env): look first"
  PMD5=$(md5sum $PAPP/worker.js | cut -d' ' -f1)
  [ "$(cat $PR/deployed.md5 2>/dev/null)" = "$PMD5" ] || fail "production runs a file its last deploy did not record (deployed.md5): look first"
  [ "$(cat $ROOT/opt/clinics/staging/deploy/deployed.md5 2>/dev/null)" = "$PMD5" ] || fail "production does not run the build staging finished: deploy staging → production first"
  return 0; }
prod_ok
grep -qx "PORT=$PORT" $ROOT/etc/clinics/*.env 2>/dev/null && fail "port $PORT is already used by another instance"
grep -qs "127.0.0.1:$PORT[;/ ]" $NG/sites-enabled/* $NG/sites-available/* && fail "port $PORT is already named in an nginx file"
[ "$(curl -s -o /dev/null -m 3 -w '%{http_code}' http://127.0.0.1:$PORT/ 2>/dev/null)" = 000 ] || fail "something already answers on port $PORT"
[ -e $NG/sites-available/$NEW ] || [ -e $NG/sites-enabled/$NEW ] || [ -L $NG/sites-enabled/$NEW ] && fail "nginx file $NEW already exists: look first"
# other nginx files that serve this name: none, or (takeover) enabled links to a sites-available file serving ONLY this name
OLD=""
for f in $NG/sites-enabled/* $NG/conf.d/*.conf; do [ -e "$f" ] || [ -L "$f" ] || continue; serves "$f" $HN || continue
  b=$(basename "$f")
  case "$f" in */conf.d/*) fail "$b in conf.d serves $HN: look first";; esac
  [ -L "$f" ] && [ "$f" -ef $NG/sites-available/$b ] || fail "enabled nginx file $b serves $HN and is not a link to sites-available/$b: look first"
  [ "$(names "$f" | tr '\n' ' ')" = "$HN " ] || fail "enabled nginx file $b serves $HN AND other names: look first"
  OLD="$OLD$b "; done
OLDPORT=""; for b in $OLD; do OLDPORT="$OLDPORT$(grep -hoE '127\.0\.0\.1:[0-9]+' $NG/sites-available/$b | head -1 | cut -d: -f2) "; done
if [ -n "$OLD" ] && [ "$TAKE" != takeover ]; then
  fail "an OLD enabled nginx file serves $HN: ${OLD}(to port ${OLDPORT% }). With the owner's word, run again with 'takeover': only its sites-enabled link is moved into the backup folder; its file, instance, data and service are not touched"; fi
for h in $SITES; do [ "$h" = "$HN" ] && fail "$HN is one of the other sites"; done
OPT=""; [ -f $LE/options-ssl-nginx.conf ] && OPT="include /etc/letsencrypt/options-ssl-nginx.conf;"
DH=""; [ -f $LE/ssl-dhparams.pem ] && DH="ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;"
CERTNOW=0; cert_ok && CERTNOW=1
DNS=0; getent ahostsv4 $HN >/dev/null 2>&1 && DNS=1
nginx -t 2>>$PRIV || fail "nginx config is not valid before we start"
AV=$(df --output=avail -B1 $ROOT/opt/clinics | tail -1 | tr -d ' '); [ "$AV" -gt ${MIN_FREE:-500000000} ] || fail "not enough free disk space"
BEFORE=$(codes); p "sites before: $BEFORE"
echo "OK  production running, worker $PMD5 (= staging's); port $PORT free; nginx file $NEW free"
[ -n "$OLD" ] && echo "    takeover: the old enabled file ${OLD}(port ${OLDPORT% }) stops serving $HN (link moved to the backup folder; its file, instance and data stay)"
[ $CERTNOW = 1 ] && echo "    certificate for $HN on the server: valid, reused" || echo "    certificate for $HN: a new Let's Encrypt one will be made (needs DNS of $HN to reach this server)"
[ $DNS = 1 ] && echo "    DNS: $HN resolves" || echo "    DNS: $HN does NOT resolve yet: add its A record first (the run stops without it)"
echo "    sites now: $BEFORE"
[ "$MODE" = run ] || { echo "CHECK OK (nothing changed). Run with: run $NAME $PORT${TAKE:+ $TAKE}"; exit 0; }

# ---- run
[ $DNS = 1 ] || [ $CERTNOW = 1 ] || fail "DNS of $HN does not resolve yet: no certificate can be made. Add the A record, then run again"
trap '' TERM HUP INT
mkdir -p $ROOT/run; exec 7>$PLOCK 8>$LOCK
flock -w 600 7 && flock -w 600 8 || fail "a deploy of production or $E is running: try again later"
prod_ok                                            # again, now that no production deploy can run
SAFE=$ROOT/root/impyar-setup-$E-$TS; mkdir -p $SAFE; WROTE=0; MOVED=""
ls -l $NG/sites-enabled > $SAFE/sites-enabled.before 2>&1
for x in live archive; do [ -e $LE/$x/$HN ] && cp -a $LE/$x/$HN $SAFE/le-$x 2>>$PRIV; done
[ -f $LE/renewal/$HN.conf ] && cp -p $LE/renewal/$HN.conf $SAFE/le-renewal.conf
undo() { # $1 = reason. Nothing is deleted: the new folder is kept aside; a taken-over link is put back.
  systemctl stop $SVC >/dev/null 2>&1; systemctl disable $SVC >/dev/null 2>&1
  [ -e $D ] && mv $D $SAFE/$E-folder.failed
  [ -f $ENVF ] && mv $ENVF $SAFE/$E.env.failed
  if [ $WROTE = 1 ]; then rm -f $NG/sites-enabled/$NEW; [ -f $NG/sites-available/$NEW ] && mv $NG/sites-available/$NEW $SAFE/$NEW.failed; fi
  for b in $MOVED; do [ -e $NG/sites-enabled/$b ] || ln -s $NG/sites-available/$b $NG/sites-enabled/$b; done
  nginx -t 2>>$PRIV && systemctl reload nginx
  fail "$1 — undone: $E removed (kept aside in $SAFE)${MOVED:+, ${MOVED% } enabled again}; other sites as before"; }

# 1. folder, code (production's app folder), env with its own secrets, marker. NO database: the app makes an empty one.
install -d -o $RUN_USER -g $RUN_USER -m 750 $D $D/app $D/data $D/backups
install -d -m 700 $R
cp -a $PAPP/. $APP/ 2>>$PRIV || undo "could not copy production's app folder"
[ "$(md5sum $APP/worker.js 2>/dev/null | cut -d' ' -f1)" = "$PMD5" ] || undo "could not place the worker"
chown -R $RUN_USER:$RUN_USER $D/app $D/data $D/backups 2>>$PRIV || true
IK=$(openssl rand -hex 24) && BH=$(openssl rand -hex 32 | tr -d '\n' | sha256sum | cut -d' ' -f1) && [ ${#IK} = 48 ] && [ ${#BH} = 64 ] || undo "could not make the secrets"
sed "s#/opt/clinics/production/#/opt/clinics/$E/#g; s#/opt/clinics/production\$#/opt/clinics/$E#; s#^PORT=.*#PORT=$PORT#; /^IMPORT_KEY=/d; /^BACKUP_HASH=/d" $PENVF > $ENVF
printf 'IMPORT_KEY=%s\nBACKUP_HASH=%s\n' "$IK" "$BH" >> $ENVF; unset IK BH; chmod 600 $ENVF
[ "$(port)" = "$PORT" ] && ! grep -q '/opt/clinics/production' $ENVF && grep -q "^DB_FILE=/opt/clinics/$E/data/clinic.db" $ENVF || undo "env file of $E not right"
cmp -s <(grep -E '^(IMPORT_KEY|BACKUP_HASH)=' $ENVF) <(grep -E '^(IMPORT_KEY|BACKUP_HASH)=' $PENVF) && undo "secrets are production's"
printf '%s\n' $E > $R/ENV
# 2. start: an empty database with the app's own tables, no password, no account
systemctl enable $SVC >/dev/null 2>&1; restart
health || undo "$SVC did not come up healthy"
[ "$(md5sum $APP/worker.js | cut -d' ' -f1)" = "$PMD5" ] || undo "worker md5 is not production's"
[ -f $DB ] || undo "the app made no database"
# /health does not touch the database; the first API request makes the app's tables (init). An unknown action, no password.
for i in $(seq 1 20); do curl -s -o /dev/null -m 20 -X POST -H 'Content-Type: application/json' --data '{"action":"setup-ping"}' http://127.0.0.1:$PORT/ 2>/dev/null
  [ "$(q $DB "select count(*) from sqlite_master where type='table' and name in ('plans','kv')" 2>/dev/null)" = 2 ] && break; sleep 1; done
[ "$(q $DB 'pragma quick_check' 2>&1)" = ok ] || undo "the new database does not pass quick_check"
[ "$(q $DB 'select count(*) from plans' 2>>$PRIV)" = 0 ] || undo "the new database is not empty"
[ "$(q $DB "select count(*) from kv where k like 'pw:%'" 2>>$PRIV)" = 0 ] || undo "the new database has a password"
U0=$(q $DB "select count(*) from users" 2>/dev/null || echo 0); [ "$U0" = 0 ] || undo "the new database has accounts"
echo "OK  $SVC active, /health ok, worker = production's, empty database (no plan, no password, no account)"
# 3. nginx: take over the old link (owner's word), own file (http only → certificate → https), checks
for b in $OLD; do mv $NG/sites-enabled/$b $SAFE/$b.enabled-link || undo "could not move the link of $b"; MOVED="$MOVED$b "; done
WROTE=1
hdr() { printf '# IMPYar clinic %s (%s) — written by setup-clinic.sh %s. Own instance, own database, own certificate.\n' $E $HN $TS; }
{ hdr; cat <<N
server {
  listen 80;
  listen [::]:80;
  server_name $HN;
  location / { return 301 https://$HN\$request_uri; }
}
N
} > $NG/sites-available/$NEW
ln -s $NG/sites-available/$NEW $NG/sites-enabled/$NEW
nginx -t 2>>$PRIV || undo "nginx test failed with $NEW (http)"
systemctl reload nginx
if ! cert_ok; then
  certbot certonly --nginx --non-interactive --keep-until-expiring --cert-name $HN -d $HN >>$PRIV 2>&1 || undo "Let's Encrypt did not give a certificate for $HN (DNS / ArvanCloud: look at the private log)"
  cert_ok || undo "no valid certificate for $HN after certbot"
  echo "OK  new certificate for $HN"
fi
{ hdr; cat <<N
server {
  listen 80;
  listen [::]:80;
  server_name $HN;
  location / { return 301 https://$HN\$request_uri; }
}
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  server_name $HN;
  ssl_certificate /etc/letsencrypt/live/$HN/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/$HN/privkey.pem;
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
} > $NG/sites-available/$NEW
nginx -t 2>>$PRIV || undo "nginx test failed with $NEW (https)"
systemctl reload nginx
if [ "${SKIP_NGINX_CHECK:-0}" != 1 ]; then OKN=0
  for i in $(seq 1 15); do case "$(curl -s -m 10 --resolve $HN:443:127.0.0.1 https://$HN/health 2>/dev/null)" in *'"ok":true'*) OKN=1; break;; esac; sleep 1; done
  [ $OKN = 1 ] || undo "https://$HN/health through nginx does not reach $E"
  echo "OK  https://$HN/health through nginx → $E (certificate valid)"
  AFTER=$(codes); p "sites after: $AFTER"
  [ "$AFTER" = "$BEFORE" ] || undo "other sites do not answer as before"
  echo "OK  other sites answer as before: $AFTER"; fi
# the owner's password tool (the .bat starts it); a new file of its own, other tools in that folder are not touched
install -d -m 755 $ROOT/opt/clinics/tools
install -m 700 "$(dirname "$0")/impyar-setpw.sh" $ROOT/opt/clinics/tools/impyar-setpw.sh 2>>$PRIV || echo "WARN could not install the password tool"
# 4. records for the deploy scripts (production deploys update this instance too, with its own backup and data check)
printf '%s\n' "$PMD5" > $R/deployed.md5; cp $PR/deployed.built $R/deployed.built 2>/dev/null || true
printf '0\n' > $R/last-plans
printf '%s\n' "$TS setup $E ($HN) from production's code (worker $PMD5, empty database, port $PORT${MOVED:+, took over ${MOVED% }})" >> $R/deploy.log
echo "backups: $SAFE (sites-enabled list${MOVED:+, old link of ${MOVED% }}$([ -d $SAFE/le-live ] && echo ", old certificate files"))"
echo "next (owner): the .bat in Desktop\\Clinics\\_tools sets the passwords; until then nobody can log in"
echo SETUP-CLINIC-DONE
