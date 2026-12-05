#!/usr/bin/env bash
# Run INSIDE the LXC (Debian 12 or Ubuntu 24.04) as root, from the repo checkout:
#   sudo ./deploy/install-lxc.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/editar
HOME_DIR=/var/lib/editar

apt-get update
apt-get install -y curl ca-certificates git gnupg rsync sudo
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
id editar >/dev/null 2>&1 || useradd --system --create-home --home-dir "$HOME_DIR" --shell /bin/bash editar
mkdir -p "$APP" "$HOME_DIR/data"
rsync -a --delete --exclude node_modules --exclude data --exclude out --exclude .git "$SRC"/ "$APP"/
chown -R editar:editar "$APP" "$HOME_DIR"

sudo -u editar -H bash -c "cd $APP && npm ci --no-audit --no-fund"
# Browser for the scraper (Playwright) and for the renderer (Remotion), plus their system libraries
(cd "$APP" && npx --yes playwright install-deps chromium)
sudo -u editar -H bash -c "cd $APP && npx playwright install chromium && npx remotion browser ensure"
# Claude Code CLI: the script writer runs on your Claude plan through it
command -v claude >/dev/null || npm install -g @anthropic-ai/claude-code

if [ ! -f /etc/editar.env ]; then
  cat > /etc/editar.env <<ENV
PORT=3000
# Only localhost: Tailscale Serve publishes it to your own devices
HOST=127.0.0.1
DATA_DIR=$HOME_DIR/data
GPU_WORKER_URL=http://192.168.1.26:8765
# Paste the token printed by:  sudo -u editar -H claude setup-token
CLAUDE_CODE_OAUTH_TOKEN=
# Optional extra login prompt for the dashboard
DASHBOARD_PASSWORD=
ENV
  chmod 600 /etc/editar.env
fi

cat > /etc/systemd/system/editar.service <<UNIT
[Unit]
Description=editar video studio (dashboard + pipeline)
After=network-online.target
Wants=network-online.target

[Service]
User=editar
Environment=HOME=$HOME_DIR
EnvironmentFile=/etc/editar.env
WorkingDirectory=$APP
ExecStart=$APP/node_modules/.bin/tsx src/server/index.ts
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now editar

if ! command -v tailscale >/dev/null; then curl -fsSL https://tailscale.com/install.sh | sh; fi

cat <<'MSG'

Installed. Three steps left:
  1) Log Claude in with your Pro plan (it prints a link to open on any device):
       sudo -u editar -H claude setup-token
     Put the token in /etc/editar.env as CLAUDE_CODE_OAUTH_TOKEN=..., then:  systemctl restart editar
  2) Join your tailnet and publish the dashboard to your devices only:
       tailscale up
       tailscale serve --bg 3000
  3) Open the https://<this-container>.<your-tailnet>.ts.net address that 'tailscale serve status' shows.
Logs:  journalctl -u editar -f
MSG
