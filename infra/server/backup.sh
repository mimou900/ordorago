#!/usr/bin/env bash
# A locked copy of the database, here and (when BACKUP_UPLOAD_URL is set) outside this machine.
# Cron runs it every night. Left out: phone alert addresses and their sending log, which must
# not outlive an order (CLAUDE.md rule 4), sign-in sessions and sign-in codes.
. "$(dirname "$0")/lib.sh"

backup_password >/dev/null
file="ordorago-$(date -u +%Y%m%dT%H%M%SZ).dump.enc"
part="$BACKUP_DIR/$file.part"
trap 'rm -f "$part"' EXIT
compose exec -T postgres pg_dump -U ordorago -d ordorago -Fc --no-owner --no-acl \
  --exclude-table-data=subscriptions --exclude-table-data=notifications \
  --exclude-table-data=session --exclude-table-data=verification | lock >"$part"
# It must open again and list the tables before it counts as a backup
# (cat reads what the list leaves over: a pipe closed early would fail a good, large backup)
unlock <"$part" | compose exec -T postgres sh -c 'pg_restore --list && cat >/dev/null' |
  grep "TABLE DATA public orders" >/dev/null
mv "$part" "$BACKUP_DIR/$file"

url="$(setting BACKUP_UPLOAD_URL)"
if [ -n "$url" ]; then
  # The address is a secret: it goes in through a config on stdin, not on the command line
  printf 'url = "%s%s"\n' "$url" "$file" |
    curl --fail --silent --show-error --retry 5 --max-time 600 --upload-file "$BACKUP_DIR/$file" --config -
else
  echo "Warning: BACKUP_UPLOAD_URL is empty, so this backup exists only on this machine." >&2
fi

# Only now that a newer one exists: remove the ones older than 14 days
find "$BACKUP_DIR" -maxdepth 1 -name 'ordorago-*.dump.enc' -mtime +14 -delete
echo "Backup done: $file"
