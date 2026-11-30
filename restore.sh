#!/usr/bin/env bash
# ============================================================
#  Orthena — Restore
#  Run from the Orthena directory, with the ORIGINAL .env in place
#  (its BACKUP_KEY opens the backup; its APP_SECRET keeps everyone signed in):
#
#    bash restore.sh backups/nightly-2026-12-01.db.enc
#    bash restore.sh backups/manual-20261201-120000.db.enc
#    bash restore.sh ./backup_20260101_120000      (an old pre-1.0.4 backup folder)
#
#  Devices notice the restored database (its "epoch" differs from what they
#  synced with) and download everything again; nothing to do on them.
# ============================================================
set -e

SRC="$1"
if [ -d "$SRC" ] && [ -f "$SRC/orthena.db" ]; then
  # Old format: a folder with a plain orthena.db and .env.
  [ -f .env ] || cp "$SRC/.env" .env
  SRC="$SRC/orthena.db"
fi
if [ -z "$SRC" ] || [ ! -f "$SRC" ]; then
  echo "Usage: bash restore.sh <backup file>   (e.g. backups/nightly-2026-12-01.db.enc)"
  exit 1
fi
if [ ! -f .env ]; then
  echo "ERROR: no .env here. Put the original .env (with APP_SECRET and BACKUP_KEY) in place first."
  exit 1
fi

ABS="$(cd "$(dirname "$SRC")" && pwd)/$(basename "$SRC")"
echo "Restoring from $SRC ..."

echo "  · Stopping the backend ..."
docker compose up -d --no-start backend >/dev/null 2>&1 || true
docker compose stop backend >/dev/null 2>&1 || true

echo "  · Writing the database (decrypting with BACKUP_KEY) ..."
docker compose run --rm --no-deps -T -v "$ABS:/restore/backup:ro" backend \
  node src/tools/backupTool.js restore /restore/backup

echo "  · Starting everything ..."
docker compose up -d --build

echo ""
echo "Restore complete. Check: bash check.sh"
