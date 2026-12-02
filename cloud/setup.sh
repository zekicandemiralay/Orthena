#!/usr/bin/env bash
# ============================================================
#  Orthena — set up a fresh cloud server (Ubuntu 24.04) for production.
#
#  Before:
#    - the domain's DNS has an A record:  app.orthena.app → this server's IPv4
#      address (no AAAA / IPv6 record: see the note at the end)
#    - the provider's firewall panel (if it has one) lets in 22, 80 and 443
#
#  On the server, as your normal user (one with sudo):
#    sudo apt-get install -y git
#    git clone https://github.com/zekicandemiralay/Orthena.git ~/Orthena
#    cd ~/Orthena
#    sudo bash cloud/setup.sh app.orthena.app you@example.com
#
#  What it does (safe to run again; it never replaces an existing .env):
#    1. system updates, automatic security updates, swap on small servers
#    2. Docker (Ubuntu's own packages)
#    3. firewall: only SSH, 80 (certificate renewals) and 443
#    4. fail2ban: blocks SSH password guessing
#    5. a free Let's Encrypt certificate, renewed automatically
#    6. .env with fresh secrets and Web Push keys (only if there is none)
#    7. builds and starts Orthena, then runs check.sh
# ============================================================
set -euo pipefail

USAGE="usage: sudo bash cloud/setup.sh <domain> <your email>"
DOMAIN="${1:?$USAGE}"
EMAIL="${2:?$USAGE}"
[ "$(id -u)" = 0 ] || { echo "Run it with sudo: sudo bash cloud/setup.sh $DOMAIN $EMAIL"; exit 1; }
case "$DOMAIN" in *.*) ;; *) echo "That doesn't look like a domain: $DOMAIN"; exit 1 ;; esac

cd "$(dirname "$0")/.."
APP_DIR="$(pwd)"
OWNER="${SUDO_USER:-root}"
CERT_DIR=/etc/orthena/certs
step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

# ---- 1. updates ------------------------------------------------------------------------
step "1/7  System updates"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -y -q -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold
apt-get install -y -q unattended-upgrades ufw fail2ban certbot docker.io docker-compose-v2 openssl git rsync curl
# Security updates install themselves every day.
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
# Building the web app needs memory: add 2 GB of swap on small servers.
if [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -lt 3500 ] && [ -z "$(swapon --show)" ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "added 2 GB swap"
fi

# ---- 2. Docker ---------------------------------------------------------------------------
step "2/7  Docker"
systemctl enable --now docker
[ "$OWNER" != root ] && usermod -aG docker "$OWNER" && echo "$OWNER can use docker after logging in again"
docker compose version

# ---- 3. firewall --------------------------------------------------------------------------
step "3/7  Firewall"
# (awk reads all of sshd's output: an early `exit` would SIGPIPE sshd, and with
# `set -o pipefail` that failed the whole script right here.)
SSH_PORT="$(sshd -T 2>/dev/null | awk '/^port / && !seen {print $2; seen=1}')"
SSH_PORT="${SSH_PORT:-22}"
ufw allow "$SSH_PORT/tcp" >/dev/null   # never lock ourselves out
ufw allow 80/tcp >/dev/null            # Let's Encrypt renewals
ufw allow 443/tcp >/dev/null           # the app
ufw --force enable >/dev/null
ufw status | sed 's/^/  /'

# ---- 4. fail2ban --------------------------------------------------------------------------
step "4/7  fail2ban (SSH)"
systemctl enable --now fail2ban
echo "  on"

# ---- 5. certificate -----------------------------------------------------------------------
step "5/7  HTTPS certificate for $DOMAIN"
IP="$(curl -4 -fsS https://api.ipify.org || true)"
DNS="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1 {print $1}')"
if [ -n "$IP" ] && [ "$DNS" != "$IP" ]; then
  echo "  $DOMAIN points to '${DNS:-nothing}', but this server is $IP."
  echo "  Set the DNS A record first (it can take a few minutes to spread), then run this again."
  exit 1
fi
mkdir -p "$CERT_DIR"
if [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  # Port 80 is free here (the app listens only on 443): certbot answers the check itself.
  docker compose -f "$APP_DIR/docker-compose.yml" stop frontend >/dev/null 2>&1 || true
  certbot certonly --standalone -d "$DOMAIN" -m "$EMAIL" --agree-tos -n
fi
# After every renewal (certbot's timer checks twice a day): copy it where nginx reads it, reload.
HOOK=/etc/letsencrypt/renewal-hooks/deploy/orthena.sh
cat > "$HOOK" <<EOF
#!/bin/sh
cp -L /etc/letsencrypt/live/$DOMAIN/fullchain.pem $CERT_DIR/$DOMAIN.crt
cp -L /etc/letsencrypt/live/$DOMAIN/privkey.pem $CERT_DIR/$DOMAIN.key
chmod 644 $CERT_DIR/$DOMAIN.crt
chmod 600 $CERT_DIR/$DOMAIN.key
cd $APP_DIR && docker compose exec -T frontend nginx -s reload >/dev/null 2>&1 || true
EOF
chmod 755 "$HOOK"
RENEWED_LINEAGE="/etc/letsencrypt/live/$DOMAIN" "$HOOK"
echo "  certificate in $CERT_DIR (renews by itself)"

# ---- 6. settings --------------------------------------------------------------------------
step "6/7  Settings (.env)"
set_env() { # KEY VALUE — replace the line, or add it
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi
}
get_env() { sed -n "s/^$1=//p" .env | tail -n 1; }
if [ ! -f .env ]; then
  cp .env.example .env
  set_env APP_SECRET "$(openssl rand -hex 32)"
  set_env BACKUP_KEY "$(openssl rand -base64 32)"
  set_env PUBLIC_URL "https://$DOMAIN"
  set_env HTTPS_PORT 443
  set_env TLS_CERT_DIR "$CERT_DIR"
  set_env TLS_CERT_NAME "$DOMAIN"
  set_env ADMIN_EMAIL "$EMAIL"
  set_env SUPPORT_EMAIL "$EMAIL"
  set_env VAPID_SUBJECT "mailto:$EMAIL"
  echo "  new .env with fresh secrets"
else
  echo "  keeping the existing .env"
fi
chmod 600 .env
chown "$OWNER" .env
docker compose build
if [ -z "$(get_env VAPID_PUBLIC_KEY)" ]; then
  KEYS="$(docker compose run --rm --no-deps -T backend node -e "const k=require('web-push').generateVAPIDKeys();console.log(k.publicKey+' '+k.privateKey)")"
  set_env VAPID_PUBLIC_KEY "${KEYS% *}"
  set_env VAPID_PRIVATE_KEY "${KEYS#* }"
  echo "  Web Push keys created"
fi

# ---- 7. start ------------------------------------------------------------------------------
step "7/7  Starting Orthena"
mkdir -p backups
docker compose up -d
for _ in $(seq 1 60); do curl -skf "https://localhost/api/health" >/dev/null && break; sleep 2; done
bash check.sh || true

cat <<EOF

Done. Open https://$DOMAIN — choose Provider and sign in as "$(get_env ADMIN_USERNAME)".
EOF
if [ -z "$(get_env ADMIN_PASSWORD)" ]; then
  echo "The admin's one-time password:"
  docker compose logs backend 2>/dev/null | grep -A3 "first admin" | sed 's/^/  /' || true
fi
cat <<EOF

Now, please:
  1. Copy $APP_DIR/.env into your password manager (it holds the keys that open the backups).
  2. Email: fill in SMTP_* and MAIL_FROM in .env, then: docker compose up -d backend
  3. Copies of the backups on QuarcNet: see cloud/pull-backups.sh
  4. SSH: sign in with a key, not a password (then set PasswordAuthentication no).
  5. If /var/run/reboot-required exists, reboot once: sudo reboot  (Orthena starts again by itself).

Note on IPv6: don't add an AAAA record for $DOMAIN. Docker would then pass IPv6
visitors in through one internal address, and the per-visitor sign-up limits
would count them all as one.
EOF
