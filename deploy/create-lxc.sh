#!/usr/bin/env bash
# One-shot setup, run ON THE PROXMOX HOST as root (web UI > your node > Shell):
#   bash <(curl -fsSL https://raw.githubusercontent.com/oscargp195-dev/editar/claude/serene-dirac-mrgof0/deploy/create-lxc.sh)
# Creates an unprivileged Debian 12 LXC with TUN for Tailscale, installs the app inside it,
# then starts the Tailscale login. Override defaults like:  CORES=6 MEMORY=12288 bash <(curl ...)
set -euo pipefail
[ "$(id -u)" = 0 ] && command -v pct >/dev/null || { echo "Run this on the Proxmox host as root."; exit 1; }

REPO="${REPO:-https://github.com/oscargp195-dev/editar.git}"
BRANCH="${BRANCH:-claude/serene-dirac-mrgof0}"
CTID="${CTID:-$(pvesh get /cluster/nextid)}"
NAME="${NAME:-editar}"
CORES="${CORES:-4}"
MEMORY="${MEMORY:-8192}"
SWAP="${SWAP:-2048}"
DISK="${DISK:-32}"
BRIDGE="${BRIDGE:-vmbr0}"
STORAGE="${STORAGE:-$(pvesm status -content rootdir 2>/dev/null | awk 'NR>1 && $3=="active"{print $1; exit}')}"
TSTORE="${TSTORE:-$(pvesm status -content vztmpl 2>/dev/null | awk 'NR>1 && $3=="active"{print $1; exit}')}"
[ -n "$STORAGE" ] && [ -n "$TSTORE" ] || { echo "Could not find storage for containers/templates. Set STORAGE=... TSTORE=..."; exit 1; }

echo "==> Container $CTID '$NAME': $CORES cores, ${MEMORY} MB RAM, ${DISK} GB on $STORAGE, bridge $BRIDGE"
pveam update >/dev/null
TPL=$(pveam available --section system | awk '/debian-12-standard/{print $2}' | sort -V | tail -1)
[ -n "$TPL" ] || { echo "No Debian 12 template found"; exit 1; }
pveam list "$TSTORE" | grep "$TPL" >/dev/null || pveam download "$TSTORE" "$TPL"

PW=$(set +o pipefail; tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20)
pct create "$CTID" "$TSTORE:vztmpl/$TPL" --hostname "$NAME" --cores "$CORES" --memory "$MEMORY" --swap "$SWAP" \
  --rootfs "$STORAGE:$DISK" --net0 "name=eth0,bridge=$BRIDGE,ip=dhcp" --unprivileged 1 \
  --features nesting=1,keyctl=1 --onboot 1 --password "$PW" --description "editar: TikTok Shop video studio"

# TUN device for Tailscale
[ -e /dev/net/tun ] || { mkdir -p /dev/net; mknod /dev/net/tun c 10 200; chmod 666 /dev/net/tun; }
if ! pct set "$CTID" --dev0 /dev/net/tun 2>/dev/null; then
  printf 'lxc.cgroup2.devices.allow: c 10:200 rwm\nlxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file\n' >> "/etc/pve/lxc/$CTID.conf"
fi

pct start "$CTID"
echo "==> Waiting for the network"
for i in $(seq 1 30); do pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 && break; sleep 2; done

echo "==> Installing the app inside the container (this takes 5-10 minutes)"
pct exec "$CTID" -- bash -c "export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq git ca-certificates curl >/dev/null && \
  rm -rf /root/editar && git clone --depth 1 --branch '$BRANCH' '$REPO' /root/editar && bash /root/editar/deploy/install-lxc.sh"

echo "==> Tailscale login: open the link below on any device"
pct exec "$CTID" -- tailscale up --hostname "$NAME" || true
pct exec "$CTID" -- tailscale serve --bg 3000 || echo "(Enable HTTPS in the Tailscale admin console, then run: pct exec $CTID -- tailscale serve --bg 3000)"

IP=$(pct exec "$CTID" -- hostname -I | awk '{print $1}')
cat <<MSG

======================================================================
 Container $CTID ($NAME) is ready.   LAN IP: $IP
 Root password (console login): $PW      <- save it somewhere safe

 Last step, log Claude in with your plan:
   pct enter $CTID
   sudo -u editar -H claude setup-token
   nano /etc/editar.env        # paste the token after CLAUDE_CODE_OAUTH_TOKEN=
   systemctl restart editar
   exit

 Dashboard: the https://$NAME.<your-tailnet>.ts.net address shown by
   pct exec $CTID -- tailscale serve status
======================================================================
MSG
