#!/usr/bin/env bash
# Proves the newest backup works: restores it into a throwaway database, counts, removes it.
# Cron runs it every week.
. "$(dirname "$0")/lib.sh"

newest="$(find "$BACKUP_DIR" -maxdepth 1 -name 'ordorago-*.dump.enc' -mtime -2 | sort | tail -1)"
[ -n "$newest" ] || { echo "No backup from the last 2 days." >&2; exit 1; }
db="backup_check_$(date -u +%s)"
trap 'psql_db postgres -c "drop database if exists $db"' EXIT
unlock <"$newest" | restore_into "$db"
counts() {
  psql_db "$1" -At -c "select (select count(*) from organizations), (select count(*) from branches), (select count(*) from orders)"
}
echo "Restored $(basename "$newest"). Restaurants|locations|orders in it: $(counts "$db"); live now: $(counts ordorago)"
