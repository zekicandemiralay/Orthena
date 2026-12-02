#!/usr/bin/env bash
# ============================================================
#  Orthena — Backup now
#  Run from the project directory:   bash backup.sh
#
#  Writes ./backups/manual-YYYYMMDD-HHMMSS.db.enc — the whole database
#  (accounts, client records, appointments, plans, payments, audit log),
#  encrypted with BACKUP_KEY from .env. Nightly backups land in the same
#  folder automatically (nightly-YYYY-MM-DD.db.enc).
#
#  The backup files are safe to copy anywhere (another disk, cloud storage):
#  without the key they are unreadable. The key is NOT in them — keep a copy
#  of .env somewhere safe and separate (password manager, USB stick), never
#  next to the backups. Without it no backup can be restored.
# ============================================================
set -e

if ! grep -qE '^BACKUP_KEY=.+' .env 2>/dev/null; then
  echo "ERROR: BACKUP_KEY is not set in .env."
  echo "  Add one (once, then never change it):  echo \"BACKUP_KEY=\$(openssl rand -base64 32)\" >> .env"
  echo "  Then: docker compose up -d backend"
  exit 1
fi

if [ -z "$(docker compose ps -q backend)" ]; then
  echo "ERROR: backend container not running. Start it first: docker compose up -d backend"
  exit 1
fi

mkdir -p backups
chmod 700 backups 2>/dev/null || true
FILE=$(docker compose exec -T -u node backend node src/tools/backupTool.js backup | tail -1)
NAME=$(basename "$FILE")
echo ""
echo "Backup complete: backups/$NAME ($(du -h "backups/$NAME" | awk '{print $1}'), encrypted)"
echo ""
echo "To move to a new server:"
echo "  scp backups/$NAME user@new-server:~/Orthena/backups/"
echo "  and bring .env separately (it holds APP_SECRET and BACKUP_KEY)."
