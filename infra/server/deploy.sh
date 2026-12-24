#!/usr/bin/env bash
# Releases a version:   deploy.sh <commit or branch>   (without one: the code as it is here)
# Back to the version before:   deploy.sh --back
# A version that doesn't start is replaced by the one before it, on its own.
. "$(dirname "$0")/lib.sh"

worker_start() {
  docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' "$(compose ps -aq worker)"
}

start() {
  IMAGE_TAG="$1" compose up -d --wait --wait-timeout 120 api worker || return 1
  # Always a new Caddy: it reads its settings file only when it starts
  IMAGE_TAG="$1" compose up -d --wait --no-deps --force-recreate caddy || return 1
  # The worker has no address to ask: one that keeps crashing shows by starting again
  local first
  sleep 5
  first="$(worker_start)"
  sleep 10
  [ "$(worker_start)" = "$first" ]
}

main() {
  local before tag
  only_one
  before="$(current_tag)"
  if [ "${1:-}" = --back ]; then
    tag="$(cat "$STATE_DIR/previous" 2>/dev/null || true)"
    [ -n "$tag" ] || { echo "There is no version before this one." >&2; exit 1; }
  else
    if [ -n "${1:-}" ]; then
      git fetch --quiet origin
      git checkout --quiet --detach "$(git rev-parse --verify "origin/$1" 2>/dev/null || git rev-parse --verify "$1^{commit}")"
    fi
    tag="$(git rev-parse --short=12 HEAD)"
    docker build -t "ordorago-api:$tag" ../..
    IMAGE_TAG="$tag" compose up -d --build --wait postgres redis
    # First release: nothing to save yet
    [ -z "$before" ] || ./backup.sh
    # A failed migration stops here, and the old version keeps running
    IMAGE_TAG="$tag" compose run --rm migrate
  fi

  if ! start "$tag"; then
    echo "Version $tag did not start." >&2
    IMAGE_TAG="$tag" compose logs --tail 40 api worker >&2
    [ -z "$before" ] || { echo "Going back to $before." >&2; start "$before"; }
    exit 1
  fi
  if [ "$tag" != "$before" ]; then
    [ -z "$before" ] || echo "$before" >"$STATE_DIR/previous"
    echo "$tag" >"$STATE_DIR/current"
  fi
  echo "Running version $tag."
}

# One line, read whole: checking out another version may change this file while it runs
main "$@"; exit
