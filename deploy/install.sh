#!/usr/bin/env bash
# Install, update or remove the Jetson Getting Started dashboard on a Jetson Orin Nano.
#
#   sudo deploy/install.sh                 the dashboard as a service on port 5000
#   sudo deploy/install.sh --admin         also the root helper behind the Settings page
#                                          (power modes, clocks, fan, swap, boot mode, services,
#                                          host name, restart and shut down). Recommended.
#   sudo deploy/install.sh --nginx         also nginx on port 80; the app then listens on 127.0.0.1
#   sudo deploy/install.sh --uninstall     remove everything this script installed
#
# Run it again at any time to update after `git pull`, or to add an option. Your settings in
# /etc/default/jetson-dashboard, the token, saved settings and API keys are kept.
# Run it with sudo from your normal account: the service runs as that user, never as root.
set -euo pipefail

SERVICE=jetson-dashboard
ENV_FILE=/etc/default/$SERVICE
UNIT_FILE=/etc/systemd/system/$SERVICE.service
HELPER=/usr/local/sbin/jetson-dashboard-helper
HELPER_SUDOERS=/etc/sudoers.d/jetson-dashboard-helper
OLD_POWER_SUDOERS=/etc/sudoers.d/jetson-dashboard-nvpmodel
HELPER_STATE=/var/lib/jetson-dashboard
NGINX_SITE=/etc/nginx/sites-available/$SERVICE
NGINX_LINK=/etc/nginx/sites-enabled/$SERVICE

# ---- output ------------------------------------------------------------------------------------
if [ -t 1 ]; then BOLD=$'\e[1m'; GREEN=$'\e[32m'; YELLOW=$'\e[33m'; RED=$'\e[31m'; RESET=$'\e[0m'
else BOLD=""; GREEN=""; YELLOW=""; RED=""; RESET=""; fi
step() { echo; echo "${BOLD}==> $*${RESET}"; }
ok()   { echo "    ${GREEN}ok${RESET}  $*"; }
note() { echo "    ${YELLOW}!${RESET}   $*"; }
die()  { echo; echo "${RED}Error:${RESET} $*" >&2; exit 1; }

usage() {
  sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

# ---- options -----------------------------------------------------------------------------------
WITH_ADMIN=0
WITH_NGINX=0
UNINSTALL=0
for arg in "$@"; do
  case "$arg" in
    --admin) WITH_ADMIN=1 ;;
    --nginx) WITH_NGINX=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --power) die "--power was replaced by --admin, which covers every power mode: sudo $0 --admin" ;;
    -h|--help) usage 0 ;;
    *) echo "Unknown option: $arg"; echo; usage 1 ;;
  esac
done

# ---- checks that apply to every run ------------------------------------------------------------
[ "$EUID" -eq 0 ] || die "run it with sudo: sudo $0 $*"
APP_USER="${SUDO_USER:-}"
[ -n "$APP_USER" ] && [ "$APP_USER" != root ] \
  || die "run it with sudo from your normal account, not from a root shell."
APP_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
HERE="$APP_DIR/deploy"
CONFIG_DIR="$APP_HOME/.config/jetson-dashboard"

# ---- uninstall ---------------------------------------------------------------------------------
if [ "$UNINSTALL" -eq 1 ]; then
  step "Removing the dashboard"
  if [ -f "$UNIT_FILE" ]; then
    systemctl disable --now "$SERVICE.service" >/dev/null 2>&1 || true
    ok "service stopped and disabled"
  fi
  rm -f "$UNIT_FILE" "$ENV_FILE"
  systemctl daemon-reload
  ok "service and settings file removed"

  rm -f "$HELPER" "$HELPER_SUDOERS" "$OLD_POWER_SUDOERS"
  rm -rf "$HELPER_STATE"
  ok "root helper and sudoers rules removed"

  if [ -e "$NGINX_SITE" ] || [ -L "$NGINX_LINK" ]; then
    rm -f "$NGINX_LINK" "$NGINX_SITE"
    # Put nginx's own default site back if nothing else is served.
    if [ -e /etc/nginx/sites-available/default ] && [ -z "$(ls -A /etc/nginx/sites-enabled 2>/dev/null)" ]; then
      ln -s /etc/nginx/sites-available/default /etc/nginx/sites-enabled/default
    fi
    nginx -t >/dev/null 2>&1 && systemctl reload nginx || true
    ok "nginx site removed"
  fi

  echo
  echo "Done. Kept, in case you want them:"
  echo "  - $APP_DIR (the project; delete the folder to remove it)"
  echo "  - $CONFIG_DIR (token, saved settings, API keys)"
  echo "    remove with: rm -rf $CONFIG_DIR $APP_HOME/.cache/jetson-dashboard-stress"
  echo "  - changes made from the dashboard: swap file, boot mode, fan profile, host name, power mode"
  exit 0
fi

# ---- install: preflight ------------------------------------------------------------------------
step "Checking this machine"
[ "$(uname -s)" = Linux ] && [ "$(uname -m)" = aarch64 ] \
  || die "this dashboard runs on a Jetson Orin Nano (Linux, arm64). This machine is $(uname -s) $(uname -m)."
if [ -r /etc/nv_tegra_release ]; then
  ok "$(head -n 1 /etc/nv_tegra_release | sed 's/^# *//; s/, *GCID.*//')"
  grep -q "R36" /etc/nv_tegra_release || note "JetPack 6 (L4T R36) is expected; other versions are untested."
else
  die "/etc/nv_tegra_release not found: this does not look like a Jetson with JetPack installed."
fi
model="$(tr -d '\0' 2>/dev/null < /proc/device-tree/model || true)"
case "$model" in
  *"Orin Nano"*) ok "$model" ;;
  *) note "board reports \"${model:-unknown}\"; the dashboard is made for the Orin Nano developer kit." ;;
esac

command -v python3 >/dev/null || die "python3 is missing: sudo apt install python3"
python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' \
  || die "Python 3.10 or newer is needed; this is $(python3 -V 2>&1)."
ok "$(python3 -V 2>&1)"

[ -f "$APP_DIR/static/app/index.html" ] \
  || die "static/app/index.html is missing, so the page cannot load. Get a complete copy of the project,
       or build it on a development machine (cd web && npm ci && npm run build) and copy static/app here."
[ -s "$APP_DIR/.github/skills/jetson-hardware-assistant/SKILL.md" ] \
  || die ".github/skills/jetson-hardware-assistant/SKILL.md is missing; the dashboard will not start without it."
ok "project files in $APP_DIR"
ok "service will run as $APP_USER"

# ---- packages ----------------------------------------------------------------------------------
step "Installing system packages"
need=()
python3 -c 'import ensurepip, venv' 2>/dev/null || need+=("python3-venv")
[ "$WITH_NGINX" -eq 1 ] && ! command -v nginx >/dev/null && need+=("nginx")
if [ "${#need[@]}" -gt 0 ]; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${need[@]}" >/dev/null || die "could not install ${need[*]}"
  ok "installed ${need[*]}"
else
  ok "required packages are present"
fi
# Optional: stress-ng makes the CPU stress test stronger. Not fatal if it cannot be installed (offline).
if ! command -v stress-ng >/dev/null; then
  if DEBIAN_FRONTEND=noninteractive apt-get install -y -qq stress-ng >/dev/null 2>&1; then
    ok "installed stress-ng (CPU stress test)"
  else
    note "stress-ng could not be installed; the CPU stress test will use Python workers instead."
  fi
fi
[ -x /usr/local/cuda/bin/nvcc ] || note "CUDA compiler not found: the GPU stress test needs it (sudo apt install nvidia-jetpack)."

# ---- Python environment ------------------------------------------------------------------------
step "Setting up the Python environment"
if [ -d "$APP_DIR/.venv" ] && ! "$APP_DIR/.venv/bin/python" -c 'import sys' 2>/dev/null; then
  note "the existing .venv is broken; making a new one"
  rm -rf "$APP_DIR/.venv"
fi
[ -x "$APP_DIR/.venv/bin/python" ] || sudo -u "$APP_USER" python3 -m venv "$APP_DIR/.venv"
sudo -u "$APP_USER" "$APP_DIR/.venv/bin/pip" install -q --disable-pip-version-check -r "$APP_DIR/requirements.txt" \
  || die "pip could not install requirements.txt (is the Jetson online?)"
ok "Flask and waitress installed in $APP_DIR/.venv"

# ---- settings file -----------------------------------------------------------------------------
step "Settings"
if [ ! -f "$ENV_FILE" ]; then
  install -m 0644 "$HERE/jetson-dashboard.env" "$ENV_FILE"
  ok "created $ENV_FILE"
else
  ok "kept your $ENV_FILE"
fi
if [ "$WITH_NGINX" -eq 1 ]; then
  sed -i -E 's/^#?HOST=.*/HOST=127.0.0.1/' "$ENV_FILE"
  ok "HOST=127.0.0.1 (only nginx can reach the app)"
fi
PORT="$(sed -n -E 's/^PORT=([0-9]+).*/\1/p' "$ENV_FILE" | tail -n 1)"
PORT="${PORT:-5000}"

# ---- systemd service ---------------------------------------------------------------------------
step "Service"
sed -e "s|__USER__|$APP_USER|g" -e "s|__APP_DIR__|$APP_DIR|g" "$HERE/jetson-dashboard.service" > "$UNIT_FILE"
systemctl daemon-reload
systemctl enable "$SERVICE.service" >/dev/null 2>&1
ok "$SERVICE.service installed and enabled at boot"

# ---- root helper (--admin) ---------------------------------------------------------------------
install_sudoers() {  # template, target
  local tmp
  tmp="$(mktemp)"
  sed "s|__USER__|$APP_USER|g" "$1" > "$tmp"
  visudo -cqf "$tmp" || { rm -f "$tmp"; die "the sudoers rule $1 did not pass visudo; nothing was changed."; }
  install -m 0440 -o root -g root "$tmp" "$2"
  rm -f "$tmp"
}

if [ "$WITH_ADMIN" -eq 1 ]; then
  step "Root helper for the Settings page"
  install -m 0755 -o root -g root "$HERE/jetson-dashboard-helper" "$HELPER"
  install_sudoers "$HERE/jetson-dashboard-helper.sudoers" "$HELPER_SUDOERS"
  install -d -m 0755 "$HELPER_STATE"
  ok "$HELPER"
  ok "$HELPER_SUDOERS (fixed commands only)"
  if [ -e "$OLD_POWER_SUDOERS" ]; then
    rm -f "$OLD_POWER_SUDOERS"
    ok "removed the old power-only rule; the helper covers it"
  fi
elif [ -e "$OLD_POWER_SUDOERS" ] && [ ! -x "$HELPER" ]; then
  step "Power mode switch"
  note "this Jetson has the old power-only rule, which this version no longer uses."
  note "to keep switching power modes from the dashboard, run: sudo $0 --admin"
elif [ -x "$HELPER" ]; then
  # Already installed earlier: keep it up to date with this version of the project.
  step "Updating the root helper"
  install -m 0755 -o root -g root "$HERE/jetson-dashboard-helper" "$HELPER"
  install_sudoers "$HERE/jetson-dashboard-helper.sudoers" "$HELPER_SUDOERS"
  ok "updated"
fi

# ---- nginx (--nginx) ---------------------------------------------------------------------------
if [ "$WITH_NGINX" -eq 1 ]; then
  step "nginx on port 80"
  sed "s|127.0.0.1:5000|127.0.0.1:$PORT|g" "$HERE/jetson-dashboard-nginx.conf" > "$NGINX_SITE"
  chmod 0644 "$NGINX_SITE"
  ln -sf "$NGINX_SITE" "$NGINX_LINK"
  if [ -L /etc/nginx/sites-enabled/default ]; then
    rm -f /etc/nginx/sites-enabled/default
    ok "turned off nginx's default site (it also listens on port 80)"
  fi
  nginx -t -q || die "nginx rejected the configuration (see above)."
  systemctl enable --now nginx >/dev/null 2>&1
  systemctl reload nginx
  ok "nginx serves the dashboard on port 80"
elif [ -e "$NGINX_SITE" ]; then
  # Installed earlier: refresh it, keep it.
  sed "s|127.0.0.1:5000|127.0.0.1:$PORT|g" "$HERE/jetson-dashboard-nginx.conf" > "$NGINX_SITE"
  nginx -t -q 2>/dev/null && systemctl reload nginx || true
fi

# ---- start and check ---------------------------------------------------------------------------
step "Starting the dashboard"
systemctl restart "$SERVICE.service"
up=0
for _ in $(seq 1 30); do
  if python3 - "$PORT" <<'EOF' 2>/dev/null
import sys, urllib.request
req = urllib.request.Request(f"http://127.0.0.1:{sys.argv[1]}/api/stats", headers={"Host": "localhost"})
urllib.request.urlopen(req, timeout=3).read()
EOF
  then up=1; break; fi
  sleep 1
done
if [ "$up" -ne 1 ]; then
  journalctl -u "$SERVICE" -n 20 --no-pager || true
  die "the dashboard did not answer on port $PORT. The log is above; see docs/troubleshooting.md."
fi
ok "answering on port $PORT"

# ---- summary -----------------------------------------------------------------------------------
name="$(hostname)"
if [ "$WITH_NGINX" -eq 1 ] || [ -L "$NGINX_LINK" ]; then suffix=""; else suffix=":$PORT"; fi
ip="$(hostname -I 2>/dev/null | awk '{print $1}')"

echo
echo "${GREEN}${BOLD}The dashboard is installed and running.${RESET}"
echo
echo "  On the Jetson:          http://localhost$suffix/"
echo "  From another computer:  http://$name.local$suffix/${ip:+   or   http://$ip$suffix/}"
echo
echo "  Controls from other devices ask once for the dashboard token:"
echo "      cat $CONFIG_DIR/token"
if [ -x "$HELPER" ]; then
  echo "  Settings that change the Jetson: on."
else
  echo "  Settings that change the Jetson: off. Turn them on with: sudo $0 --admin"
fi
echo
echo "  Log:       journalctl -u $SERVICE -f"
echo "  Settings:  $ENV_FILE  (then: sudo systemctl restart $SERVICE)"
echo "  Guide:     $APP_DIR/docs/getting-started.md"
