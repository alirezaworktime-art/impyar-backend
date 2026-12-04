#!/bin/bash
echo 'setup-staging.sh is history: staging was set up (as demostg) and renamed to staging on 2026-12-04 (rename-to-dev-staging.sh). Not run again.'; exit 1
# One-time: the staging copy of demo.impyar.ir = its own folder, own database, own service (clinic@demostg), own nginx site file.
# Creates NEW files only. It does not write to any existing file of the server: not the systemd template, not another site's nginx file,
# not the shared certificate. Safe to run again (it then changes nothing).
set -e
K=demostg; P=8807; HN=staging.impyar.ir; D=/opt/clinics/$K; SRC=/opt/clinics/demo
[ -f /etc/systemd/system/clinic@.service ] || { echo "the clinic@ service template is missing, stop"; exit 1; }
if [ ! -f /etc/clinics/$K.env ]; then
  ss -ltn | grep -q ":$P " && { echo "port $P is in use, stop"; exit 1; }
  grep -l "^PORT=$P$" /etc/clinics/*.env 2>/dev/null && { echo "port $P is taken by another copy, stop"; exit 1; }
  mkdir -p $D/app $D/data $D/backups
  install -m 644 $SRC/app/server.mjs $D/app/server.mjs
  install -m 644 $SRC/app/worker.js $D/app/worker.js
  # staging starts from a copy of the demo database (same accounts, same sample data); from here on the two are separate
  echo ".backup $D/data/clinic.db" | sqlite3 $SRC/data/clinic.db
  chown -R clinic:clinic $D; chmod 750 $D/data $D/backups
  printf 'PORT=%s\nHOST=127.0.0.1\nAPP_DIR=%s/app\nDB_FILE=%s/data/clinic.db\nRUN_DIR=%s/data\nIMPORT_KEY=\nBACKUP_HASH=\n' $P $D $D $D > /etc/clinics/$K.env
  chmod 600 /etc/clinics/$K.env; echo "created $D and /etc/clinics/$K.env"
else echo "$K already set up (env file exists)"; fi
if [ ! -f /etc/nginx/sites-available/clinic-$K ]; then cat > /etc/nginx/sites-available/clinic-$K <<N
server {
  listen 80;
  listen [::]:80;
  server_name $HN;
  client_max_body_size 25m;
  add_header X-Robots-Tag "noindex, nofollow" always;
  gzip on; gzip_types application/json application/javascript text/css image/svg+xml application/manifest+json; gzip_min_length 1024;
  location / {
    proxy_pass http://127.0.0.1:$P;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header CF-Connecting-IP \$remote_addr;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 60s;
  }
}
N
  ln -s /etc/nginx/sites-available/clinic-$K /etc/nginx/sites-enabled/clinic-$K; echo "created nginx site clinic-$K"
fi
nginx -t
systemctl enable clinic@$K >/dev/null 2>&1; systemctl restart clinic@$K; systemctl reload nginx
sleep 3; echo "service clinic@$K: $(systemctl is-active clinic@$K)"
curl -s -o /dev/null -w "local %{http_code} %{size_download} bytes\n" http://127.0.0.1:$P/
curl -s -o /dev/null -w "through nginx (Host: $HN) %{http_code}\n" -H "Host: $HN" http://127.0.0.1/
for k in roshantalab baseri sayer demo; do echo "untouched check clinic@$k: $(systemctl is-active clinic@$k)"; done
echo SETUP-STAGING-DONE
