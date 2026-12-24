#!/usr/bin/env bash
# Prepares a new Ubuntu 24.04 server, once:   sudo ./setup.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run it with sudo." >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq docker.io docker-compose-v2 docker-buildx git openssl curl cron unattended-upgrades
systemctl enable --now docker cron unattended-upgrades

install -d -m 700 /opt/ordorago
[ -f /opt/ordorago/env ] || install -m 600 "$here/env.example" /opt/ordorago/env

# Every night a backup, every Sunday a trial restore. Times are the server's (UTC).
cat >/etc/cron.d/ordorago <<CRON
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 2 * * * root $here/backup.sh >>/opt/ordorago/backup.log 2>&1
30 3 * * 0 root $here/check-backup.sh >>/opt/ordorago/backup.log 2>&1
CRON
echo "Ready. Fill in /opt/ordorago/env, then run: sudo $here/deploy.sh"
