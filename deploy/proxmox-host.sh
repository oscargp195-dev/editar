#!/usr/bin/env bash
# Run ON THE PROXMOX HOST as root:  ./proxmox-host.sh <CTID>
# Gives the container the TUN device Tailscale needs, then restarts it.
set -euo pipefail
CTID="${1:?usage: $0 <container id>}"
CONF="/etc/pve/lxc/${CTID}.conf"
[ -f "$CONF" ] || { echo "No container $CTID"; exit 1; }
[ -e /dev/net/tun ] || { mkdir -p /dev/net; mknod /dev/net/tun c 10 200; chmod 666 /dev/net/tun; }
if grep -qE '^dev[0-9]+: /dev/net/tun' "$CONF" || grep -q 'dev/net/tun' "$CONF"; then
  echo "TUN already passed through"
elif pct set "$CTID" --dev0 /dev/net/tun 2>/dev/null; then
  echo "Added /dev/net/tun with pct set --dev0"
else
  # Older Proxmox: raw LXC lines (cgroup v2)
  printf 'lxc.cgroup2.devices.allow: c 10:200 rwm\nlxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file\n' >> "$CONF"
  echo "Added TUN lines to $CONF"
fi
pct set "$CTID" --features nesting=1,keyctl=1
pct reboot "$CTID" || pct start "$CTID"
echo "Done. Inside the container, 'ls -l /dev/net/tun' should show a character device."
