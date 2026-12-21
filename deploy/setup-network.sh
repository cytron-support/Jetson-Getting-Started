#!/usr/bin/env bash
# Optional one-time network setup: static IP and an extra mDNS name such as lab-jetson.local.
# Nothing is assumed about your network: pass every value.
#
#   sudo CON="My Wi-Fi" IP=192.168.1.23/24 GW=192.168.1.1 NAME=lab-jetson deploy/setup-network.sh
#
#   CON   NetworkManager connection name (list them with: nmcli con show)
#   IP    static address with prefix; pick one outside your router's DHCP pool
#   GW    gateway (your router)
#   DNS   optional, defaults to the gateway
#   NAME  optional mDNS name (NAME.local); the system host name is not changed
#
# Install the dashboard service itself with deploy/install.sh.
set -euo pipefail
[ "$EUID" -eq 0 ] || { echo "Run with sudo"; exit 1; }

: "${CON:?Set CON to the NetworkManager connection name (nmcli con show)}"
: "${IP:?Set IP to the static address with prefix, e.g. 192.168.1.23/24}"
: "${GW:?Set GW to the gateway address, e.g. 192.168.1.1}"
DNS="${DNS:-$GW}"

# 1. Static IP (survives reboots; reconnects automatically)
nmcli con mod "$CON" ipv4.method manual ipv4.addresses "$IP" ipv4.gateway "$GW" \
      ipv4.dns "$DNS" connection.autoconnect yes

# 2. Optional mDNS name, without renaming the system host name
if [ -n "${NAME:-}" ]; then
  sed -i "s/^#\?host-name=.*/host-name=$NAME/" /etc/avahi/avahi-daemon.conf
  systemctl enable avahi-daemon
  systemctl restart avahi-daemon
  echo "Add $NAME.local to ALLOWED_HOSTS in /etc/default/jetson-dashboard if it differs from the host name."
fi

# Apply the static IP last (the connection may blip for a few seconds)
nmcli con up "$CON" || true
echo "Done."
