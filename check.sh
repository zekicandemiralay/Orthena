#!/usr/bin/env bash
# ============================================================
#  Orthena — health check. Run from the project root:  bash check.sh
# ============================================================
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BOLD='\033[1m'; NC='\033[0m'
FAIL=0
ok()   { printf "  ${GREEN}✓${NC} %s\n" "$1"; }
warn() { printf "  ${YELLOW}⚠${NC} %s\n" "$1"; }
fail() { printf "  ${RED}✗${NC} %s\n" "$1"; FAIL=$((FAIL+1)); }

# Read .env the way Docker Compose does (KEY=value, optional quotes). Never
# `source` it: a value like  Orthena <no-reply@example.com>  is fine for
# Compose but a syntax error for bash, which then skipped every later line.
envval() { sed -n "s/^$1=//p" .env | tail -n 1 | tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
if [ -f .env ]; then
  for k in APP_SECRET HTTPS_PORT SMTP_HOST VAPID_PUBLIC_KEY APNS_KEY FCM_SERVICE_ACCOUNT BACKUP_KEY BACKUP_HOUR_UTC; do
    printf -v "$k" '%s' "$(envval "$k")"
  done
else
  warn "No .env file found"
fi
BASE="https://localhost:${HTTPS_PORT:-4011}"

printf "\n${BOLD}Orthena — diagnostic${NC}  $(date '+%Y-%m-%d %H:%M:%S')\n\n"
docker info &>/dev/null || { printf "  ${RED}✗ Docker not accessible (try sudo)${NC}\n"; exit 1; }

for svc in backend frontend; do
  [ -n "$(docker compose ps -q $svc 2>/dev/null)" ] && ok "$svc: running" || fail "$svc: not running"
done

[ -n "$APP_SECRET" ] && [ ${#APP_SECRET} -ge 32 ] && ok "APP_SECRET is set" || fail "APP_SECRET missing or short (openssl rand -hex 32)"
[ -n "$VAPID_PUBLIC_KEY" ] && ok "Web Push keys set" || warn "No VAPID keys: no Web Push (in-app and Android notifications still work)"
[ -n "$SMTP_HOST" ] && ok "Email (SMTP) set up" || warn "No SMTP: sign-up and reset codes are only in the backend log (fine for testing, not for real users)"
[ -n "$APNS_KEY" ] && ok "iPhone push (APNs) key set" || warn "No APNs key: iPhone apps get notifications only while open"
[ -n "$FCM_SERVICE_ACCOUNT" ] && ok "Android push (Firebase) set" || warn "No Firebase key: Android apps check for news every ~15 minutes"

if [ -n "$BACKUP_KEY" ]; then
  ok "BACKUP_KEY is set (backups are encrypted)"
  LAST=$(ls -1t backups/nightly-*.db.enc 2>/dev/null | head -1)
  if [ -z "$LAST" ]; then
    warn "No nightly backup yet (the first one runs after ${BACKUP_HOUR_UTC:-1}:00 UTC)"
  elif [ -n "$(find "$LAST" -mmin -1560 2>/dev/null)" ]; then
    ok "Latest nightly backup: $(basename "$LAST")"
  else
    fail "Latest nightly backup is older than a day: $(basename "$LAST") — see: docker compose logs backend | grep backup"
  fi
else
  fail "BACKUP_KEY missing: no automatic backups (openssl rand -base64 32 → .env, then docker compose up -d backend)"
fi

CODE=$(curl -sk -o /dev/null -w "%{http_code}" --max-time 5 "$BASE/" || echo 0)
[ "$CODE" = "200" ] && ok "HTTPS :${HTTPS_PORT:-4011} serves the app" || fail "HTTPS :${HTTPS_PORT:-4011} returned $CODE"

CODE=$(curl -sk -o /dev/null -w "%{http_code}" --max-time 5 "$BASE/api/health" || echo 0)
[ "$CODE" = "200" ] && ok "/api/health reachable through nginx" || fail "/api/health returned $CODE"

CODE=$(curl -sk -o /dev/null -w "%{http_code}" --max-time 5 "$BASE/api/sync/pull" || echo 0)
[ "$CODE" = "401" ] && ok "sync requires sign-in (401 when anonymous)" || fail "/api/sync/pull anonymous returned $CODE (expected 401)"

CODE=$(curl -sk -o /dev/null -w "%{http_code}" --max-time 5 "$BASE/api/auth/me" || echo 0)
[ "$CODE" = "401" ] && ok "own sign-in answers (/api/auth/me → 401 when anonymous)" || fail "/api/auth/me returned $CODE (expected 401)"

PROTO=$(curl -sk -o /dev/null -w "%{http_version}" --max-time 5 --http2 "$BASE/" || echo 0)
[ "$PROTO" = "2" ] && ok "HTTP/2 enabled (live updates in many tabs)" || warn "HTTP/2 not negotiated (got $PROTO)"

echo
[ "$FAIL" -eq 0 ] && printf "${GREEN}${BOLD}All checks passed.${NC}\n" || { printf "${RED}${BOLD}${FAIL} check(s) failed.${NC}\n"; exit 1; }
