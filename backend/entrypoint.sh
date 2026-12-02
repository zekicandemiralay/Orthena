#!/bin/sh
# The server runs as the unprivileged "node" user. The database volume and the
# backups folder may still belong to root (made by an earlier version, or by a
# command run as root), so they are handed over first.
set -e
if [ "$(id -u)" = 0 ]; then
  mkdir -p /app/data /app/backups
  chown -R node:node /app/data /app/backups
  exec su-exec node "$@"
fi
exec "$@"
