#!/usr/bin/env bash
# Brings the database back:   restore.sh <backup file>
# Or moves it in from another server:   OLD_DATABASE_URL=... restore.sh --from-old-server
# Orders stop while it runs. The database it replaces is kept under another name.
. "$(dirname "$0")/lib.sh"

source="${1:?Usage: restore.sh <backup file> | --from-old-server}"
stamp="$(date -u +%Y%m%d%H%M%S)"
new="restored_$stamp"
kept="before_$stamp"
[ -n "$(current_tag)" ] || { echo "Run deploy.sh first." >&2; exit 1; }

compose stop api worker
# Whatever happens, a half-filled copy goes and the API and the worker come back
trap 'psql_db postgres -c "drop database if exists $new"; compose up -d api worker' EXIT

if [ "$source" = --from-old-server ]; then
  : "${OLD_DATABASE_URL:?set it to the old database address}"
  export OLD_DATABASE_URL
  # Everything, phone alerts included: customers waiting right now still get theirs
  compose exec -T -e OLD_DATABASE_URL postgres sh -c 'pg_dump -Fc --no-owner --no-acl -d "$OLD_DATABASE_URL"' | restore_into "$new"
else
  unlock <"$source" | restore_into "$new"
fi

psql_db postgres --single-transaction -c "alter database ordorago rename to $kept" -c "alter database $new rename to ordorago"
# Queued jobs belong to the database that was replaced; the worker's sweep
# finds READY orders that still have to go out
compose exec -T redis redis-cli FLUSHALL
compose run --rm migrate
echo "Done. The database from before is kept as $kept."
