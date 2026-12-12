#!/bin/bash
# tests/deploy/run.sh — runs deploy/server/{deploy,rollback,preflight,rename-to-dev-staging,setup-production,setup-demo,setup-clinic,deploy-production}.sh against a FAKE
# server in a temp folder: fake sqlite3 (node:sqlite), fake systemctl/journalctl (one node process per instance,
# tests/deploy/fake/app.mjs), fake flock, install, chown, nginx, certbot, getent, curl (127.0.0.1 only). Nothing outside the temp
# folder is touched; no server, no network. The fake database has the shape of the real one where it matters (plans.updatedAt,
# pays.upd, exp.del, fin_line.rec, a table with a composite key, one without a key).
#
# usage: bash tests/deploy/run.sh                 every section → DEPLOY TESTS ALL OK (exit 0) or the failures (exit 1)
#        bash tests/deploy/run.sh --failed        only the sections that failed (or were stopped) in the last runs
#        bash tests/deploy/run.sh rename production   only these sections      --from data   this section and the ones after it
#        bash tests/deploy/run.sh --list          the section names
# Each section starts from its own fresh fake server and runs in its own process, so one section can be run alone and a broken
# section cannot spoil the next one. Every step has a time limit (STEP_TIMEOUT, default 300 s). Only one run at a time; a run that
# was killed is cleaned up (its fake services stopped, its temp folder removed) by the next run.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); B=$(cd "$HERE/../.." && pwd); S=$B/deploy/server
ALL="deploy data dbmissing demo-rollback rename production demo-setup clinic-setup"
STATE=${IMPYAR_TEST_STATE:-${TMPDIR:-/tmp}/impyar-deploy-tests}; mkdir -p "$STATE"; touch "$STATE/failed"

# ---- which sections
RUN=""
case "${1:-}" in
  --list) echo $ALL; exit 0;;
  --failed) RUN=$(for s in $ALL; do grep -qx "$s" "$STATE/failed" && printf '%s ' $s; done)
    [ -n "$RUN" ] || { echo "no failed section recorded: nothing to run (bash tests/deploy/run.sh runs everything)"; exit 0; };;
  --from) f=0; for s in $ALL; do [ "$s" = "${2:-}" ] && f=1; [ $f = 1 ] && RUN="$RUN$s "; done
    [ -n "$RUN" ] || { echo "unknown section '${2:-}' (sections: $ALL)"; exit 2; };;
  "") RUN=$ALL;;
  *) for s in "$@"; do case " $ALL " in *" $s "*) RUN="$RUN$s ";; *) echo "unknown section '$s' (sections: $ALL)"; exit 2;; esac; done;;
esac

# ---- one run at a time; clean up after a run that was killed
reap() { local oT w p; oT=$(cat "$STATE/lock/T" 2>/dev/null) || return 0; [ -n "$oT" ] && [ -d "$oT" ] || return 0
  for w in "$oT"/*/fake/*.winpid; do [ -f "$w" ] && taskkill //F //PID "$(cat "$w")" >/dev/null 2>&1; done
  for p in "$oT"/*/fake/*.pid; do [ -f "$p" ] && kill "$(cat "$p")" 2>/dev/null; done
  rm -rf "$oT"; echo "note: cleaned up after an earlier run that was stopped"; }
if ! mkdir "$STATE/lock" 2>/dev/null; then
  op=$(cat "$STATE/lock/pid" 2>/dev/null || true)
  if [ -n "$op" ] && kill -0 "$op" 2>/dev/null; then echo "another deploy test run is going (pid $op): wait for it, or stop it first"; exit 3; fi
  reap; rm -rf "$STATE/lock"; mkdir "$STATE/lock" || { echo "cannot take the test lock $STATE/lock"; exit 3; }
fi
T=$(mktemp -d); command -v cygpath >/dev/null && T=$(cygpath -m "$T")
echo $$ > "$STATE/lock/pid"; echo "$T" > "$STATE/lock/T"
stop_all() { local f r; for f in $T/*/fake/*.pid; do [ -f "$f" ] || continue; r=${f%/fake/*}; IMPYAR_ROOT=$r systemctl stop "clinic@$(basename $f .pid)"; done; }
cleanup() { stop_all; rm -rf "$T"; rm -rf "$STATE/lock"; }
trap cleanup EXIT; trap 'echo "stopped"; exit 130' INT TERM HUP

# Git Bash on Windows: ln -s makes a COPY unless told otherwise; the server (Linux) makes real links, and the scripts check them
command -v cygpath >/dev/null && export MSYS=winsymlinks:nativestrict
export REAL_CURL=$(command -v curl) PATH="$HERE/fake/bin:$PATH" MIN_FREE=0 MIN_SIZE=10
export HEALTH_STEP=0.2 RETRY_WAIT=0.2 LOG_SETTLE=0      # the fake services answer at once: no need for the server's long waits
PORTBASE=$(( 21000 + RANDOM % 20000 ))

# ---- check helpers (results go to a file per section: a section runs in its own process)
OUT=""; RC=0; RES=/dev/null
ok() { echo ok >> $RES; echo "ok    $1"; }
bad() { echo FAIL >> $RES; echo "FAIL  $1"; [ -n "$OUT" ] && printf '%s\n' "$OUT" | sed 's/^/        | /' | tail -n 25; }
run() { OUT=$(timeout -k 5 "${STEP_TIMEOUT:-300}" "$@" 2>&1); RC=$?
  [ $RC = 124 ] || [ $RC = 137 ] && OUT="$OUT
(stopped: still running after ${STEP_TIMEOUT:-300} s)"; return 0; }
want_rc() { [ "$RC" = "$1" ] && ok "$2" || bad "$2 (exit $RC, want $1)"; }
want() { printf '%s' "$OUT" | grep -qF -- "$1" && ok "$2" || bad "$2 (no '$1')"; }
is() { [ "$1" = "$2" ] && ok "$3" || bad "$3 (got '$1', want '$2')"; }
dbq() { sqlite3 "$IMPYAR_ROOT/opt/clinics/$1/data/clinic.db" "$2"; }
md5() { md5sum "$1" | cut -d' ' -f1; }
unblock() { rm -f $R/$1/deploy/BLOCKED $IMPYAR_ROOT/etc/systemd/system/clinic@$1.service.d/zz-deploy-blocked.conf; }
files30() { local i s="delete from files;"; for i in $(seq 1 30); do s="$s insert into files values ('d$i','x');"; done; printf '%s' "$s"; }
waitup() { # until each named fake service answers (no fixed sleep)
  local k p i; for k in "$@"; do p=$(grep '^PORT=' $IMPYAR_ROOT/etc/clinics/$k.env | cut -d= -f2)
    for i in $(seq 1 100); do curl -s -m 1 -o /dev/null http://127.0.0.1:$p/health && break; sleep 0.1; done; done; }
mkinst() { # name port [marker]
  local k=$1 d=$IMPYAR_ROOT/opt/clinics/$1
  mkdir -p $d/app $d/data $d/backups $IMPYAR_ROOT/etc/clinics $IMPYAR_ROOT/fake
  printf 'PORT=%s\nHOST=127.0.0.1\nAPP_DIR=/opt/clinics/%s/app\nDB_FILE=/opt/clinics/%s/data/clinic.db\n' $2 $k $k > $IMPYAR_ROOT/etc/clinics/$k.env
  [ -n "${3:-}" ] && { mkdir -p $d/deploy; echo $3 > $d/deploy/ENV; }
  echo "// app v0" > $d/app/worker.js
  sqlite3 $d/data/clinic.db "create table plans (id text primary key, name text, total real, status text, data text, updatedAt text);
    create table pays (id text primary key, plan text, amount integer, st text, meth text, upd text);
    create table exp (id text primary key, amount integer, del integer);
    create table fin_line (id text primary key, dr integer, cr integer, rec integer);
    create table fin_fee (a text, b text, amount integer, primary key (a, b));
    create table users (id text primary key, name text, upd text);
    create table files (id text primary key, name text);
    create table kv (k text, v text);
    insert into plans values ('p1','a',1000,'open','{}','t1'),('p2','b',2000,'open','{}','t1'),('p3','c',0,'queue','{}','t1');
    insert into pays values ('y1','p1',400,'ok','cash','u1'),('y2','p2',500,'ok','card','u1');
    insert into exp values ('e1',70,0); insert into fin_line values ('f1',9,0,0); insert into fin_fee values ('x','y',5),('x','z',6);
    insert into users values ('s1','x','u1'); insert into kv values ('a','1'); $(files30)"
  systemctl start clinic@$k
}
fresh() { # a new fake server for a section: staging (marked), dev (marked), demo (NOT marked: today's dev site folder)
  export IMPYAR_ROOT=$T/$1; R=$IMPYAR_ROOT/opt/clinics; local b=$((PORTBASE+$2))
  mkinst staging $b staging; mkinst dev $((b+1)) dev; mkinst demo $((b+2)); waitup staging dev demo; }
build() { local f=$T/worker-$1.mjs; printf '// app %s\n%s\n' "$1" "${2:-}" > $f; echo $f; }
dep() { local f; f=$(build "$2" "${3:-}"); run bash $S/deploy.sh "$1" "$2" "$(md5 $f)" "$f"; }
blocked_case() { # env version marker-lines label reason : the new code does something bad → exit 1, BLOCKED, code back
  local L; L=$(md5 $R/$1/app/worker.js); dep "$1" "$2" "$3"; want_rc 1 "$4: exit 1"; want "$5" "$4: reason '$5'"
  [ -f $R/$1/deploy/BLOCKED ] && ok "$4: BLOCKED" || bad "$4: BLOCKED"
  is "$(md5 $R/$1/app/worker.js)" "$L" "$4: previous code runs"; }
mkroot() { # the root site as it is today: impyar-root serving impyar.ir + www with the shared certificate
  local NG=$IMPYAR_ROOT/etc/nginx; mkdir -p $NG/sites-available $NG/sites-enabled $IMPYAR_ROOT/etc/letsencrypt/live/impyar.ir $IMPYAR_ROOT/etc/letsencrypt/renewal
  echo cert > $IMPYAR_ROOT/etc/letsencrypt/live/impyar.ir/fullchain.pem; echo key > $IMPYAR_ROOT/etc/letsencrypt/live/impyar.ir/privkey.pem; echo conf > $IMPYAR_ROOT/etc/letsencrypt/renewal/impyar.ir.conf
  printf 'server {\n  listen 443 ssl;\n  server_name impyar.ir www.impyar.ir;\n  ssl_certificate /etc/letsencrypt/live/impyar.ir/fullchain.pem; # managed by Certbot\n  ssl_certificate_key /etc/letsencrypt/live/impyar.ir/privkey.pem; # managed by Certbot\n  include /etc/letsencrypt/options-ssl-nginx.conf;\n  root /var/www/soon;\n}\nserver {\n  listen 80;\n  server_name impyar.ir www.impyar.ir;\n  return 301 https://$host$request_uri;\n}\n' > $NG/sites-available/impyar-root
  ln -sf $NG/sites-available/impyar-root $NG/sites-enabled/impyar-root; }

# ---- sections (each from a fresh fake server)
s_deploy() { fresh r-deploy 0
echo "== deploy"
dep staging 1.0.2; want_rc 0 "good deploy"; want DEPLOY-DONE "good deploy: DEPLOY-DONE"; want "data check: no money entry lost" "good deploy: data check"
grep -q '^NEW_MD5=' $R/staging/deploy/last-deploy.env && ok "good deploy: rollback point recorded" || bad "rollback point"
is "$(dbq staging 'select sum(amount) from pays')" 900 "good deploy: database not written"
printf '%s' "$OUT" | grep -qE '\b(900|2000|1000)\b' && bad "public output shows amounts" || ok "public output: no counts or amounts"
F=$(build 1.0.2); run bash $S/deploy.sh staging 1.0.2 "$(md5 $F)" "$F"; want_rc 0 "same build again"; want "nothing to do" "same build again: nothing to do"
rm -f $R/staging/deploy/deployed.md5; F=$(build 1.0.2); run bash $S/deploy.sh staging 1.0.2 "$(md5 $F)" "$F"
want "running every check again" "interrupted deploy: checks run again"; want DEPLOY-DONE "interrupted deploy: done after the checks"
# interrupted after the install: attempt.env names the real previous version
A=$(md5 $R/staging/app/worker.js); cp $R/staging/app/worker.js $T/prevA.js; F=$(build 1.0.3)
cp $F $R/staging/app/worker.js; printf 'A_TS=x\nA_MD5=%s\nA_PREV=%s\nA_WB=%s\n' "$(md5 $F)" "$A" "$T/prevA.js" > $R/staging/deploy/attempt.env
run bash $S/deploy.sh staging 1.0.3 "$(md5 $F)" "$F"; want_rc 0 "interrupted after install: deployed"
is "$(grep '^PREV_MD5=' $R/staging/deploy/last-deploy.env | cut -d= -f2)" "$A" "interrupted after install: rollback point = the real previous version"
F=$(build 1.0.1); run bash $S/deploy.sh staging 1.0.1 "$(md5 $F)" "$F" 100; want_rc 0 "build with a time: deployed"
F=$(build 1.0.0); run bash $S/deploy.sh staging 1.0.0 "$(md5 $F)" "$F" 50; want_rc 1 "older build than the installed one: refused"; want "older than the one installed" "older build: reason"
dep staging 1.0.4; want_rc 0 "deploy back to a current build"

echo "== unhealthy → code rolled back"
L=$(md5 $R/staging/app/worker.js)
dep staging 1.0.5 "// FAKE_CRASH"; want_rc 1 "crash: exit 1"; want "rolled back: the previous version runs again" "crash: code rolled back"
is "$(md5 $R/staging/app/worker.js)" "$L" "crash: previous md5 live"
dep staging 1.0.5 "// FAKE_HEALTH500"; want_rc 1 "HTTP 500 is not healthy"
dep staging 1.0.5 "// FAKE_LOGERR"; want_rc 1 "error in the service log: exit 1"; want "errors in the service log" "log error: reported"
is "$(md5 $R/staging/app/worker.js)" "$L" "log error: previous md5 live"
F=$(build 1.0.5); run env TEST_BREAK=1 bash $S/deploy.sh staging 1.0.5 "$(md5 $F)" "$F"; want_rc 1 "broken file after install: rolled back"
blocked_case staging 1.0.6 "// FAKE_SQL=update pays set amount=amount+1 where id='y1'
// FAKE_CRASH" "crash after changing money" "money entries changed without an edit"
unblock staging; dbq staging "update pays set amount=400 where id='y1'"

echo "== user work right after the start: no false alarm"
F=$(build 1.0.7); run env TEST_SQL="insert into pays values ('y3','p1',50,'ok','cash','u2'); update pays set amount=450, upd='u2' where id='y1'; update plans set total=1100, updatedAt='t2' where id='p1'; delete from plans where id='p3'; update users set name='z' where id='s1'; delete from files where id='d1'" bash $S/deploy.sh staging 1.0.7 "$(md5 $F)" "$F"
want_rc 0 "new payment, edits with a new stamp, plan without payments deleted, one file removed"; want "normal user work" "user work: only a note"
}

s_data() { fresh r-data 12
echo "== the new code changes data → code rolled back, backup kept, BLOCKED, database NOT restored"
blocked_case staging 1.0.8 "// FAKE_SQL=update pays set amount=amount*2 where id='y2'" "payment amount changed (no new stamp)" "money entries changed without an edit"
ls $R/staging/backups/keep-1.0.8-*.db >/dev/null 2>&1 && ok "backup kept (keep-*)" || bad "backup kept"
is "$(dbq staging "select amount from pays where id='y2'")" 1000 "the deploy did not restore the database (the owner decides)"
grep -q 'keep-1.0.8' $R/staging/deploy/BLOCKED && ok "BLOCKED names the kept backup" || bad "BLOCKED names the kept backup"
dep staging 1.0.9; want_rc 1 "next deploy refused while BLOCKED"; want "blocked since an earlier deploy" "BLOCKED: reason"
run bash $S/preflight.sh staging; want_rc 1 "preflight fails while BLOCKED"
run bash $S/rollback.sh staging all; want_rc 1 "rollback-all refused while BLOCKED (would restore an older database)"
unblock staging; dbq staging "update pays set amount=500 where id='y2'"
blocked_case staging 1.0.10 "// FAKE_SQL=update pays set st='del' where id='y2'" "payment soft-deleted" "money entries changed"; unblock staging; dbq staging "update pays set st='ok' where id='y2'"
blocked_case staging 1.0.11 "// FAKE_SQL=update pays set plan='p2' where id='y1'" "payment moved to another plan" "money entries changed"; unblock staging; dbq staging "update pays set plan='p1' where id='y1'"
blocked_case staging 1.0.12 "// FAKE_SQL=update plans set total=1 where id='p2'" "plan total changed (no new updatedAt)" "money entries changed"; unblock staging; dbq staging "update plans set total=2000 where id='p2'"
blocked_case staging 1.0.13 "// FAKE_SQL=update fin_line set rec=1" "fin row changed (table without a stamp)" "money entries changed"; unblock staging; dbq staging "update fin_line set rec=0"
blocked_case staging 1.0.14 "// FAKE_SQL=delete from fin_fee where b='y'" "fin row lost (composite key)" "money entries lost"; unblock staging; dbq staging "insert into fin_fee values ('x','y',5)"
blocked_case staging 1.0.15 "// FAKE_SQL=update exp set del=1" "expense voided by the new code" "money entries changed"; unblock staging; dbq staging "update exp set del=0"
blocked_case staging 1.0.16 "// FAKE_SQL=insert into pays select 'n'||id, plan, amount, st, meth, upd from (select * from pays union all select 'z'||id,plan,amount,st,meth,upd from pays union all select 'w'||id,plan,amount,st,meth,upd from pays)" "payments invented" "money entries added"
unblock staging; dbq staging "delete from pays where id like 'n%'"
blocked_case staging 1.0.17 "// FAKE_SQL=delete from pays where id='y1'" "payment lost" "money entries lost"; unblock staging; dbq staging "insert into pays values ('y1','p1',450,'ok','cash','u2')"
blocked_case staging 1.0.18 "// FAKE_SQL=delete from files" "patient files table emptied" "a table was emptied"; unblock staging
dbq staging "$(files30)"
blocked_case staging 1.0.19 "// FAKE_SQL=delete from files where id <> 'd1' and id <> 'd2'" "most patient files lost" "many rows lost"; unblock staging
dbq staging "$(files30)"
blocked_case staging 1.0.20 "// FAKE_SQL=drop table kv" "a table dropped" "a table of the backup is missing"; unblock staging; dbq staging "create table kv (k text, v text)"
dep staging 1.0.21 "// FAKE_SQL=delete from kv"; want_rc 0 "a few rows of a non-money table removed: only a note"
dep staging 1.0.22; want_rc 0 "staging back on a clean build"
}

s_dbmissing() { fresh r-dbmissing 15
echo "== database missing / emptied / unreadable, failed backup"
cp $R/dev/data/clinic.db $T/dev.db
dep dev 1.1.0; want_rc 0 "dev first deploy"
mv $R/dev/data/clinic.db $T/dev-gone.db; L=$(md5 $R/dev/app/worker.js)
dep dev 1.1.1; want_rc 1 "missing database: exit 1"; want "blocked from starting" "missing database: service blocked"; want "daemon-reload" "missing database: recovery steps include daemon-reload"
[ -f $IMPYAR_ROOT/etc/systemd/system/clinic@dev.service.d/zz-deploy-blocked.conf ] && ok "missing database: systemd drop-in written" || bad "drop-in"
is "$(systemctl is-active clinic@dev)" inactive "missing database: service stopped"
systemctl start clinic@dev; is "$(systemctl is-active clinic@dev)" inactive "missing database: service refuses to start"
is "$(md5 $R/dev/app/worker.js)" "$L" "missing database: nothing installed"
run bash $S/rollback.sh dev code; want_rc 1 "rollback refused while the service is blocked"
unblock dev; mv $T/dev-gone.db $R/dev/data/clinic.db; systemctl start clinic@dev; waitup dev
L=$(md5 $R/dev/app/worker.js); dep dev 1.1.2 "// FAKE_RMDB"; want_rc 1 "database file gone after the install: exit 1"
is "$(md5 $R/dev/app/worker.js)" "$L" "database gone after the install: previous code put back"
is "$(systemctl is-active clinic@dev)" inactive "database gone after the install: service stopped and blocked"
unblock dev; mv $R/dev/data/clinic.db.moved $R/dev/data/clinic.db; systemctl start clinic@dev; waitup dev
dbq dev "delete from pays; delete from plans"; dep dev 1.1.3; want_rc 1 "emptied database (had data): blocked"
unblock dev; cp $T/dev.db $R/dev/data/clinic.db; systemctl start clinic@dev; waitup dev
rm -f $R/dev/deploy/last-plans; dbq dev "delete from pays; delete from plans"; dep dev 1.1.4; want_rc 1 "0 plans and no record: stop"
want "nothing changed" "0 plans and no record: nothing changed"; is "$(systemctl is-active clinic@dev)" active "0 plans and no record: service left running"
cp $T/dev.db $R/dev/data/clinic.db; systemctl restart clinic@dev; waitup dev
F=$(build 1.1.5); run env FAKE_SQLITE_FAIL=".backup" bash $S/deploy.sh dev 1.1.5 "$(md5 $F)" "$F"; want_rc 1 "failed backup: exit 1"; want "nothing changed" "failed backup: nothing changed"
ls $R/dev/backups/deploy-1.1.5-*.db >/dev/null 2>&1 && bad "failed backup left a file" || ok "failed backup: no half backup left"
is "$(systemctl is-active clinic@dev)" active "failed backup: service started again"
F=$(build 1.1.6); run env FAKE_SQLITE_FAIL="attach" bash $S/deploy.sh dev 1.1.6 "$(md5 $F)" "$F"; want_rc 1 "data check cannot run: treated as BAD"; unblock dev
F=$(build 1.1.7); run env FAKE_SQLITE_FAIL="select count(*) from plans" bash $S/deploy.sh dev 1.1.7 "$(md5 $F)" "$F"; want_rc 1 "unreadable database: stop before anything"
}

s_demo_rollback() { fresh r-demo 18
dep staging 1.0.22; want_rc 0 "staging on a checked build (demo takes only what staging runs)"
echo "== instance marker and demo = staging"
dep demo 1.0.2; want_rc 1 "demo folder not marked (today it is the dev site): refused"; want "no instance marked 'demo'" "demo: reason"
is "$(md5 $R/demo/app/worker.js)" "$(echo '// app v0' | md5sum | cut -d' ' -f1)" "demo: untouched"
dep production 1.0.2; want_rc 1 "production not set up: refused"
mkdir -p $R/demo/deploy; echo demo > $R/demo/deploy/ENV
dep demo 9.9.9; want_rc 1 "demo with a build staging does not run: refused"; want "not what staging runs" "demo: reason"
cp $R/staging/app/worker.js $T/stg.mjs
touch $R/staging/deploy/attempt.env
run bash $S/deploy.sh demo 1.0.22 "$(md5 $T/stg.mjs)" "$T/stg.mjs"; want_rc 1 "demo while staging's deploy of it is unfinished: refused"; want "did not finish" "unfinished staging: reason"
rm -f $R/staging/deploy/attempt.env; cp $R/staging/deploy/deployed.md5 $T/stg.dmd5; echo other > $R/staging/deploy/deployed.md5
run bash $S/deploy.sh demo 1.0.22 "$(md5 $T/stg.mjs)" "$T/stg.mjs"; want_rc 1 "demo while staging has not recorded it as done: refused"
cp $T/stg.dmd5 $R/staging/deploy/deployed.md5
run bash $S/deploy.sh demo 1.0.22 "$(md5 $T/stg.mjs)" "$T/stg.mjs"; want_rc 0 "demo with the staging build: deployed"
run bash $S/deploy.sh staging 1.0.2 0123456789abcdef0123456789abcdef /nonexistent; want_rc 1 "no uploaded file: refused"
run bash $S/deploy.sh staging '1.0;rm -rf /' 0123456789abcdef0123456789abcdef x; want_rc 2 "bad version text: refused"

echo "== rollback"
dep dev 1.2.0; want_rc 0 "dev deploy before rollback tests"
P=$(grep '^PREV_MD5=' $R/dev/deploy/last-deploy.env | cut -d= -f2)
dbq dev "insert into pays values ('y9','p1',11,'ok','cash','u9')"
run bash $S/rollback.sh dev code; want_rc 0 "rollback-code"; is "$(md5 $R/dev/app/worker.js)" "$P" "rollback-code: previous md5"
is "$(dbq dev "select count(*) from pays where id='y9'")" 1 "rollback-code: database untouched"
run bash $S/rollback.sh dev code; want_rc 1 "rollback twice refused"
dep dev 1.2.0; want_rc 1 "the rolled-back build again (same commit, e.g. a tablet push): refused"; want "was rolled back" "rolled-back build: reason"
is "$(md5 $R/dev/app/worker.js)" "$P" "rolled-back build: the previous version still runs"
F=$(build 1.2.0); run bash $S/deploy.sh dev 1.2.0 "$(md5 $F)" "$F" 5; want_rc 1 "the same build from a newer commit (docs only): refused"
run env FORCE=1 bash $S/deploy.sh dev 1.2.0 "$(md5 $F)" "$F" 5; want_rc 0 "the rolled-back build with FORCE=1: deployed"
dep dev 1.2.1; want_rc 0 "dev deploy before rollback-all"; dbq dev "insert into pays values ('y8','p1',12,'ok','cash','u9')"
BD=$(grep '^BDB=' $R/dev/deploy/last-deploy.env | cut -d= -f2); touch -d '3 days ago' "$BD"
run bash $S/rollback.sh dev all; want_rc 1 "rollback-all of a deploy 3 days old: refused"; want "hours ago" "old rollback-all: reason"
touch "$BD"; run bash $S/rollback.sh dev all; want_rc 0 "rollback-all"
is "$(dbq dev "select count(*) from pays where id='y8'")" 0 "rollback-all: database from before the deploy"
S8=$(ls $R/dev/backups/before-rollback-1.2.1-*.db 2>/dev/null | head -1)
[ -n "$S8" ] && [ "$(sqlite3 $S8 "select count(*) from pays where id='y8'")" = 1 ] && ok "rollback-all: safety copy holds the entry made after the deploy" || bad "safety copy"
is "$(systemctl is-active clinic@dev)" active "rollback-all: service active"
run bash $S/rollback.sh demo code; want_rc 0 "rollback of demo uses its own record"

echo "== preflight"
run bash $S/preflight.sh staging; want_rc 0 "preflight staging OK"; want "PREFLIGHT OK" "preflight: OK line"
run bash $S/preflight.sh production; want_rc 1 "preflight production: not set up"
}

s_rename() {
echo "== rename (one time): demo → dev, demostg → staging"
export IMPYAR_ROOT=$T/root2; R=$IMPYAR_ROOT/opt/clinics
mkinst demo $((PORTBASE+5)); mkinst demostg $((PORTBASE+6))
NG=$IMPYAR_ROOT/etc/nginx; mkdir -p $NG/sites-available $NG/sites-enabled
printf 'server {\n  server_name test.impyar.ir;\n  location / {\n    proxy_pass http://127.0.0.1:%s;\n    proxy_set_header X-Real-IP $remote_addr;\n  }\n}\nserver {\n  listen 443 ssl;\n  server_name test.impyar.ir;\n    location / {\n      proxy_pass http://127.0.0.1:%s;\n    }\n}\n' $((PORTBASE+5)) $((PORTBASE+5)) > $NG/sites-available/clinic-test
# clinic-demostg as certbot left it after the staging certificate was issued on it (443 block + http→https redirect)
printf 'server {\n  server_name staging.impyar.ir;\n  location / {\n    proxy_pass http://127.0.0.1:%s;\n    proxy_set_header X-Real-IP $remote_addr;\n  }\n  listen 443 ssl; # managed by Certbot\n  ssl_certificate /etc/letsencrypt/live/staging.impyar.ir/fullchain.pem; # managed by Certbot\n}\nserver {\n  if ($host = staging.impyar.ir) {\n    return 301 https://$host$request_uri;\n  } # managed by Certbot\n  listen 80;\n  server_name staging.impyar.ir;\n  return 404; # managed by Certbot\n}\n' $((PORTBASE+6)) > $NG/sites-available/clinic-demostg
ln -s $NG/sites-available/clinic-test $NG/sites-enabled/clinic-test; ln -s $NG/sites-available/clinic-demostg $NG/sites-enabled/clinic-demostg
waitup demo demostg
run bash $S/rename-to-dev-staging.sh check; want_rc 0 "rename check"; want "CHECK OK" "rename check: nothing changed"
want "clinic-demostg already has the certificate staging.impyar.ir" "rename check: sees the staging certificate already issued"
[ -d $R/demo ] && [ ! -e $R/dev ] && ok "rename check: no folder moved" || bad "rename check moved something"
run env FAKE_CERTBOT_FAIL=1 bash $S/rename-to-dev-staging.sh run; want_rc 0 "rename run (certificates fail)"
is "$(cat $R/dev/deploy/ENV)/$(cat $R/staging/deploy/ENV)" dev/staging "rename: instances marked dev / staging"
[ ! -e $R/demo ] && [ ! -e $R/demostg ] && ok "rename: old folders gone" || bad "old folders"
is "$(sqlite3 $R/dev/data/clinic.db 'select sum(amount) from pays')" 900 "rename: data same"
is "$(systemctl is-active clinic@dev)/$(systemctl is-active clinic@staging)" active/active "rename: services active"
[ -f $IMPYAR_ROOT/fake/dev.enabled ] && [ ! -f $IMPYAR_ROOT/fake/demo.enabled ] && ok "rename: clinic@dev enabled, clinic@demo disabled" || bad "enable/disable"
is "$(cat $R/dev/deploy/last-plans)" 3 "rename: last-plans recorded"
[ ! -e $NG/sites-enabled/clinic-demostg ] && [ -e $NG/sites-enabled/clinic-staging ] && ok "rename: clinic-demostg disabled, clinic-staging enabled" || bad "nginx links"
grep -q 'live/staging.impyar.ir/' $NG/sites-available/clinic-staging && grep -q 'return 301 https' $NG/sites-available/clinic-staging && ok "rename: clinic-staging keeps the certbot 443 block and redirect" || bad "rename: certbot edits of clinic-demostg lost"
grep -q 'CF-Connecting-IP' $NG/sites-available/clinic-staging && ok "rename: clinic-staging passes CF-Connecting-IP" || bad "CF-Connecting-IP"
grep -q -- '-d staging.impyar.ir' $IMPYAR_ROOT/fake/certbot.log && bad "rename: certbot run again for staging" || ok "rename: certbot not run again for staging (certificate kept)"
grep -q -- '-d dev.impyar.ir' $IMPYAR_ROOT/fake/certbot.log && ok "rename: certbot asked for the dev certificate" || bad "dev certificate not asked"
grep -q "127.0.0.1:$((PORTBASE+5))" $NG/sites-available/clinic-dev && ok "rename: clinic-dev uses the port from dev.env" || bad "clinic-dev port"
grep -q 'return 301' $NG/sites-available/clinic-test && bad "rename: clinic-test changed" || ok "rename: clinic-test left as it is (no redirect; the owner deletes test later)"
run bash $S/rename-to-dev-staging.sh run; want_rc 0 "rename run again: safe"; want "already done" "rename run again: skips the moves"
dep dev 1.3.0; want_rc 0 "deploy to dev after the rename"
# a run that stopped after the move but before its last steps: the next run finishes them
export IMPYAR_ROOT=$T/root3; R=$IMPYAR_ROOT/opt/clinics; mkdir -p $IMPYAR_ROOT/etc/nginx/sites-available $IMPYAR_ROOT/etc/nginx/sites-enabled
mkinst dev $((PORTBASE+7)) dev; mkinst staging $((PORTBASE+8)) staging
cp $IMPYAR_ROOT/etc/clinics/dev.env $IMPYAR_ROOT/etc/clinics/demo.env; cp $T/root2/etc/nginx/sites-available/clinic-test $IMPYAR_ROOT/etc/nginx/sites-available/
cp $T/root2/etc/nginx/sites-available/clinic-staging $IMPYAR_ROOT/etc/nginx/sites-available/
run env FAKE_CERTBOT_FAIL=1 bash $S/rename-to-dev-staging.sh run; want_rc 0 "rename after a half-done run"; want "last steps done" "rename: last steps finished"
[ ! -f $IMPYAR_ROOT/etc/clinics/demo.env ] && [ -f $IMPYAR_ROOT/fake/dev.enabled ] && ok "rename: old env put away, dev enabled" || bad "half-done finish"
for f in $IMPYAR_ROOT/fake/*.pid; do systemctl stop "clinic@$(basename $f .pid)"; done
}

s_production() {
echo "== setup production (one time): impyar.ir = a copy of staging"
export IMPYAR_ROOT=$T/r-production; R=$IMPYAR_ROOT/opt/clinics; NG=$IMPYAR_ROOT/etc/nginx; PP=$((PORTBASE+9)); SP=$((PORTBASE+21))
mkinst staging $SP staging; mkinst dev $((PORTBASE+22)) dev; waitup staging dev
dep staging 1.3.1; want_rc 0 "staging on a checked build (production is a copy of it)"; mkroot
mkdir -p $R/staging/data/files; echo scan > $R/staging/data/files/a.txt
SM=$(md5 $R/staging/app/worker.js); SSUM=$(sqlite3 $R/staging/data/clinic.db 'select sum(amount), count(*) from pays')
cp $NG/sites-available/impyar-root $T/root.bak; sed -i 's/server_name impyar.ir www.impyar.ir;/server_name impyar.ir www.impyar.ir demo.impyar.ir;/' $NG/sites-available/impyar-root
run bash $S/setup-production.sh check $PP; want_rc 1 "setup production: root file also serves another name → stop"; cp $T/root.bak $NG/sites-available/impyar-root
run bash $S/setup-production.sh check $SP; want_rc 1 "setup production: port of staging → stop"
run bash $S/setup-production.sh check $PP; want_rc 0 "setup production check"; want "CHECK OK" "setup production check: nothing changed"
[ ! -e $R/production ] && [ -L $NG/sites-enabled/impyar-root ] && ok "setup production check: nothing created" || bad "setup production check changed something"
run env SKIP_NGINX_CHECK=1 bash $S/setup-production.sh run $PP; want_rc 0 "setup production run"; want SETUP-PRODUCTION-DONE "setup production: done"
is "$(cat $R/production/deploy/ENV)" production "setup production: instance marked production"
is "$(systemctl is-active clinic@production)/$(systemctl is-active clinic@staging)" active/active "setup production: production and staging active"
is "$(md5 $R/production/app/worker.js)" "$SM" "setup production: worker = the one staging runs"
is "$(sqlite3 $R/production/data/clinic.db 'select sum(amount), count(*) from pays')" "$SSUM" "setup production: data = the copy of staging"
is "$(sqlite3 $R/staging/data/clinic.db 'select sum(amount), count(*) from pays')" "$SSUM" "setup production: staging data unchanged"
[ -f $R/production/data/files/a.txt ] && ok "setup production: other data files copied" || bad "data files"
grep -qx "PORT=$PP" $IMPYAR_ROOT/etc/clinics/production.env && ! grep -q /opt/clinics/staging $IMPYAR_ROOT/etc/clinics/production.env && ok "setup production: env has its own port and paths" || bad "production env"
[ -L $NG/sites-enabled/clinic-production ] && [ ! -e $NG/sites-enabled/impyar-root ] && [ -f $NG/sites-available/impyar-root ] && ok "setup production: clinic-production on, impyar-root off (file kept)" || bad "nginx links"
grep -q "127.0.0.1:$PP" $NG/sites-available/clinic-production && grep -q 'live/impyar.ir/fullchain.pem' $NG/sites-available/clinic-production && ok "setup production: proxies to its port with the shared certificate" || bad "clinic-production content"
[ -f $IMPYAR_ROOT/fake/production.enabled ] && ok "setup production: clinic@production enabled" || bad "enabled"
run env SKIP_NGINX_CHECK=1 bash $S/setup-production.sh run $PP; want_rc 0 "setup production again: safe"; want "already set up" "setup production again: nothing to do"
cp $R/staging/app/worker.js $T/stg2.mjs; run bash $S/deploy.sh production "1.3;x" "$(md5 $T/stg2.mjs)" "$T/stg2.mjs"; want_rc 2 "deploy production: bad version refused"
run bash $S/deploy.sh production 1.3.0 "$(md5 $T/stg2.mjs)" "$T/stg2.mjs"; want_rc 0 "deploy production of staging's build"; want "nothing to do" "deploy production: same build, nothing to do"
run bash $S/preflight.sh production; want_rc 0 "preflight production after setup"
# a failure after the start undoes everything (here: the copied worker is not healthy)
export IMPYAR_ROOT=$T/root4; R=$IMPYAR_ROOT/opt/clinics; NG=$IMPYAR_ROOT/etc/nginx
mkinst staging $((PORTBASE+10)) staging; echo '// FAKE_HEALTH500' > $R/staging/app/worker.js; mkroot; waitup staging
run env SKIP_NGINX_CHECK=1 bash $S/setup-production.sh run $((PORTBASE+11)); want_rc 1 "setup production, production not healthy: stop"; want "undone" "setup production failure: undone"
[ ! -e $R/production ] && [ ! -f $IMPYAR_ROOT/etc/clinics/production.env ] && [ -L $NG/sites-enabled/impyar-root ] && [ ! -e $NG/sites-enabled/clinic-production ] && ok "setup production failure: production removed, root site served as before" || bad "setup production undo"
ls -d $IMPYAR_ROOT/root/impyar-setup-production-*/production-folder.failed >/dev/null 2>&1 && ok "setup production failure: the folder kept aside, not deleted" || bad "folder kept aside"
}

mkcert() { # the shared impyar.ir certificate (a real one made here, so the script's openssl check runs): names $@
  local L=$IMPYAR_ROOT/etc/letsencrypt/live/impyar.ir san; san=$(printf 'DNS:%s,' "$@"); san=${san%,}
  MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -keyout $L/privkey.pem -out $L/fullchain.pem -days ${CERT_DAYS:-60} -subj /CN=impyar.ir -addext "subjectAltName=$san" >/dev/null 2>&1; }
mkdemoroot() { # today's server: impyar-root serves impyar.ir + www + demo (shared certificate covers demo); an old clinic-demo file, NOT enabled
  mkroot; mkcert impyar.ir www.impyar.ir demo.impyar.ir
  sed -i 's/server_name impyar.ir www.impyar.ir;/server_name impyar.ir www.impyar.ir demo.impyar.ir;/' $NG/sites-available/impyar-root
  printf 'server {\n  listen 80;\n  server_name demo.impyar.ir;\n  location / { proxy_pass http://127.0.0.1:%s; }\n}\n' "$1" > $NG/sites-available/clinic-demo; }
s_demo_setup() {
echo "== setup demo (one time): demo.impyar.ir = a copy of staging, impyar.ir / www untouched"
export IMPYAR_ROOT=$T/r-demosetup; R=$IMPYAR_ROOT/opt/clinics; NG=$IMPYAR_ROOT/etc/nginx; DP=$((PORTBASE+30)); SP=$((PORTBASE+31))
mkinst staging $SP staging; mkinst dev $((PORTBASE+32)) dev; waitup staging dev
dep staging 1.3.1; want_rc 0 "staging on a checked build (demo is a copy of it)"; mkdemoroot $((PORTBASE+32))
mkdir -p $R/staging/data/files; echo scan > $R/staging/data/files/a.txt
SM=$(md5 $R/staging/app/worker.js); SSUM=$(sqlite3 $R/staging/data/clinic.db 'select sum(amount), count(*) from pays')
export SKIP_NGINX_CHECK=1
dep demo 1.3.1; want_rc 1 "deploy demo before the setup: refused"; want "no instance marked 'demo'" "deploy demo before the setup: reason"
mkcert impyar.ir www.impyar.ir; run bash $S/setup-demo.sh check $DP; want_rc 1 "setup demo: certificate without demo.impyar.ir → stop"; want "does not cover demo.impyar.ir" "setup demo: certificate reason"
CERT_DAYS=3 mkcert impyar.ir www.impyar.ir demo.impyar.ir; run bash $S/setup-demo.sh check $DP; want_rc 1 "setup demo: certificate ends within 7 days → stop"
mkcert impyar.ir www.impyar.ir demo.impyar.ir
run bash $S/setup-demo.sh check $SP; want_rc 1 "setup demo: port of staging → stop"
ln -s $NG/sites-available/clinic-demo $NG/sites-enabled/clinic-demo; run bash $S/setup-demo.sh check $DP; want_rc 1 "setup demo: old clinic-demo enabled → stop"; rm -f $NG/sites-enabled/clinic-demo
printf 'server {\n  server_name x.impyar.ir demo.impyar.ir;\n}\n' > $NG/sites-available/other; ln -s $NG/sites-available/other $NG/sites-enabled/other
run bash $S/setup-demo.sh check $DP; want_rc 1 "setup demo: another enabled file serves demo → stop"; want "(other) also serves" "setup demo: names that file"; rm -f $NG/sites-enabled/other $NG/sites-available/other
cp $NG/sites-available/impyar-root $T/root-demo.bak; sed -i 's/^  server_name impyar.ir www.impyar.ir demo.impyar.ir;/  server_name impyar.ir www.impyar.ir;/; 0,/^server {/s//server {\n  server_name demo.impyar.ir;\n}\nserver {/' $NG/sites-available/impyar-root
run bash $S/setup-demo.sh check $DP; want_rc 1 "setup demo: impyar-root has a block for demo alone → stop"; cp $T/root-demo.bak $NG/sites-available/impyar-root
RM=$(md5 $NG/sites-available/impyar-root); OM=$(md5 $NG/sites-available/clinic-demo)
run bash $S/setup-demo.sh check $DP; want_rc 0 "setup demo check"; want "CHECK OK" "setup demo check: nothing changed"; want "only 'demo.impyar.ir' will be taken out" "setup demo check: says what changes in impyar-root"
[ ! -e $R/demo ] && is "$(md5 $NG/sites-available/impyar-root)/$(md5 $NG/sites-available/clinic-demo)" "$RM/$OM" "setup demo check: nothing created, nginx files the same"
run bash $S/setup-demo.sh run $DP; want_rc 0 "setup demo run"; want SETUP-DEMO-DONE "setup demo: done"
is "$(cat $R/demo/deploy/ENV)" demo "setup demo: instance marked demo"
is "$(systemctl is-active clinic@demo)/$(systemctl is-active clinic@staging)/$(systemctl is-active clinic@dev)" active/active/active "setup demo: demo, staging and dev active"
is "$(md5 $R/demo/app/worker.js)" "$SM" "setup demo: worker = the one staging runs"
is "$(sqlite3 $R/demo/data/clinic.db 'select sum(amount), count(*) from pays')" "$SSUM" "setup demo: data = the copy of staging"
is "$(sqlite3 $R/staging/data/clinic.db 'select sum(amount), count(*) from pays')" "$SSUM" "setup demo: staging data unchanged"
[ -f $R/demo/data/files/a.txt ] && ok "setup demo: other data files copied" || bad "setup demo: data files"
grep -qx "PORT=$DP" $IMPYAR_ROOT/etc/clinics/demo.env && ! grep -q /opt/clinics/staging $IMPYAR_ROOT/etc/clinics/demo.env && ok "setup demo: env has its own port and paths" || bad "demo env"
[ -L $NG/sites-enabled/clinic-demo ] && grep -q setup-demo.sh $NG/sites-available/clinic-demo && ok "setup demo: new clinic-demo enabled" || bad "clinic-demo link"
grep -q "127.0.0.1:$DP" $NG/sites-available/clinic-demo && grep -q 'live/impyar.ir/fullchain.pem' $NG/sites-available/clinic-demo && grep -q noindex $NG/sites-available/clinic-demo && ok "setup demo: proxies to its port, shared certificate, noindex" || bad "clinic-demo content"
grep -E 'server_name' $NG/sites-available/clinic-demo | grep -qvE 'server_name demo\.impyar\.ir;' && bad "setup demo: clinic-demo names more than demo" || ok "setup demo: clinic-demo serves demo.impyar.ir only"
[ -L $NG/sites-enabled/impyar-root ] && ok "setup demo: impyar-root still enabled" || bad "impyar-root link"
grep -q demo.impyar.ir $NG/sites-available/impyar-root && bad "setup demo: impyar-root still names demo" || ok "setup demo: demo taken out of impyar-root"
is "$(sed 's/ demo\.impyar\.ir;/;/' $T/root-demo.bak | md5sum | cut -d' ' -f1)" "$(md5 $NG/sites-available/impyar-root)" "setup demo: impyar-root otherwise byte-identical (impyar.ir / www untouched)"
is "$(md5 $(ls -d $IMPYAR_ROOT/root/impyar-setup-demo-*/ | head -1)clinic-demo.old)" "$OM" "setup demo: old clinic-demo kept aside, not deleted"
[ -f $IMPYAR_ROOT/fake/demo.enabled ] && ok "setup demo: clinic@demo enabled" || bad "enabled"
run bash $S/setup-demo.sh run $DP; want_rc 0 "setup demo again: safe"; want "already set up" "setup demo again: nothing to do"
cp $R/staging/app/worker.js $T/stg3.mjs; run bash $S/deploy.sh demo 1.3.1 "$(md5 $T/stg3.mjs)" "$T/stg3.mjs"; want_rc 0 "deploy demo of staging's build"; want "nothing to do" "deploy demo: same build, nothing to do"
dep demo 9.9.8; want_rc 1 "deploy demo of a build staging does not run: refused"
dep staging 1.3.2; want_rc 0 "staging takes a new build"
cp $R/staging/app/worker.js $T/stg4.mjs; M4=$(md5 $T/stg4.mjs); run bash $S/deploy.sh demo 1.3.2 "$M4" "$T/stg4.mjs"; want_rc 0 "deploy demo of the new staging build"; want "data check: no money entry lost" "deploy demo: data check"
is "$(md5 $R/demo/app/worker.js)" "$M4" "deploy demo: demo runs staging's new build"
run bash $S/preflight.sh demo; want_rc 0 "preflight demo after setup"
run bash $S/setup-production.sh check $((PORTBASE+33)); want_rc 0 "setup production check after setup demo (impyar-root serves only impyar.ir / www now)"
# a failure after the start undoes everything: demo away, impyar-root and the old clinic-demo as before
export IMPYAR_ROOT=$T/r-demofail; R=$IMPYAR_ROOT/opt/clinics; NG=$IMPYAR_ROOT/etc/nginx
mkinst staging $((PORTBASE+34)) staging; echo '// FAKE_HEALTH500' > $R/staging/app/worker.js; waitup staging; mkdemoroot 1
RM=$(md5 $NG/sites-available/impyar-root); OM=$(md5 $NG/sites-available/clinic-demo)
run bash $S/setup-demo.sh run $((PORTBASE+35)); want_rc 1 "setup demo, demo not healthy: stop"; want "undone" "setup demo failure: undone"
[ ! -e $R/demo ] && [ ! -f $IMPYAR_ROOT/etc/clinics/demo.env ] && [ ! -e $NG/sites-enabled/clinic-demo ] && ok "setup demo failure: demo removed" || bad "setup demo undo"
is "$(md5 $NG/sites-available/impyar-root)/$(md5 $NG/sites-available/clinic-demo)" "$RM/$OM" "setup demo failure: impyar-root and old clinic-demo as before"
ls -d $IMPYAR_ROOT/root/impyar-setup-demo-*/demo-folder.failed >/dev/null 2>&1 && ok "setup demo failure: the folder kept aside, not deleted" || bad "folder kept aside"
# a failure at the nginx step (after impyar-root was edited) also puts impyar-root back
echo '// app ok' > $R/staging/app/worker.js; systemctl restart clinic@staging; waitup staging
run env FAKE_NGINX_FAIL_AFTER=1 bash $S/setup-demo.sh run $((PORTBASE+35)); want_rc 1 "setup demo, nginx test fails with the new file: stop"
is "$(md5 $NG/sites-available/impyar-root)/$(md5 $NG/sites-available/clinic-demo)" "$RM/$OM" "setup demo nginx failure: impyar-root and old clinic-demo as before"
[ ! -e $R/demo ] && [ ! -e $NG/sites-enabled/clinic-demo ] && ok "setup demo nginx failure: demo removed" || bad "setup demo nginx undo"
unset SKIP_NGINX_CHECK
}

oldsite() { # an old enabled nginx file $1 serving names $2.. (an earlier clinic on that subdomain), to port 1
  local f=$1; shift; printf 'server {\n  listen 80;\n  server_name %s;\n  location / { proxy_pass http://127.0.0.1:1; }\n}\n' "$*" > $NG/sites-available/$f
  ln -s $NG/sites-available/$f $NG/sites-enabled/$f; }
s_clinic_setup() {
echo "== setup clinic (one time per clinic): <name>.impyar.ir = a NEW empty instance imp-<name>; production deploys update it"
export IMPYAR_ROOT=$T/r-clinic; R=$IMPYAR_ROOT/opt/clinics; NG=$IMPYAR_ROOT/etc/nginx; SP=$((PORTBASE+40)); PP=$((PORTBASE+41)); TP=$((PORTBASE+42)); KP=$((PORTBASE+43))
mkinst staging $SP staging; waitup staging; dep staging 1.3.1; want_rc 0 "staging on a checked build"; mkroot
export SKIP_NGINX_CHECK=1
run bash $S/setup-clinic.sh check taj $TP; want_rc 1 "setup clinic before production exists: stop"
run bash $S/setup-production.sh run $PP; want_rc 0 "production set up (the clinic takes its code)"
printf 'IMPORT_KEY=prodkey\nBACKUP_HASH=prodhash\n' >> $IMPYAR_ROOT/etc/clinics/production.env
PM=$(md5 $R/production/app/worker.js)
dep imp-taj 1.3.1; want_rc 1 "deploy imp-taj before its setup: refused"
run bash $S/setup-clinic.sh check staging $TP; want_rc 2 "setup clinic: a name of another site refused"
run bash $S/setup-clinic.sh check Taj $TP; want_rc 2 "setup clinic: a bad name refused"
run bash $S/setup-clinic.sh check taj $SP; want_rc 1 "setup clinic: port of staging → stop"
run bash $S/setup-clinic.sh check taj $PP; want_rc 1 "setup clinic: port of production → stop"
oldsite clinic-taj taj.impyar.ir; OM=$(md5 $NG/sites-available/clinic-taj)
run bash $S/setup-clinic.sh check taj $TP; want_rc 1 "setup clinic: an old enabled file serves the name → stop"; want "with 'takeover'" "setup clinic: says how to take it over"
run bash $S/setup-clinic.sh check taj $TP takeover; want_rc 0 "setup clinic check with takeover"; want "stops serving taj.impyar.ir" "setup clinic check: says what the takeover does"
oldsite other taj.impyar.ir x.impyar.ir
run bash $S/setup-clinic.sh check taj $TP takeover; want_rc 1 "setup clinic: old file serving the name AND others → stop even with takeover"; rm -f $NG/sites-enabled/other $NG/sites-available/other
run env FAKE_NODNS=1 bash $S/setup-clinic.sh run taj $TP takeover; want_rc 1 "setup clinic run without DNS: stop"; want "DNS of taj.impyar.ir" "setup clinic: DNS reason"
[ ! -e $R/imp-taj ] && [ -L $NG/sites-enabled/clinic-taj ] && [ ! -e $NG/sites-available/clinic-imp-taj ] && ok "setup clinic without DNS / check: nothing created, old file still enabled" || bad "setup clinic check changed something"
run bash $S/setup-clinic.sh run taj $TP takeover; want_rc 0 "setup clinic run (taj, takeover)"; want SETUP-CLINIC-DONE "setup clinic: done"
is "$(cat $R/imp-taj/deploy/ENV)" imp-taj "setup clinic: instance marked imp-taj"
is "$(systemctl is-active clinic@imp-taj)/$(systemctl is-active clinic@production)/$(systemctl is-active clinic@staging)" active/active/active "setup clinic: clinic, production and staging active"
is "$(md5 $R/imp-taj/app/worker.js)" "$PM" "setup clinic: worker = the one production runs"
is "$(dbq imp-taj 'select count(*) from plans')/$(dbq imp-taj "select count(*) from kv where k like 'pw:%'")" 0/0 "setup clinic: empty database, no password"
is "$(cat $R/imp-taj/deploy/last-plans)/$(cat $R/imp-taj/deploy/deployed.md5)" "0/$PM" "setup clinic: deploy records written"
EF=$IMPYAR_ROOT/etc/clinics/imp-taj.env
grep -qx "PORT=$TP" $EF && grep -qx "DB_FILE=/opt/clinics/imp-taj/data/clinic.db" $EF && ! grep -q /opt/clinics/production $EF && ok "setup clinic: env has its own port and paths" || bad "clinic env paths"
grep -qE '^IMPORT_KEY=[0-9a-f]{48}$' $EF && grep -qE '^BACKUP_HASH=[0-9a-f]{64}$' $EF && ! grep -q prodkey $EF && ! grep -q prodhash $EF && ok "setup clinic: its own new secrets (not production's)" || bad "clinic secrets"
[ -L $NG/sites-enabled/clinic-imp-taj ] && grep -q setup-clinic.sh $NG/sites-available/clinic-imp-taj && grep -q "127.0.0.1:$TP" $NG/sites-available/clinic-imp-taj && grep -q 'live/taj.impyar.ir/fullchain.pem' $NG/sites-available/clinic-imp-taj && grep -q noindex $NG/sites-available/clinic-imp-taj && ok "setup clinic: own nginx file, its port, own certificate, noindex" || bad "clinic nginx file"
grep -E 'server_name' $NG/sites-available/clinic-imp-taj | grep -qvE 'server_name taj\.impyar\.ir;' && bad "setup clinic: file names more than taj" || ok "setup clinic: file serves taj.impyar.ir only"
grep -q -- "--cert-name taj.impyar.ir" $IMPYAR_ROOT/fake/certbot.log && ok "setup clinic: certificate made by certbot certonly" || bad "certbot not called"
[ ! -e $NG/sites-enabled/clinic-taj ] && is "$(md5 $NG/sites-available/clinic-taj)" "$OM" "setup clinic takeover: old link off, old file unchanged"
ls $IMPYAR_ROOT/root/impyar-setup-imp-taj-*/clinic-taj.enabled-link >/dev/null 2>&1 && ok "setup clinic takeover: old link kept in the backup folder" || bad "old link kept"
[ -L $NG/sites-enabled/clinic-production ] && [ -f $IMPYAR_ROOT/fake/imp-taj.enabled ] && ok "setup clinic: production file still on, clinic@imp-taj enabled" || bad "links / enabled"
run bash $S/setup-clinic.sh run taj $TP; want_rc 0 "setup clinic again: safe"; want "already set up" "setup clinic again: nothing to do"
run bash $S/setup-clinic.sh check roshantalab $TP; want_rc 1 "setup clinic: port of the first clinic → stop"
NC=$(grep -c certonly $IMPYAR_ROOT/fake/certbot.log); mkdir -p $IMPYAR_ROOT/etc/letsencrypt/live/roshantalab.impyar.ir
MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -keyout $IMPYAR_ROOT/etc/letsencrypt/live/roshantalab.impyar.ir/privkey.pem -out $IMPYAR_ROOT/etc/letsencrypt/live/roshantalab.impyar.ir/fullchain.pem -days 60 -subj /CN=r -addext subjectAltName=DNS:roshantalab.impyar.ir >/dev/null 2>&1
run bash $S/setup-clinic.sh run roshantalab $KP; want_rc 0 "setup clinic run (roshantalab, certificate already there)"; want "valid, reused" "setup clinic: existing certificate reused"
is "$(grep -c certonly $IMPYAR_ROOT/fake/certbot.log)" "$NC" "setup clinic: no new certificate when one is valid"
run bash $S/preflight.sh imp-taj; want_rc 0 "preflight imp-taj (a new, empty clinic)"
# production deploys carry the clinics along
cp $R/staging/app/worker.js $T/c1.mjs; run bash $S/deploy-production.sh 1.3.1 "$(md5 $T/c1.mjs)" $T/c1.mjs; want_rc 0 "deploy production+clinics of the same build"; want "ALL CLINICS DONE (2)" "deploy production+clinics: both clinics looked at"
dep staging 1.3.2; want_rc 0 "staging takes a new build"
sqlite3 $R/imp-taj/data/clinic.db "insert into plans values ('t1','x',100,'open','{}','u1'); insert into pays values ('ty','t1',50,'ok','cash','u1')"; echo 1 > $R/imp-taj/deploy/last-plans
cp $R/staging/app/worker.js $T/c2.mjs; M2=$(md5 $T/c2.mjs); run bash $S/deploy-production.sh 1.3.2 "$M2" $T/c2.mjs; want_rc 0 "deploy production+clinics of a new build"
is "$(md5 $R/production/app/worker.js)/$(md5 $R/imp-taj/app/worker.js)/$(md5 $R/imp-roshantalab/app/worker.js)" "$M2/$M2/$M2" "deploy production+clinics: all three run the new build"
ls $R/imp-taj/backups/deploy-1.3.2-*.db >/dev/null 2>&1 && ok "deploy production+clinics: the clinic got its own backup" || bad "clinic backup"
is "$(dbq imp-taj 'select sum(amount) from pays')" 50 "deploy production+clinics: clinic data unchanged"
dep imp-taj 9.9.7; want_rc 1 "deploy of a build staging does not run to a clinic: refused"
echo "x" > $R/imp-roshantalab/deploy/BLOCKED; dep staging 1.3.3; cp $R/staging/app/worker.js $T/c3.mjs; M3=$(md5 $T/c3.mjs)
run bash $S/deploy-production.sh 1.3.3 "$M3" $T/c3.mjs; want_rc 1 "deploy production+clinics with one clinic blocked: exit 1"; want "FAILED clinics: imp-roshantalab" "deploy production+clinics: names the failed clinic"
is "$(md5 $R/production/app/worker.js)/$(md5 $R/imp-taj/app/worker.js)/$(md5 $R/imp-roshantalab/app/worker.js)" "$M3/$M3/$M2" "one clinic failing: production and the other clinic updated, it keeps its code"
rm -f $R/imp-roshantalab/deploy/BLOCKED
dep staging 1.3.4 "// FAKE_HEALTH500"; want_rc 1 "staging refuses a bad build"; cp $R/production/app/worker.js $T/c4.mjs
echo "// app 1.3.4" > $T/c5.mjs; run bash $S/deploy-production.sh 1.3.4 "$(md5 $T/c5.mjs)" $T/c5.mjs; want_rc 1 "deploy production of a build staging did not finish: refused"
is "$(md5 $R/imp-taj/app/worker.js)" "$M3" "production refused → clinics left as they are"
# a failure after the start undoes everything, and a taken-over link comes back
oldsite clinic-amin amin.impyar.ir; OM=$(md5 $NG/sites-available/clinic-amin)
run env FAKE_CERTBOT_FAIL=1 bash $S/setup-clinic.sh run amin $((PORTBASE+44)) takeover; want_rc 1 "setup clinic, no certificate: stop"; want "undone" "setup clinic failure: undone"
[ ! -e $R/imp-amin ] && [ ! -f $IMPYAR_ROOT/etc/clinics/imp-amin.env ] && [ ! -e $NG/sites-enabled/clinic-imp-amin ] && [ ! -e $NG/sites-available/clinic-imp-amin ] && ok "setup clinic failure: instance and its nginx file removed" || bad "setup clinic undo"
[ -L $NG/sites-enabled/clinic-amin ] && is "$(md5 $NG/sites-available/clinic-amin)" "$OM" "setup clinic failure: old file enabled again, unchanged"
ls -d $IMPYAR_ROOT/root/impyar-setup-imp-amin-*/imp-amin-folder.failed >/dev/null 2>&1 && ok "setup clinic failure: the folder kept aside, not deleted" || bad "folder kept aside"
is "$(systemctl is-active clinic@imp-taj)/$(systemctl is-active clinic@production)" active/active "setup clinic failure: other instances still running"
unset SKIP_NGINX_CHECK
}

# ---- run
TOTAL_OK=0; TOTAL_BAD=0; FAILED_NOW=""; T0=$SECONDS
for s in $RUN; do
  t=$SECONDS; RES=$T/res-$s; : > $RES
  ( s_${s//-/_} ); rc=$?
  stop_all
  n_ok=$(grep -c '^ok' $RES); n_bad=$(grep -c '^FAIL' $RES)
  [ $rc != 0 ] && [ $n_bad = 0 ] && { echo "FAIL  section $s stopped early (exit $rc)"; n_bad=1; }
  TOTAL_OK=$((TOTAL_OK+n_ok)); TOTAL_BAD=$((TOTAL_BAD+n_bad)); [ $n_bad != 0 ] && FAILED_NOW="$FAILED_NOW$s "
  echo "-- [$s] $n_ok ok, $n_bad failed, $((SECONDS-t)) s"
done
# remember failures for --failed: sections run now replace their old result, the others keep theirs
{ for s in $ALL; do case " $RUN " in *" $s "*) case " $FAILED_NOW " in *" $s "*) echo $s;; esac;; *) grep -qx "$s" "$STATE/failed" && echo $s;; esac; done; } > "$STATE/failed.new"; mv "$STATE/failed.new" "$STATE/failed"
echo
W=""; [ "$RUN" != "$ALL" ] && W=", sections: $RUN"
if [ $TOTAL_BAD = 0 ]; then echo "DEPLOY TESTS ALL OK ($TOTAL_OK checks, $((SECONDS-T0)) s$W)"; exit 0; fi
echo "DEPLOY TESTS: $TOTAL_BAD FAILED, $TOTAL_OK ok ($((SECONDS-T0)) s$W) — failed sections: $FAILED_NOW"
echo "after a fix, run only those: bash tests/deploy/run.sh --failed"; exit 1
