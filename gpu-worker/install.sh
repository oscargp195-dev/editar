#!/usr/bin/env bash
# Installs the editar GPU worker on the AI PC (Ubuntu). Run from this folder:  sudo ./install.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }
RUN_USER="${SUDO_USER:-$(logname)}"
DIR=/opt/editar-worker
# Other repositories on this PC may have broken keys: don't let them stop the install
apt-get update || echo "(apt-get update reported errors from other repositories; continuing)"
apt-get install -y python3-venv python3-pip libsndfile1 ethtool
mkdir -p "$DIR"
cp worker.py requirements.txt requirements-optional.txt "$DIR/"
python3 -m venv "$DIR/venv"
"$DIR/venv/bin/pip" install --upgrade pip
"$DIR/venv/bin/pip" install -r "$DIR/requirements.txt"
# Optional extras: Whisper word timing (captions) and photo cutouts
if "$DIR/venv/bin/pip" install "faster-whisper>=1.1"; then
  # CUDA libraries for faster-whisper (no system CUDA install needed)
  "$DIR/venv/bin/pip" install nvidia-cublas-cu12 "nvidia-cudnn-cu12==9.*" || echo "(CUDA libs not installed: Whisper will run on the CPU)"
else
  echo "WARNING: faster-whisper could not be installed; captions will use even timing."
fi
"$DIR/venv/bin/pip" install "rembg[cpu]>=2.0.60" || echo "WARNING: rembg could not be installed; photo cutouts are off."
chown -R "$RUN_USER":"$RUN_USER" "$DIR"
[ -f /etc/editar-worker.env ] || cat > /etc/editar-worker.env <<ENV
# Optional shared secret: put the same value in the dashboard's Settings > Worker token
WORKER_TOKEN=
VOICESTUDIO_URL=http://127.0.0.1:3900
# Only if you turned on an API key inside VoiceStudio
VOICESTUDIO_API_KEY=
WHISPER_MODEL=small
PORT=8770
ENV
SITE=$("$DIR/venv/bin/python" -c 'import site; print(site.getsitepackages()[0])')
cat > /etc/systemd/system/editar-worker.service <<UNIT
[Unit]
Description=editar GPU worker (voice, captions, cutouts)
After=network-online.target
Wants=network-online.target

[Service]
User=$RUN_USER
EnvironmentFile=/etc/editar-worker.env
Environment=LD_LIBRARY_PATH=$SITE/nvidia/cublas/lib:$SITE/nvidia/cudnn/lib
WorkingDirectory=$DIR
ExecStart=$DIR/venv/bin/python $DIR/worker.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now editar-worker
# Firewall: allow the Proxmox LAN to reach the worker if ufw is active
if command -v ufw >/dev/null && ufw status | grep -q active; then ufw allow 8770/tcp; fi

echo
echo "Worker running on port 8770. Test:  curl http://localhost:8770/health"
IFACE=$(ip route show default | awk '{print $5; exit}')
echo "Network card: $IFACE  MAC: $(cat /sys/class/net/$IFACE/address)  IP: $(ip -4 -o addr show "$IFACE" | awk '{print $4}')"
echo "For Wake-on-LAN later, enable it in the BIOS and run:"
echo "  sudo nmcli connection modify \"\$(nmcli -g GENERAL.CONNECTION device show $IFACE)\" 802-3-ethernet.wake-on-lan magic"
