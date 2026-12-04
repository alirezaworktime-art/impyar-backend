#!/bin/bash
# One-time (owner's yes): rename the two IMPYar instances to the new environment names.
#   demo    (test.impyar.ir,    port 8806) → dev     (dev.impyar.ir;     test.impyar.ir kept as a 301 to dev.impyar.ir)
#   demostg (staging.impyar.ir, port 8807) → staging (staging.impyar.ir)
# Same ports, same databases (moved, not copied), same worker. Touches ONLY these two instances: their folders, env files,
# services and their own nginx files (clinic-test, clinic-demostg → clinic-dev, clinic-staging). Never another site's file, never
# the shared certificate of impyar.ir / demo.impyar.ir, never the systemd template.
# Before: DNS dev.impyar.ir and staging.impyar.ir point to this server (Arvan). Each step checks; any doubt → stop.
# For every instance: checked DB backup + worker backup → stop → move → start → health → counts and money sums SAME, otherwise
# the move is undone (folder and env back to the old name, old service started) and the script stops.
# usage: rename-to-dev-staging.sh check   (changes nothing)   |   rename-to-dev-staging.sh run
set -uo pipefail
MODE=${1:-check}; TS=$(date +%Y%m%d-%H%M%S)
Q="select 'plans', count(*), coalesce(sum(total),0) from plans union all select 'pays', count(*), coalesce(sum(amount),0) from pays union all select 'exp', count(*), coalesce(sum(amount),0) from exp union all select 'refunds', count(*), coalesce(sum(amount),0) from refunds union all select 'appts', count(*), 0 from appts union all select 'tasks', count(*), 0 from tasks"
fail() { echo "STOP: $*"; exit 1; }
pre() { # old new host
  local O=$1 N=$2 H=$3
  [ -d /opt/clinics/$O/app ] && [ -f /etc/clinics/$O.env ] || fail "instance $O is not there"
  [ ! -e /opt/clinics/$N ] && [ ! -e /etc/clinics/$N.env ] || fail "$N already exists"
  [ "$(systemctl is-active clinic@$O)" = active ] || fail "clinic@$O is not running"
  [ "$(sqlite3 /opt/clinics/$O/data/clinic.db 'pragma integrity_check')" = ok ] || fail "database of $O is not healthy"
  getent ahosts $H >/dev/null || fail "DNS $H does not resolve yet"
  echo "OK  $O → $N ($H)"
}
pre demo dev dev.impyar.ir; pre demostg staging staging.impyar.ir
[ -f /etc/nginx/sites-available/clinic-test ] && [ -f /etc/nginx/sites-available/clinic-demostg ] || fail "nginx files clinic-test / clinic-demostg missing"
[ ! -e /etc/nginx/sites-available/clinic-dev ] && [ ! -e /etc/nginx/sites-available/clinic-staging ] || fail "clinic-dev / clinic-staging nginx files already exist"
nginx -t 2>/dev/null || fail "nginx config is not valid before we start"
[ "$MODE" = run ] || { echo "CHECK OK (nothing changed). Run with: run"; exit 0; }

move() { # old new
  local O=$1 N=$2 OD=/opt/clinics/$1 ND=/opt/clinics/$2
  local PORT=$(grep '^PORT=' /etc/clinics/$O.env | cut -d= -f2)
  local M1="$(sqlite3 $OD/data/clinic.db "$Q" | tr '\n' ' ')"
  echo ".backup $OD/backups/before-rename-$TS.db" | sqlite3 $OD/data/clinic.db
  [ "$(sqlite3 $OD/backups/before-rename-$TS.db 'pragma integrity_check')" = ok ] || fail "backup of $O did not check out (nothing moved)"
  cp $OD/app/worker.js $OD/backups/worker.before-rename-$TS.js; chown clinic:clinic $OD/backups/*rename-$TS*
  cp -p /etc/clinics/$O.env /root/impyar-rename-$TS-$O.env.bak; chmod 600 /root/impyar-rename-$TS-$O.env.bak
  systemctl stop clinic@$O
  mv $OD $ND
  sed "s#/opt/clinics/$O/#/opt/clinics/$N/#g; s#/opt/clinics/$O\$#/opt/clinics/$N#" /etc/clinics/$O.env > /etc/clinics/$N.env; chmod 600 /etc/clinics/$N.env
  systemctl start clinic@$N; sleep 3
  local M2="$(sqlite3 $ND/data/clinic.db "$Q" | tr '\n' ' ')"
  if [ "$(systemctl is-active clinic@$N)" != active ] || ! curl -s -o /dev/null --max-time 10 http://127.0.0.1:$PORT/ || [ "$M1" != "$M2" ]; then
    systemctl stop clinic@$N; mv $ND $OD; rm -f /etc/clinics/$N.env; systemctl start clinic@$O
    fail "$O → $N not healthy or data differs: undone, clinic@$O $(systemctl is-active clinic@$O)"
  fi
  systemctl disable clinic@$O >/dev/null 2>&1; systemctl enable clinic@$N >/dev/null 2>&1   # starts again after a reboot (both were disabled)
  mv /etc/clinics/$O.env /root/impyar-rename-$TS-$O.env.old; chmod 600 /root/impyar-rename-$TS-$O.env.old
  echo "$TS rename $O → $N, data SAME, backup before-rename-$TS.db" >> $ND/backups/deploy.log
  echo "OK  $O → $N: service active, data SAME"
}
move demo dev
move demostg staging

# nginx: own files only. dev = the old clinic-test block with the new name; test.impyar.ir → 301 to dev.impyar.ir (its own cert stays).
cp -p /etc/nginx/sites-available/clinic-test /root/impyar-rename-$TS-clinic-test.bak
cp -p /etc/nginx/sites-available/clinic-demostg /root/impyar-rename-$TS-clinic-demostg.bak
cat > /etc/nginx/sites-available/clinic-dev <<'N'
server {
  listen 80;
  listen [::]:80;
  server_name dev.impyar.ir;
  client_max_body_size 25m;
  add_header X-Robots-Tag "noindex, nofollow" always;
  gzip on; gzip_types application/json application/javascript text/css image/svg+xml application/manifest+json; gzip_min_length 1024;
  location / {
    proxy_pass http://127.0.0.1:8806;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header CF-Connecting-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 60s;
  }
}
N
sed 's/clinic-demostg/clinic-staging/' /etc/nginx/sites-available/clinic-demostg | sed '/proxy_set_header X-Real-IP/a\    proxy_set_header CF-Connecting-IP $remote_addr;' > /etc/nginx/sites-available/clinic-staging
# test.impyar.ir: keep its TLS block, but answer every request with a redirect to dev.impyar.ir
sed -i.rename-$TS -e '/location \/ {/,/^  }/c\  location / { return 301 https://dev.impyar.ir$request_uri; }' /etc/nginx/sites-available/clinic-test
ln -s /etc/nginx/sites-available/clinic-dev /etc/nginx/sites-enabled/clinic-dev
ln -s /etc/nginx/sites-available/clinic-staging /etc/nginx/sites-enabled/clinic-staging
if ! nginx -t 2>/dev/null; then   # undo the nginx part only (instances keep running under the new names, on the same ports)
  rm -f /etc/nginx/sites-enabled/clinic-dev /etc/nginx/sites-enabled/clinic-staging /etc/nginx/sites-available/clinic-dev /etc/nginx/sites-available/clinic-staging
  cp -p /root/impyar-rename-$TS-clinic-test.bak /etc/nginx/sites-available/clinic-test
  fail "nginx test failed: nginx files put back; services renamed and running"
fi
systemctl reload nginx
# own certificates for the two new names (Let's Encrypt; adds the 443 block to clinic-dev / clinic-staging only)
certbot --nginx --non-interactive --keep-until-expiring --redirect -d dev.impyar.ir --cert-name dev.impyar.ir || echo "WARN certificate for dev.impyar.ir not issued (site answers on http)"
certbot --nginx --non-interactive --keep-until-expiring --redirect -d staging.impyar.ir --cert-name staging.impyar.ir || echo "WARN certificate for staging.impyar.ir not issued"
for h in dev.impyar.ir staging.impyar.ir test.impyar.ir; do curl -s -o /dev/null -m 15 -w "$h → %{http_code}\n" https://$h/; done
for k in roshantalab baseri sayer; do echo "untouched clinic@$k: $(systemctl is-active clinic@$k)"; done
echo "backups: /opt/clinics/{dev,staging}/backups/before-rename-$TS.db, /root/impyar-rename-$TS-*"
echo RENAME-DONE
