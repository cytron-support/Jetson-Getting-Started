# Installation

Everything about putting the dashboard on a Jetson Orin Nano, keeping it up to date, and
taking it off again. For a first install with explanations, see
[Getting started](getting-started.md).

## Requirements

| | |
| --- | --- |
| Board | Jetson Orin Nano developer kit (8 GB, original or Super) |
| Software | JetPack 6 (L4T R36, Ubuntu 22.04, Python 3.10) |
| Packages | `git` to download it. The installer adds `python3-venv` and `stress-ng` itself. |
| Optional | `stress-ng` (CPU stress test), CUDA toolkit (GPU stress test, part of JetPack), nginx (port 80), Ollama (local AI) |
| Disk | About 100 MB for the dashboard and its Python environment, more for AI models |

The front end is prebuilt in `static/app/`, so the Jetson does not need Node.js. The only
Python packages are Flask and waitress (`requirements.txt`). The full list is in [Dependencies](dependencies.md).

## What runs where

```mermaid
flowchart LR
    subgraph LAN[Your network]
        L[Laptop or phone<br/>browser]
    end
    subgraph J[Jetson Orin Nano]
        B[Jetson's own<br/>browser]
        X[nginx :80<br/>optional]
        D[jetson-dashboard service<br/>waitress :5000<br/>runs as your user]
        H[jetson-dashboard-helper<br/>root, fixed commands]
        K[(sysfs, procfs,<br/>journal, nvpmodel)]
        O[Ollama :11434<br/>optional]
    end
    C[Cloud AI APIs<br/>optional]
    L --> X --> D
    L -- without nginx --> D
    B --> D
    D --> K
    D -- sudo -n --> H
    D --> O
    D --> C
```

## Install as a service

```sh
sudo apt update && sudo apt install -y git
git clone https://github.com/cytron-support/Jetson-Getting-Started.git
cd Jetson-Getting-Started
sudo deploy/install.sh --admin
```

Run `install.sh` with `sudo` from your normal user account (not from a root shell). The
service runs as that user. Leave the project folder where it is: the service runs from it.
`sudo deploy/install.sh --help` lists the options.

### Options

| Option | What it does |
| --- | --- |
| (none) | The `jetson-dashboard` service on port 5000, on all network interfaces. Settings that change the Jetson are read-only. |
| `--admin` | Also installs the root helper behind the Settings page: power modes, maximum clocks, fan profile, swap file, boot mode, services, host name, restart and shut down, and the kernel log in the diagnostic bundle. **Recommended.** |
| `--nginx` | Also puts nginx on port 80 in front of the dashboard, so the address has no `:5000`. The dashboard then listens on 127.0.0.1 only. |
| `--uninstall` | Removes everything the installer added. See [Uninstall](#uninstall). |
| `--help` | Shows the options. |

Options can be combined, and `install.sh` can be run again at any time to update or to add an
option:

```sh
sudo deploy/install.sh --admin --nginx
```

Older versions had a `--power` option for the power mode switch alone. `--admin` replaces it
and covers every power mode; the installer removes the old rule when you run it with `--admin`.

### What the installer does

```mermaid
flowchart TD
    S[sudo deploy/install.sh] --> C{Jetson with JetPack,<br/>Python 3.10+, built page,<br/>assistant guide present?}
    C -- No --> X[Stops and says what is missing]
    C -- Yes --> P[apt: python3-venv if needed,<br/>stress-ng if possible,<br/>nginx with --nginx]
    P --> V[Python venv +<br/>Flask, waitress]
    V --> E[Settings file:<br/>created once, then kept]
    E --> U[Write and enable<br/>jetson-dashboard.service]
    U --> A{--admin?}
    A -- Yes --> A1[Root helper + sudoers rule,<br/>checked with visudo]
    A -- No, but installed before --> A2[Update the helper]
    A -- No --> N
    A1 --> N{--nginx?}
    A2 --> N
    N -- Yes --> N1[nginx site on port 80,<br/>HOST=127.0.0.1]
    N -- No --> R
    N1 --> R[Restart, wait until the<br/>dashboard answers]
    R --> D[Print addresses,<br/>token file, next steps]
```

1. **Checks** that this is a Jetson (arm64 Linux with `/etc/nv_tegra_release`), notes the
   JetPack version and board model, and that Python is 3.10 or newer. It stops with a clear
   message if `static/app/index.html` or the assistant guide (`SKILL.md`) is missing, because
   the dashboard cannot work without them.
2. **Packages**: installs `python3-venv` if Python cannot make a virtual environment, and nginx
   with `--nginx`. It also tries to install `stress-ng` for the stress test; if that fails
   (for example offline) it carries on. It warns if the CUDA compiler for the GPU stress test is
   missing.
3. **Python**: makes `.venv/` (or replaces a broken one) and installs `requirements.txt`.
4. **Settings**: copies `deploy/jetson-dashboard.env` to `/etc/default/jetson-dashboard` the
   first time, and keeps your copy after that. `--nginx` sets `HOST=127.0.0.1` in it.
5. **Service**: writes `/etc/systemd/system/jetson-dashboard.service` and enables it at boot.
6. **Root helper** with `--admin`: installs `/usr/local/sbin/jetson-dashboard-helper` and
   `/etc/sudoers.d/jetson-dashboard-helper` (checked with `visudo` first; nothing changes if it
   fails). If the helper was installed before, every later run updates it.
7. **nginx** with `--nginx`: adds the `jetson-dashboard` site on the dashboard's port, turns off
   nginx's own `default` site (it also wants port 80), and reloads nginx.
8. **Start**: restarts the service and waits up to 30 seconds for it to answer. If it does not,
   it shows the last log lines and stops.
9. **Summary**: the addresses to open (`localhost`, `<host name>.local` and the IP), where the
   token is, whether the Settings helper is on, and where the log and settings are.

### Files it creates

| Path | What |
| --- | --- |
| `<project>/.venv/` | Python environment |
| `/etc/default/jetson-dashboard` | Settings (environment variables), see [Configuration](configuration.md) |
| `/etc/systemd/system/jetson-dashboard.service` | The service |
| `/usr/local/sbin/jetson-dashboard-helper` | With `--admin` |
| `/etc/sudoers.d/jetson-dashboard-helper` | With `--admin` |
| `/var/lib/jetson-dashboard/` | With `--admin`: clocks saved before Maximum clocks |
| `/etc/nginx/sites-available/jetson-dashboard` (+ link in `sites-enabled`) | With `--nginx` |

At run time the dashboard also keeps files in `~/.config/jetson-dashboard/` (token, saved
settings, API keys) and `~/.cache/jetson-dashboard-stress/` (the compiled GPU stress program).

## Check that it is running

```sh
systemctl status jetson-dashboard           # should say active (running)
journalctl -u jetson-dashboard -f           # follow its log
curl -s http://127.0.0.1:5000/api/stats | head -c 300; echo
```

Then open `http://localhost:5000` on the Jetson, or `http://<jetson-name>.local:5000` from
another computer (no `:5000` with `--nginx`).

## Optional extras

### Stress test tools

The installer adds `stress-ng` when it can. If it could not (it was offline), install it later
with `sudo apt install -y stress-ng`. Without it the CPU test uses plain Python workers instead. The GPU test compiles a
small CUDA program the first time it runs, using `/usr/local/cuda/bin/nvcc`, which comes with
JetPack. If `nvcc` is missing, install the CUDA toolkit with `sudo apt install nvidia-jetpack`.

### Ollama, for a local AI model

```sh
curl -fsSL https://ollama.com/install.sh | sh
sudo systemctl enable --now ollama
ollama pull nemotron-3-nano:4b
```

`nemotron-3-nano:4b` is the default local model. On an 8 GB board a local model uses most of
the memory: add a swap file (**Settings > Memory and services > Swap**, 8 GB is a good
choice) before using bigger models. See [AI assistant](assistant.md).

### Camera AI at boot

The **Camera AI** control starts and stops a user service named `ai_camera.service` (change
the name with `CAMERA_UNIT`). The dashboard does not ship that service: it is for a camera
demo you install yourself. For it to start at boot without anyone logging in, enable lingering
for your user once:

```sh
sudo loginctl enable-linger $USER
```

### Static IP and a .local name

`deploy/setup-network.sh` gives the Jetson a fixed address and, optionally, an extra mDNS name
(for example `lab-jetson.local`) without renaming the system. Nothing is assumed about your
network; pass every value:

```sh
nmcli con show                                   # find your connection name
sudo CON="My Wi-Fi" IP=192.168.1.23/24 GW=192.168.1.1 NAME=lab-jetson deploy/setup-network.sh
```

| Variable | Meaning |
| --- | --- |
| `CON` | NetworkManager connection name |
| `IP` | Static address with prefix. Pick one outside your router's DHCP range. |
| `GW` | Gateway (your router) |
| `DNS` | Optional, defaults to the gateway |
| `NAME` | Optional mDNS name, served as `NAME.local` |

If you add a `NAME` that differs from the host name, add `NAME.local` to `ALLOWED_HOSTS` in
`/etc/default/jetson-dashboard` and restart the service. The connection may drop for a few
seconds when the static address is applied.

## Run it without installing

For a quick try, or to see the log in the terminal:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python app.py
```

It listens on port 5000 on all interfaces and prints the dashboard token. Stop it with
**Ctrl+C**. If the service is already running on port 5000, use another port:
`PORT=5050 .venv/bin/python app.py`.

## Update

```sh
cd ~/Jetson-Getting-Started          # wherever you cloned it
git pull
sudo deploy/install.sh               # add --nginx if you use it
```

Running the installer again updates the Python packages, the service file, and the helper and
nginx site if they were installed before (no need to repeat `--admin`). It keeps `/etc/default/jetson-dashboard`, the token, saved settings and API keys. If you only
pulled new code and nothing in `deploy/` or `requirements.txt` changed,
`sudo systemctl restart jetson-dashboard` is enough.

## Change settings

Edit `/etc/default/jetson-dashboard`, then restart:

```sh
sudo nano /etc/default/jetson-dashboard
sudo systemctl restart jetson-dashboard
```

Every variable is listed in [Configuration](configuration.md).

## Uninstall

```sh
cd ~/Jetson-Getting-Started          # wherever you cloned it
sudo deploy/install.sh --uninstall
```

This stops and removes the service, the settings file, the root helper and its sudoers rules
(including the old power-only rule), and the nginx site; it turns nginx's `default` site back
on if nothing else is served. It keeps, and tells you about:

- the project folder (delete it to remove the dashboard completely);
- your token, saved settings and API keys in `~/.config/jetson-dashboard/`. Remove them with
  `rm -rf ~/.config/jetson-dashboard ~/.cache/jetson-dashboard-stress`;
- changes made through the dashboard: a swap file at `/swapfile`, the boot mode, the fan
  profile, the host name and the power mode. Change them back first, in Settings, if you want
  the board as it was.
