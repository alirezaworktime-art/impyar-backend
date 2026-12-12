#!/bin/bash
# deploy-production.sh <version> <md5> <file> [built]   (run by .github/workflows/deploy.yml for the production branch)
# 1. deploy.sh production (exactly as before).  2. Only if that ended green: the same build to every clinic instance made by
# setup-clinic.sh (/opt/clinics/imp-*, marked with its own name), one after the other, each by deploy.sh with ITS OWN lock,
# backup, health, data check, rollback and BLOCKED. One clinic failing never stops the others and never touches production;
# the run then ends with exit 1 and names it. A clinic only takes the md5 staging finished (same gate as production).
set -uo pipefail
H=$(dirname "$0"); . "$H/lib.sh"
VER=${1:-}; MD5=${2:-}; F=${3:-}; BUILT=${4:-0}
[[ "$MD5" =~ ^[0-9a-f]{32}$ ]] && [ -f "$F" ] || { echo "usage: deploy-production.sh <version> <md5> <file> [built]"; exit 2; }
W=$(mktemp -d "$(dirname "$F")/clinics.XXXXXX") || { echo "FAILED: no work folder"; exit 1; }
cp "$F" $W/worker.mjs || { echo "FAILED: copy of the build"; exit 1; }
bash $H/deploy.sh production "$VER" "$MD5" "$F" "$BUILT"; rc=$?
[ $rc = 0 ] || { rm -rf $W; echo "production did not deploy: the clinic instances are left as they are"; exit $rc; }
BAD=""; N=0
for d in $ROOT/opt/clinics/imp-*; do [ -d "$d" ] || continue; c=$(basename $d)
  env_map $c && marked $c || { echo "-- $c: not a marked clinic instance, skipped"; continue; }
  N=$((N+1)); echo; echo "-- clinic $c ($URL)"
  cp $W/worker.mjs $W/$c.mjs && bash $H/deploy.sh $c "$VER" "$MD5" $W/$c.mjs "$BUILT" || BAD="$BAD$c "
done
rm -rf $W
echo
[ $N = 0 ] && { echo "no clinic instances"; exit 0; }
[ -z "$BAD" ] && { echo "ALL CLINICS DONE ($N)"; exit 0; }
echo "FAILED clinics: ${BAD% } (production is fine; each failed clinic runs its previous code, see its lines above)"; exit 1
