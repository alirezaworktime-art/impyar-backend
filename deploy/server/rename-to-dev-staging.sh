#!/bin/bash
# One-time (owner's yes): rename the two IMPYar instances to the new environment names.
#   demo    (test.impyar.ir,    its own port) → dev     (dev.impyar.ir; test.impyar.ir is NOT redirected: the owner
#                                                         deletes it once dev.impyar.ir is up — clinic-test is left as it is)
#   demostg (staging.impyar.ir, its own port) → staging (staging.impyar.ir)
# Same ports, same databases (moved, not copied, never written), same worker. Touches ONLY these two instances: their folders,
# env files, services and their own nginx files (clinic-test, clinic-demostg → clinic-dev, clinic-staging). Never another
# site's file, never the shared certificate of impyar.ir / demo.impyar.ir, never the systemd template.
# Before: DNS dev.impyar.ir and staging.impyar.ir point to this server. Each step checks; any doubt → stop.
# Per instance: service stopped → checked DB backup + worker backup → move → marker deploy/ENV → start → /health 200 ok →
# every row of the backup still there (lib.sh data_check), otherwise the move is undone and the script stops.
# Safe to run again: an instance already moved (new folder marked, old folder gone) is skipped; nginx steps check first.
# usage: rename-to-dev-staging.sh check   (changes nothing)   |   rename-to-dev-staging.sh run
set -uo pipefail
. "$(dirname "$0")/lib.sh"
MODE=${1:-check}; TS=$(date +%Y%m%d-%H%M%S); NG=$ROOT/etc/nginx
umask 077; mkdir -p $ROOT/root; PRIV=$ROOT/root/impyar-rename-$TS.private; : > $PRIV
p() { printf '%s\n' "$*" >> $PRIV; }
fail() { echo "STOP: $*"; p "STOP: $*"; exit 1; }
moved() { [ ! -e $ROOT/opt/clinics/$1 ] && [ "$(cat $ROOT/opt/clinics/$2/deploy/ENV 2>/dev/null)" = $2 ] && [ -f $ROOT/etc/clinics/$2.env ]; }
done_already() { moved $1 $2 && [ ! -f $ROOT/etc/clinics/$1.env ]; }      # moved AND the old env file put away (last step)
finish() { # old new: the last steps (also when an earlier run stopped between the move and these)
  systemctl disable clinic@$1 >/dev/null 2>&1; systemctl enable clinic@$2 >/dev/null 2>&1   # starts again after a reboot
  [ -f $ROOT/etc/clinics/$1.env ] && mv $ROOT/etc/clinics/$1.env $ROOT/root/impyar-rename-$TS-$1.env.old
  q $ROOT/opt/clinics/$2/data/clinic.db "select count(*) from plans" > $ROOT/opt/clinics/$2/deploy/last-plans 2>/dev/null || true; }
pre() { # old new host
  local O=$1 N=$2 H=$3
  if done_already $O $N; then echo "OK  $O → $N already done"; return; fi
  if moved $O $N; then echo "OK  $O → $N moved, last steps still to do"; return; fi
  [ -d $ROOT/opt/clinics/$O/app ] && [ -f $ROOT/etc/clinics/$O.env ] || fail "instance $O is not there"
  [ ! -e $ROOT/opt/clinics/$N ] && [ ! -e $ROOT/etc/clinics/$N.env ] || fail "$N already exists (and $O too): look first"
  [ "$(systemctl is-active clinic@$O)" = active ] || fail "clinic@$O is not running"
  [ "$(q $ROOT/opt/clinics/$O/data/clinic.db 'pragma quick_check' 2>&1)" = ok ] || fail "database of $O is not healthy"
  getent ahosts $H >/dev/null || fail "DNS $H does not resolve yet"
  echo "OK  $O → $N ($H)"
}
pre demo dev dev.impyar.ir; pre demostg staging staging.impyar.ir
[ -f $NG/sites-available/clinic-test ] || fail "nginx file clinic-test missing"
[ -f $NG/sites-available/clinic-demostg ] || [ -f $NG/sites-available/clinic-staging ] || fail "nginx file clinic-demostg missing"
nginx -t 2>>$PRIV || fail "nginx config is not valid before we start"
command -v certbot >/dev/null && command -v perl >/dev/null || fail "certbot / perl missing"
# a certificate already issued for a new name (e.g. certbot run on clinic-demostg for staging.impyar.ir) is kept as it is:
# clinic-staging is a copy of clinic-demostg (its 443 block and http→https redirect included), and certbot is not run again.
hascert() { grep -qs "live/$2/" $NG/sites-available/$1; }
for c in "clinic-demostg staging.impyar.ir" "clinic-staging staging.impyar.ir" "clinic-dev dev.impyar.ir"; do set -- $c
  hascert $1 $2 && echo "OK  $1 already has the certificate $2 (kept, certbot not run again)"; done
[ "$MODE" = run ] || { echo "CHECK OK (nothing changed). Run with: run"; exit 0; }
trap '' TERM HUP INT
# the deploy locks of both new names: no deploy or rollback can run while an instance is being moved
mkdir -p $ROOT/run; exec 7>$ROOT/run/impyar-deploy-dev.lock 8>$ROOT/run/impyar-deploy-staging.lock
flock -w 600 7 && flock -w 600 8 || fail "a deploy of dev or staging is running: try again later"

move() { # old new
  local O=$1 N=$2 OD=$ROOT/opt/clinics/$1 ND=$ROOT/opt/clinics/$2
  done_already $O $N && { echo "OK  $O → $N already done (skipped)"; return; }
  moved $O $N && { finish $O $N; echo "OK  $O → $N: last steps done"; return; }
  local BDB=$OD/backups/before-rename-$TS.db
  systemctl stop clinic@$O                                         # nothing writes now: the backup below is complete
  sqlite3 -cmd ".timeout 15000" $OD/data/clinic.db ".backup '$BDB'" 2>>$PRIV || { systemctl start clinic@$O; fail "backup of $O failed (nothing moved, $O started again)"; }
  sqlite3 $BDB "pragma journal_mode=delete" >/dev/null 2>>$PRIV || true
  [ "$(q $BDB 'pragma quick_check' 2>&1)" = ok ] || { systemctl start clinic@$O; fail "backup of $O did not check out (nothing moved, $O started again)"; }
  cp $OD/app/worker.js $OD/backups/worker.before-rename-$TS.js; chown $RUN_USER:$RUN_USER $OD/backups/*rename-$TS* 2>/dev/null || true
  cp -p $ROOT/etc/clinics/$O.env $ROOT/root/impyar-rename-$TS-$O.env.bak
  mv $OD $ND
  sed "s#/opt/clinics/$O/#/opt/clinics/$N/#g; s#/opt/clinics/$O\$#/opt/clinics/$N#" $ROOT/etc/clinics/$O.env > $ROOT/etc/clinics/$N.env; chmod 600 $ROOT/etc/clinics/$N.env
  install -d -m 700 $ND/deploy; printf '%s\n' $N > $ND/deploy/ENV
  env_map $N; restart                                                 # sets SVC, DB, ENVF … of the new name for health / data_check
  local ok=1; health || ok=0
  if [ $ok = 1 ]; then data_check $ND/backups/before-rename-$TS.db $DB; [ -z "$BAD" ] || ok=0; fi
  if [ $ok = 0 ]; then
    systemctl stop clinic@$N; rm -rf $ND/deploy; mv $ND $OD; rm -f $ROOT/etc/clinics/$N.env; systemctl start clinic@$O
    fail "$O → $N not healthy or data differs (${BAD:-health}): undone, clinic@$O $(systemctl is-active clinic@$O)"
  fi
  finish $O $N
  printf '%s\n' "$TS rename $O → $N, data SAME, backup before-rename-$TS.db" >> $ND/deploy/deploy.log
  echo "OK  $O → $N: service active, /health ok, data SAME"
}
move demo dev
move demostg staging

# nginx: own files only, each step only if not done yet.
for f in clinic-test clinic-demostg; do [ -f $NG/sites-available/$f ] && cp -p $NG/sites-available/$f $ROOT/root/impyar-rename-$TS-$f.bak; done
undo_nginx() { rm -f $NG/sites-enabled/clinic-dev $NG/sites-enabled/clinic-staging
  [ -f $ROOT/root/impyar-rename-$TS-clinic-test.bak ] && cp -p $ROOT/root/impyar-rename-$TS-clinic-test.bak $NG/sites-available/clinic-test
  [ -f $ROOT/root/impyar-rename-$TS-clinic-demostg.bak ] && [ ! -e $NG/sites-enabled/clinic-demostg ] && ln -s $NG/sites-available/clinic-demostg $NG/sites-enabled/clinic-demostg
  nginx -t 2>>$PRIV && systemctl reload nginx; }
DEVPORT=$(grep '^PORT=' $ROOT/etc/clinics/dev.env | cut -d= -f2 | tr -d ' \r'); [[ "$DEVPORT" =~ ^[0-9]+$ ]] || fail "no PORT in dev.env"
if [ ! -f $NG/sites-available/clinic-dev ]; then cat > $NG/sites-available/clinic-dev <<N
server {
  listen 80;
  listen [::]:80;
  server_name dev.impyar.ir;
  client_max_body_size 25m;
  add_header X-Robots-Tag "noindex, nofollow" always;
  gzip on; gzip_types application/json application/javascript text/css image/svg+xml application/manifest+json; gzip_min_length 1024;
  location / {
    proxy_pass http://127.0.0.1:$DEVPORT;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header CF-Connecting-IP \$remote_addr;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 60s;
  }
}
N
fi
if [ ! -f $NG/sites-available/clinic-staging ]; then
  sed 's/clinic-demostg/clinic-staging/' $NG/sites-available/clinic-demostg > $NG/sites-available/clinic-staging
  grep -q 'CF-Connecting-IP' $NG/sites-available/clinic-staging || perl -0pi -e 's/(proxy_set_header X-Real-IP[^\n]*\n)/$1    proxy_set_header CF-Connecting-IP \$remote_addr;\n/g' $NG/sites-available/clinic-staging
fi
# the old file must not serve staging.impyar.ir any more (two blocks with the same name: nginx keeps the first)
rm -f $NG/sites-enabled/clinic-demostg
[ -e $NG/sites-enabled/clinic-dev ] || ln -s $NG/sites-available/clinic-dev $NG/sites-enabled/clinic-dev
[ -e $NG/sites-enabled/clinic-staging ] || ln -s $NG/sites-available/clinic-staging $NG/sites-enabled/clinic-staging
nginx -t 2>>$PRIV || { undo_nginx; fail "nginx test failed: nginx files put back; services renamed and running"; }
systemctl reload nginx
# own certificates for the two new names (adds the 443 block to clinic-dev / clinic-staging only). clinic-test is not changed.
S1=$(md5sum $ROOT/etc/letsencrypt/renewal/impyar.ir.conf 2>/dev/null | cut -d' ' -f1)
hascert clinic-dev dev.impyar.ir && echo "certificate dev.impyar.ir already in clinic-dev (kept)" || certbot --nginx --non-interactive --keep-until-expiring --redirect -d dev.impyar.ir --cert-name dev.impyar.ir >>$PRIV 2>&1 || echo "WARN certificate for dev.impyar.ir not issued (site answers on http)"
hascert clinic-staging staging.impyar.ir && echo "certificate staging.impyar.ir already in clinic-staging (kept)" || certbot --nginx --non-interactive --keep-until-expiring --redirect -d staging.impyar.ir --cert-name staging.impyar.ir >>$PRIV 2>&1 || echo "WARN certificate for staging.impyar.ir not issued (site answers on http)"
S2=$(md5sum $ROOT/etc/letsencrypt/renewal/impyar.ir.conf 2>/dev/null | cut -d' ' -f1); [ "$S1" = "$S2" ] && echo "shared certificate config untouched" || echo "WARN shared certificate config changed: look now"
for h in dev.impyar.ir staging.impyar.ir test.impyar.ir; do curl -s -o /dev/null -m 15 -w "$h → %{http_code}\n" https://$h/; done
for k in roshantalab baseri sayer; do echo "untouched clinic@$k: $(systemctl is-active clinic@$k)"; done
echo "backups: /opt/clinics/{dev,staging}/backups/before-rename-$TS.db, /root/impyar-rename-$TS-*"
echo RENAME-DONE
