#!/bin/bash
echo 'cert-staging.sh is history: the staging.impyar.ir certificate exists since 2026-12-04 (clinic-staging keeps it). Not run again.'; exit 1
# One-time, after the DNS record «staging → this server» exists: a certificate of its OWN for staging.impyar.ir.
# The shared certificate of the other sites (impyar.ir) is not expanded or changed; certbot edits only the staging site file.
set -e
HN=staging.impyar.ir
IP=$(getent hosts $HN | awk '{print $1}' | head -1); [ -n "$IP" ] || { echo "$HN has no DNS record yet, stop"; exit 1; }
ME=$(curl -s -4 --max-time 8 https://api.ipify.org || true); echo "DNS $HN → $IP (this server: ${ME:-unknown})"
S1=$(md5sum /etc/letsencrypt/renewal/impyar.ir.conf 2>/dev/null | cut -d' ' -f1)
certbot --nginx -d $HN --cert-name $HN --non-interactive --redirect --keep-until-expiring
S2=$(md5sum /etc/letsencrypt/renewal/impyar.ir.conf 2>/dev/null | cut -d' ' -f1); [ "$S1" = "$S2" ] && echo "shared certificate config untouched"
nginx -t; systemctl reload nginx; sleep 1
curl -s -o /dev/null -w "https %{http_code}\n" https://$HN/
curl -s -o /dev/null -w "demo still https %{http_code}\n" https://demo.impyar.ir/
echo CERT-STAGING-DONE
