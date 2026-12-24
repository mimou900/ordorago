# shellcheck shell=bash
# Shared by the scripts here; not run on its own.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
export ENV_FILE="${ENV_FILE:-/opt/ordorago/env}"
STATE_DIR="${STATE_DIR:-/opt/ordorago}"
BACKUP_DIR="$STATE_DIR/backups"
[ -f "$ENV_FILE" ] || { echo "No settings file at $ENV_FILE (see env.example)." >&2; exit 1; }
umask 077
mkdir -p "$BACKUP_DIR"

# One value from the settings file, without running the file as a script
setting() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | tr -d '\r'; }

# A release and a restore must never run at the same moment
only_one() {
  exec 9>"$STATE_DIR/lock"
  flock -n 9 || { echo "Another release or restore is running." >&2; exit 1; }
}

current_tag() { cat "$STATE_DIR/current" 2>/dev/null || true; }

compose() {
  IMAGE_TAG="${IMAGE_TAG:-$(current_tag)}" docker compose --env-file "$ENV_FILE" -f compose.yml "$@"
}

# Backups are locked with the password from the settings file, which never shows in `ps`
lock() { BACKUP_PASSWORD="$(backup_password)" openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSWORD; }
unlock() { BACKUP_PASSWORD="$(backup_password)" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSWORD; }
backup_password() {
  local value
  value="$(setting BACKUP_PASSWORD)"
  [ "${#value}" -ge 32 ] || { echo "BACKUP_PASSWORD must have at least 32 characters." >&2; return 1; }
  printf %s "$value"
}

# Never reads stdin, or it would swallow the dump restore_into is about to read
psql_db() { compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U ordorago -d "$1" "${@:2}" </dev/null; }

# Puts a dump (on stdin) in a new, empty database; the live one is not touched
restore_into() {
  psql_db postgres -c "create database $1"
  compose exec -T postgres pg_restore -U ordorago -d "$1" --no-owner --no-acl --exit-on-error
}
