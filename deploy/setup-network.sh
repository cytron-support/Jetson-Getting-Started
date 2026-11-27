#!/usr/bin/env bash
# One-time setup: static IP + jetsondiagnose.local + port 80 + start on boot.
# Run:  sudo bash deploy/setup-network.sh
set -euo pipefail
[ "$EUID" -eq 0 ] || { echo "Run with sudo"; exit 1; }

CON="${CON:-Cytron}"                 # NetworkManager connection name
IP="${IP:-192.168.1.23/24}"          # static address (change if it clashes with your router's DHCP pool)
GW="${GW:-192.168.1.1}"
HERE="$(cd "$(dirname "$0")" && pwd)"

# 1. Static IP (survives reboots/resets; reconnects automatically)
nmcli con mod "$CON" ipv4.method manual ipv4.addresses "$IP" ipv4.gateway "$GW" \
      ipv4.dns "$GW 8.8.8.8" connection.autoconnect yes

# 2. mDNS name jetsondiagnose.local (without renaming the system hostname)
sed -i 's/^#\?host-name=.*/host-name=jetsondiagnose/' /etc/avahi/avahi-daemon.conf
systemctl enable avahi-daemon
systemctl restart avahi-daemon

# 3. nginx: port 80 -> Flask :5000 (no port needed in the URL)
cp "$HERE/macmini-nginx.conf" /etc/nginx/sites-available/macmini
ln -sf /etc/nginx/sites-available/macmini /etc/nginx/sites-enabled/macmini
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx
systemctl restart nginx

# 4. App on boot (already enabled, make sure)
systemctl enable macmini.service
systemctl restart macmini.service

# Apply the static IP last (Wi-Fi may blip for a few seconds)
nmcli con up "$CON" || true
echo "Done. Open http://jetsondiagnose.local"
