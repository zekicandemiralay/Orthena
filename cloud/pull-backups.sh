#!/usr/bin/env bash
# ============================================================
#  Orthena — copy the production server's backups to this machine.
#  Meant for QuarcNet: it connects OUT to the cloud server, so nothing on
#  QuarcNet is ever opened to the internet. The copies stay encrypted (the
#  BACKUP_KEY in the server's .env opens them).
#
#  Once, on QuarcNet:
#    ssh-keygen -t ed25519                 (only if ~/.ssh/id_ed25519 doesn't exist)
#    ssh-copy-id you@app.orthena.app
#    bash cloud/pull-backups.sh you@app.orthena.app        (a first test)
#
#  Then every night (crontab -e), after the server's nightly backup:
#    30 4 * * * bash $HOME/Orthena/cloud/pull-backups.sh you@app.orthena.app >> $HOME/orthena-prod-backups/pull.log 2>&1
#
#  Keeps 90 days here (ORTHENA_KEEP_DAYS); ORTHENA_BACKUP_DEST changes the folder.
# ============================================================
set -euo pipefail

SERVER="${1:?usage: bash cloud/pull-backups.sh you@server [folder on the server, default Orthena/backups]}"
REMOTE_DIR="${2:-Orthena/backups}"
DEST="${ORTHENA_BACKUP_DEST:-$HOME/orthena-prod-backups}"
KEEP="${ORTHENA_KEEP_DAYS:-90}"

mkdir -p "$DEST"
# --ignore-existing: a backup never changes after it is written, so each file is copied once.
rsync -a --ignore-existing --include='*.db.enc' --exclude='*' -e "ssh -o BatchMode=yes -o ConnectTimeout=20" "$SERVER:$REMOTE_DIR/" "$DEST/"
find "$DEST" -name '*.db.enc' -mtime +"$KEEP" -delete
NEWEST="$(ls -1t "$DEST"/*.db.enc 2>/dev/null | head -n 1)"
echo "$(date '+%F %T') ok — $(ls -1 "$DEST"/*.db.enc 2>/dev/null | wc -l) backups here, newest: $(basename "${NEWEST:-none}")"
