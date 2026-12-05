#!/usr/bin/env bash
# Run INSIDE the LXC as root to pull the latest code and restart:  ~/editar/deploy/update.sh
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/editar
git -C "$SRC" pull --ff-only
OLD=$(sha1sum "$APP/package-lock.json" | cut -d' ' -f1)
rsync -a --delete --exclude node_modules --exclude data --exclude out --exclude .git "$SRC"/ "$APP"/
chown -R editar:editar "$APP"
if [ "$OLD" != "$(sha1sum "$APP/package-lock.json" | cut -d' ' -f1)" ]; then
  sudo -u editar -H bash -c "cd $APP && npm ci --no-audit --no-fund"
fi
systemctl restart editar
echo "Updated and restarted."
