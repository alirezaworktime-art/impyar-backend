#!/bin/bash
# Shared by deploy.sh, rollback.sh, preflight.sh (sourced, never run alone). Same design as the yazd production scripts.
# One IMPYar instance per environment. A script only ever touches that instance: its folder, service, port, database.
# The deploy installs CODE only. It never writes to the database. The app itself adds its tables/columns on start
# (CREATE TABLE IF NOT EXISTS / ALTER TABLE ADD COLUMN, no migration tool). The deploy only READS the database:
# a checked backup before, then a check that the new code lost or changed no entry. The database is written only by the
# rollback-all button (the owner's word), never automatically.
# Tests: IMPYAR_ROOT=<folder> puts every server path under that folder (tests/deploy runs the scripts there with fake tools).
ROOT=${IMPYAR_ROOT:-}
RUN_USER=${IMPYAR_RUN_USER:-clinic}
env_map() { # sets K (instance folder name) and URL for environment $1; 1 = unknown
  case "$1" in
    dev)        K=dev;     URL=https://dev.impyar.ir;;
    staging)    K=staging; URL=https://staging.impyar.ir;;
    demo)       K=demo;    URL=https://demo.impyar.ir;;
    production) K=production; URL=https://impyar.ir;;
    imp-*)      [[ "$1" =~ ^imp-[a-z][a-z0-9]{1,19}$ ]] || return 1; K=$1; URL=https://${1#imp-}.impyar.ir;;   # one clinic (setup-clinic.sh)
    *) return 1;;
  esac
  D=$ROOT/opt/clinics/$K; DB=$D/data/clinic.db; BK=$D/backups; R=$D/deploy; APP=$D/app; ENVF=$ROOT/etc/clinics/$K.env
  SVC=clinic@$K; LOCK=$ROOT/run/impyar-deploy-$K.lock; BLK=$ROOT/etc/systemd/system/$SVC.service.d/zz-deploy-blocked.conf
}
# The instance must carry the marker $R/ENV = the environment name (written by rename-to-dev-staging.sh / the setup of a new
# instance). So 'demo' can never reach the folder /opt/clinics/demo that, before the rename, is the dev site (test.impyar.ir),
# and production stays closed until its instance exists and is marked.
marked() { [ -d "$APP" ] && [ -f "$ENVF" ] && [ "$(cat "$R/ENV" 2>/dev/null)" = "$1" ]; }
port() { grep '^PORT=' "$ENVF" | cut -d= -f2 | tr -d ' \r'; }
q() { sqlite3 -readonly -cmd ".timeout 15000" "$@"; }       # read-only, waits for the clinic's writes instead of failing
health() { # service active, /health = HTTP 200 with "ok":true, up to 40 s (the app needs a moment to start)
  local i b p; p=$(port)
  for i in $(seq 1 40); do
    if [ "$(systemctl is-active $SVC)" = active ]; then
      b=$(curl -s -f -m 10 http://127.0.0.1:$p/health 2>/dev/null || true)
      case "$b" in *'"ok":true'*) return 0;; esac
    fi
    sleep ${HEALTH_STEP:-1}; done; return 1; }   # HEALTH_STEP: shorter only in tests
restart() { systemctl reset-failed $SVC >/dev/null 2>&1 || true; systemctl restart $SVC || true; }
# Money tables: every table with a money column, and the cash / fin_* tables (amounts can sit in JSON columns).
MONEY_COL='^(amount|total|price|cost|fees?|sum|paid|debt|deposit|disc[a-z]*|balance|net|vat)$|_(amount|total|price|cost|fee)$'
# also compared in a money table: state (soft delete / void), ownership and content columns of the money row
MONEY_ALSO='^(st|del|deleted|status|void|cancel|plan|kind|part|due|meth|settle|lines|data|parts|dr|cr|rec)$'
STAMP_COLS='upd updatedAt updated_at mtime'        # the edit stamp the app writes on every edit (first one the table has)
lq() { local i r; for i in 1 2 3; do r=$(q "$@" 2>>$PRIV) && { printf '%s' "$r"; return 0; }; sleep ${RETRY_WAIT:-2}; done; return 1; }
data_check() { # $1 = backup taken just before the install (service stopped), $2 = database to compare (a snapshot taken right
  # after the new code is healthy, or the live file). Every row of every table of the backup is compared by primary key.
  # BAD (sets $BAD; public text, no numbers):
  #   money table (money column, or cash / fin_*): a row lost; a compared column changed while the row's edit stamp did not
  #     (no stamp column: any change); more than 3 rows that are not in the backup (the new code invented entries)
  #   plans: a plan that had payments lost          any table: missing in the new database, or emptied
  #   other tables: more than max(20, 5%) of the rows lost          a check that could not run
  # Fewer losses / new rows: WARN (normal user work in the seconds after the start), details in the private log only.
  local b=$1 L=$2 t pk cols mc on diff st where tot live lost chg new n money
  BAD=""; WARN=""
  local tables; tables=$(lq "$b" "select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name") || { BAD="tables of the backup could not be read"; return; }
  for t in $tables; do
    cols=$(lq "$b" "select name from pragma_table_info('$t')") || { BAD="${BAD:+$BAD, }a data check could not run"; continue; }
    [ "$(lq "$L" "select count(*) from sqlite_master where type='table' and name='$t'")" = 1 ] || { p "table missing in the new database: $t"; BAD="${BAD:+$BAD, }a table of the backup is missing"; continue; }
    pk=$(lq "$b" "select group_concat('\"'||name||'\"', ',') from (select name from pragma_table_info('$t') where pk>0 order by pk)")
    local allc; allc=$(echo "$cols" | sed 's/.*/"&"/' | paste -sd',')
    [ -n "$pk" ] || { p "no primary key, rows compared as a whole: $t"; pk=$allc; }
    mc=$(echo "$cols" | grep -iE "$MONEY_COL" | tr '\n' ' ' || true)
    money=0; [ -n "$mc" ] && money=1; case "$t" in cash|fin_*) money=1;; esac
    tot=$(lq "$b" "select count(*) from \"$t\"") || tot=err
    live=$(lq "$L" "select count(*) from \"$t\"") || live=err
    lost=$(lq "$L" "attach '$b' as b; select count(*) from (select $pk from b.\"$t\" except select $pk from main.\"$t\")") || lost=err
    chg=0; new=0; st=""
    if [ $money = 1 ]; then
      on=$(echo "$pk" | tr ',' '\n' | sed 's/.*/y.&=x.&/' | paste -sd'&' | sed 's/&/ and /g')
      local cmp; if [ -n "$mc" ]; then cmp="$mc $(echo "$cols" | grep -iE "$MONEY_ALSO" | tr '\n' ' ')"; else cmp=$(echo "$cols" | tr '\n' ' '); fi
      diff=$(for c in $cmp; do printf "coalesce(y.\"%s\",'')<>coalesce(x.\"%s\",'') or " $c $c; done; echo 0)
      st=""; for c in $STAMP_COLS; do echo "$cols" | grep -qx "$c" && { st=$c; break; }; done
      where=1; [ -n "$st" ] && where="coalesce(y.\"$st\",'')=coalesce(x.\"$st\",'')"
      chg=$(lq "$L" "attach '$b' as b; select count(*) from b.\"$t\" x join main.\"$t\" y on $on where ($diff) and $where") || chg=err
      [ "$t" = plans ] || new=$(lq "$L" "attach '$b' as b; select count(*) from (select $pk from main.\"$t\" except select $pk from b.\"$t\")") || new=err
    fi
    p "table $t: backup $tot, now $live, lost $lost, changed $chg, new $new${st:+ (stamp $st)}"
    case "$tot:$live:$lost:$chg:$new" in *err*) BAD="${BAD:+$BAD, }a data check could not run"; continue;; esac
    [ "$tot" -gt 0 ] && [ "$live" = 0 ] && { BAD="${BAD:+$BAD, }a table was emptied"; continue; }
    if [ $money = 1 ]; then
      if [ "$lost" -gt 0 ]; then [ "$t" = plans ] && WARN=1 || BAD="${BAD:+$BAD, }money entries lost"; fi
      [ "$chg" -gt 0 ] && BAD="${BAD:+$BAD, }money entries changed without an edit"
      [ "$new" -gt 3 ] && BAD="${BAD:+$BAD, }money entries added by the new code"; [ "$new" -gt 0 ] && WARN=1
    elif [ "$lost" -gt 0 ]; then
      n=$(( tot / 20 )); [ $n -lt 20 ] && n=20
      [ "$lost" -gt $n ] && BAD="${BAD:+$BAD, }many rows lost" || WARN=1
    fi
  done
  # plans: a reception-queue delete of a plan without payments is normal; a lost plan WITH payments is not
  n=$(lq "$L" "attach '$b' as b; select count(*) from b.plans x where not exists (select 1 from main.plans y where y.id=x.id) and exists (select 1 from b.pays z where z.plan=x.id)") || n=err
  [ "$n" = 0 ] || BAD="${BAD:+$BAD, }plans with payments lost"
  p "pays count+sum backup: $(q "$b" "select count(*)||' '||coalesce(sum(amount),0) from pays" 2>&1) | now: $(q "$L" "select count(*)||' '||coalesce(sum(amount),0) from pays" 2>&1)"
  BAD=$(echo "$BAD" | tr ',' '\n' | sed 's/^ *//' | awk 'NF && !s[$0]++' | paste -sd',' | sed 's/,/, /g')
}
rescue() { # the running service may still hold a removed or replaced database open: copy it out before anything stops it
  local pid fd t got=1; pid=$(systemctl show -p MainPID --value $SVC 2>/dev/null || echo 0); [ "${pid:-0}" -gt 0 ] 2>/dev/null || return 1
  for fd in /proc/$pid/fd/*; do t=$(readlink "$fd" 2>/dev/null || true)
    case "$t" in "$DB (deleted)") cp "$fd" $BK/rescue-$TS.db && got=0;; "$DB-wal (deleted)"|"$DB-wal") cp "$fd" $BK/rescue-$TS.db-wal || true;; esac; done
  [ $got = 0 ] && { p "rescue copy: $BK/rescue-$TS.db"; echo "the running service still held the removed database open: a rescue copy was saved in the backups folder"; }
  return $got; }
block() { # refuse every start (Restart=always and reboots too) until the owner restores the database and removes the drop-in
  rescue || true
  mkdir -p "${BLK%/*}"; printf '[Service]\nExecStartPre=/bin/sh -c "echo blocked by the IMPYar deploy: the database is missing or empty - restore it, then remove %s; exit 1"\n' "${BLK#$ROOT}" > "$BLK"
  systemctl daemon-reload || true; systemctl stop $SVC || true
  printf '%s\n' "$(date '+%F %T') $1" > $R/BLOCKED
  fail "$1 — service stopped and blocked from starting. Restore the database (rescue-$TS.db if it was saved, else the latest backup), then: rm ${BLK#$ROOT} $R/BLOCKED && systemctl daemon-reload && systemctl start $SVC, and deploy again"; }
