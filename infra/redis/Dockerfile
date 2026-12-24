# Staging Redis on Fly.io (decision 37): live-update pub/sub, limits and QR tickets.
# Private network only, password from the REDIS_PASSWORD secret, data on a volume.
# Base image pinned by digest; update the tag and digest together.
FROM redis:7.4.1-alpine@sha256:c1e88455c85225310bbea54816e9c3f4b5295815e6dbf80c34d40afc6df28275
# - appendonly: queued READY commits and re-alerts survive a restart
# - noeviction: a full Redis refuses writes rather than silently dropping jobs
# - no password, no start: a missing secret must never leave Redis open
# - bind on IPv4 and IPv6: Fly's private network is IPv6
CMD ["sh", "-c", "exec redis-server --requirepass \"${REDIS_PASSWORD:?not set}\" --dir /data --appendonly yes --maxmemory-policy noeviction --bind '* -::*' --protected-mode no"]
