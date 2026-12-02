#!/usr/bin/env bash
# Usage:
#   bash deploy.sh          — rebuild both frontend and backend
#   bash deploy.sh frontend — rebuild frontend only
#   bash deploy.sh backend  — rebuild backend only
set -e

TARGET=${1:-all}

if [ ! -f .env ]; then
  echo "No .env yet: cp .env.example .env and set APP_SECRET first."
  exit 1
fi

echo "Pulling latest code..."
git pull || echo "(git pull skipped)"

build() {
  echo "Building $1..."
  # --pull: today's security fixes of the base images (Node, nginx), not the copies cached long ago.
  docker compose build --pull "$1"
  docker compose up -d --no-deps "$1"
  echo "$1 updated."
}

case "$TARGET" in
  frontend) build frontend ;;
  backend)  build backend ;;
  all)      build backend; build frontend ;;
  *)        echo "Usage: bash deploy.sh [frontend|backend|all]"; exit 1 ;;
esac

echo "Done. Check with: bash check.sh"
