#!/bin/sh
# Start as root only to make the data volume writable, then drop to the unprivileged "node" user.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p /data
  chown -R node:node /data 2>/dev/null || true
  [ -d /updates ] && chown node:node /updates 2>/dev/null || true
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
