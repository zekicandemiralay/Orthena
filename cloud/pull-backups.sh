#!/usr/bin/env bash
# ============================================================
#  Orthena — copy the production server's backups to this machine.
#  Meant for QuarcNet: it connects OUT to the cloud server, so nothing on
#  QuarcNet is ever opened to the internet. The copies stay encrypted (the
#  BACKUP_KEY in the server's .env opens them).
#
#  The key used here can do ONE thing on the server: read the backup files
#  (a read-only rsync, nothing else — no shell). So even if QuarcNet were
#  ever compromised, it opens nothing on production.
#
#  Once, on QuarcNet:
#    ssh-keygen -t ed25519 -N "" -C quarcnet-pull -f ~/.ssh/orthena_pull
#    cat ~/.ssh/orthena_pull.pub
#  Once, on the production server (paste the line from above between the quotes):
#    echo 'restrict,command="/usr/bin/rrsync -ro /home/orthena/Orthena/backups" PASTE-THE-PUBLIC-KEY-LINE' \
#      >> ~/.ssh/authorized_keys
#  A first test, on QuarcNet:
#    ORTHENA_SSH_KEY=$HOME/.ssh/orthena_pull bash cloud/pull-backups.sh orthena@app.orthena.app
#
#  Then every night (crontab -e), after the server's nightly backup:
#    30 4 * * * ORTHENA_SSH_KEY=$HOME/.ssh/orthena_pull bash $HOME/Orthena/cloud/pull-backups.sh orthena@app.orthena.app >> $HOME/orthena-prod-backups/pull.log 2>&1
#
#  Keeps 30 days here, like the server (ORTHENA_KEEP_DAYS; the privacy notice says about
#  30 days); the newest copy always stays. ORTHENA_BACKUP_DEST changes the folder.
#  This machine must be in Turkey: the notice says the backups stay there.
#  Without a restricted key (a normal login key) pass the folder as the 2nd argument:
#    bash cloud/pull-backups.sh orthena@app.orthena.app Orthena/backups
# ============================================================
set -euo pipefail

SERVER="${1:?usage: bash cloud/pull-backups.sh user@server [folder on the server, default . = the restricted folder]}"
REMOTE_DIR="${2:-.}"
DEST="${ORTHENA_BACKUP_DEST:-$HOME/orthena-prod-backups}"
KEEP="${ORTHENA_KEEP_DAYS:-30}"

SSH="ssh -o BatchMode=yes -o ConnectTimeout=20 -o StrictHostKeyChecking=accept-new"
[ -n "${ORTHENA_SSH_KEY:-}" ] && SSH="$SSH -i $ORTHENA_SSH_KEY -o IdentitiesOnly=yes"

mkdir -p "$DEST"
# --ignore-existing: a backup never changes after it is written, so each file is copied once.
rsync -a --ignore-existing --include='*.db.enc' --exclude='*' -e "$SSH" "$SERVER:$REMOTE_DIR/" "$DEST/"
# The newest copy stays even if the server stopped making new ones.
NEWEST="$(ls -1t "$DEST"/*.db.enc 2>/dev/null | head -n 1 || true)"
if [ -n "$NEWEST" ]; then
  find "$DEST" -name '*.db.enc' -mtime +"$((KEEP - 1))" ! -name "$(basename "$NEWEST")" -delete
fi
echo "$(date '+%F %T') ok — $(ls -1 "$DEST"/*.db.enc 2>/dev/null | wc -l) backups here, newest: $(basename "${NEWEST:-none}")"
