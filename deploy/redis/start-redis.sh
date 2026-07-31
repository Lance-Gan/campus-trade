#!/bin/sh

set -eu

REDIS_PASSWORD="$(
  cat /run/secrets/redis.password
)"

exec /usr/local/bin/docker-entrypoint.sh \
  redis-server \
  --appendonly yes \
  --appendfsync everysec \
  --requirepass "${REDIS_PASSWORD}"