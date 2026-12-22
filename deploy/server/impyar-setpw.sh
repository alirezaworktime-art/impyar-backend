#!/bin/bash
# impyar-setpw.sh imp-<clinic> : the OWNER types the role passwords of one IMPYar clinic instance (hidden; never shown, never
# stored in clear, never in a command line or a log). Installed by setup-clinic.sh as /opt/clinics/tools/impyar-setpw.sh and
# started by the owner's .bat (Desktop\Clinics\_tools), e.g.  ssh -t ... "bash /opt/clinics/tools/impyar-setpw.sh imp-taj"
# Stored like the app itself does (security/password-login.js hashPassword): kv 'pw:<role>' = p2$100000$<salt>$<PBKDF2-SHA256>.
# مدیر، منشی، پزشک، مشاور: required (Enter keeps the one already set). دستیار جراحی، انباردار، لابراتوار: Enter = skip.
# Every password: at least 8 characters and different from the others (as the app's settings page asks).
# Only this instance's database is written; the service is restarted so the app forgets its password cache.
set -uo pipefail
ROOT=${IMPYAR_ROOT:-}; RUN_USER=${IMPYAR_RUN_USER:-clinic}     # IMPYAR_ROOT: tests only (tests/deploy)
K=${1:-}
[[ "$K" =~ ^imp-[a-z][a-z0-9]{1,19}$ ]] || { echo "usage: impyar-setpw.sh imp-<clinic>"; exit 2; }
D=$ROOT/opt/clinics/$K; DB=$D/data/clinic.db
[ "$(cat $D/deploy/ENV 2>/dev/null)" = "$K" ] && [ -f "$DB" ] || { echo "no IMPYar clinic instance $K on this server"; exit 1; }
echo "== رمزهای $K (${K#imp-}.impyar.ir) — چیزی که تایپ می‌کنید نمایش داده نمی‌شود"
ROLES="manager:مدیر:1 staff:منشی:1 doctor:پزشک:1 consultant:مشاور:1 surgery:دستیار_جراحی:0 inventory:انباردار:0 lab:لابراتوار:0"
SET=""; declare -A PWS
for r in $ROLES; do
  role=${r%%:*}; x=${r#*:}; lbl=${x%%:*}; req=${x##*:}
  has=$(sqlite3 -readonly "$DB" "select count(*) from kv where k='pw:$role' and v<>''" 2>/dev/null || echo 0)
  while true; do
    hint="حداقل ۸ حرف"; [ "$req" = 0 ] && hint="$hint؛ Enter = بدون این نقش"; [ "$req" = 1 ] && [ "$has" = 1 ] && hint="$hint؛ Enter = همان رمز قبلی"
    read -r -s -p "رمز ${lbl//_/ } ($hint): " a; echo
    if [ -z "$a" ]; then
      [ "$req" = 0 ] || [ "$has" = 1 ] && break
      echo "این رمز لازم است."; continue; fi
    read -r -s -p "تکرار: " b; echo
    [ "$a" = "$b" ] || { echo "دو بار یکی نبود، دوباره."; continue; }
    [ ${#a} -ge 8 ] || { echo "کوتاه است (حداقل ۸ حرف)، دوباره."; continue; }
    dup=0; for o in "${!PWS[@]}"; do [ "${PWS[$o]}" = "$a" ] && dup=1; done
    [ $dup = 0 ] || { echo "با رمز یک نقش دیگر یکی است؛ رمز دیگری بزنید."; continue; }
    PWS[$role]=$a; SET="$SET$role "; break
  done
  unset a b
done
[ -n "$SET" ] || { echo "هیچ رمزی عوض نشد."; exit 0; }
# one node run; the passwords go in through the environment (not visible in the process list), never through arguments
envs=(); for role in $SET; do envs+=("PW_$role=${PWS[$role]}"); done
run_node() { if [ -z "$ROOT" ] && [ "$(id -u)" = 0 ] && command -v sudo >/dev/null; then sudo -u $RUN_USER env "${envs[@]}" "$@"; else env "${envs[@]}" "$@"; fi; }
OUT=$(run_node node --no-warnings -e '
const c = require("crypto"), { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.argv[1]), roles = process.argv[2].trim().split(/\s+/);
const derive = (pw, s, it) => c.pbkdf2Sync(Buffer.from(String(pw), "utf8"), Buffer.from(s, "hex"), it, 32, "sha256").toString("hex");
const check = (pw, v) => { const m = /^p2\$(\d+)\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(String(v || "")); if (m) return derive(pw, m[2], +m[1]) === m[3];
  return /^[0-9a-f]{64}$/.test(String(v || "")) && c.createHash("sha256").update("ipk|" + pw).digest("hex") === v; };
const kv = Object.fromEntries(db.prepare("SELECT k, v FROM kv WHERE k LIKE ?").all("pw:%").map(r => [r.k.slice(3), r.v]));
for (const r of roles) { const pw = process.env["PW_" + r];
  for (const [o, v] of Object.entries(kv)) if (o !== r && !roles.includes(o) && check(pw, v)) { console.log("CLASH " + r); process.exit(3); } }
let users = []; try { users = db.prepare("SELECT ph FROM users WHERE active=1").all(); } catch (e) {}
for (const r of roles) for (const u of users) if (check(process.env["PW_" + r], u.ph)) { console.log("CLASH " + r); process.exit(3); }
const up = db.prepare("INSERT INTO kv (k,v,t) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, t=excluded.t");
db.exec("BEGIN");
for (const r of roles) { const s = c.randomBytes(16).toString("hex"); up.run("pw:" + r, "p2$100000$" + s + "$" + derive(process.env["PW_" + r], s, 100000), Date.now()); }
db.exec("COMMIT"); db.close(); console.log("OK");' "$DB" "$SET" 2>&1); rc=$?
unset envs PWS
case "$OUT" in
  OK) ;;
  CLASH*) echo "رمز ${OUT#CLASH } با رمز یک نقش یا حساب دیگر یکی است؛ هیچ رمزی عوض نشد. دوباره اجرا کنید."; exit 1;;
  *) echo "خطا: هیچ رمزی عوض نشد (کد $rc)"; exit 1;;
esac
for role in $SET; do echo "ثبت شد: $role"; done
[ -z "$ROOT" ] && { systemctl restart clinic@$K && echo "سرویس $K دوباره شروع شد"; }
echo "تمام"
