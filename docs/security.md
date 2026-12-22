# Security

The dashboard is made for a Jetson on your desk or your own network. Anyone who can reach it
can see the readings. By default they can also use the controls; with `DASHBOARD_REQUIRE_TOKEN=1`
only the Jetson's own browser, or a browser with the dashboard token, can change anything. It has no user accounts and no HTTPS of its own.

## How a request is checked

```mermaid
flowchart TD
    R[Request] --> H{Host header names<br/>this Jetson?}
    H -- No --> H1[400 Unknown host]
    H -- Yes --> M{Changes something?<br/>POST, DELETE, or a<br/>protected download}
    M -- No --> OK[Answered]
    M -- Yes --> O{Origin is another site?}
    O -- Yes --> O1[403 Cross-origin]
    O -- No --> L{From the Jetson itself<br/>and not via a proxy?}
    L -- Yes --> OK
    L -- No --> T{Valid X-Dashboard-Token?}
    T -- Yes --> OK
    T -- No --> T1[401 Needs the token]
```

1. **Allowed hosts**, on every request. The address in the browser must be this Jetson:
   `localhost`, its host name, `<name>.local`, one of its IP addresses, or a name in
   `ALLOWED_HOSTS`. This blocks DNS rebinding, where a web page on another site points its own
   domain at your Jetson.
2. **Same origin**, on requests that change something. A request sent by another website
   through your browser is refused.
3. **Token**, on requests that change something, only when `DASHBOARD_REQUIRE_TOKEN=1`. By
   default it is off and any device that can open the dashboard can use the controls. When on, requests from the Jetson's own browser
   (loopback, and not forwarded by nginx) are trusted. Others must send the token in the
   `X-Dashboard-Token` header; the dashboard does this for you once you have entered it.

## The dashboard token

- Made on first start: 24 random characters, saved in `~/.config/jetson-dashboard/token`
  (mode 0600). Or set your own with `DASHBOARD_TOKEN` in `/etc/default/jetson-dashboard`.
- See it: `cat ~/.config/jetson-dashboard/token` on the Jetson, or **Settings > Access** in the
  Jetson's own browser. It is also printed when you run `app.py` in a terminal.
- Each browser stores it after you enter it once.
- **Make a new token** (Settings > Access) replaces it at once; every other device must enter
  the new one. Do this if the token may have leaked.
- To require it on the Jetson too, set `TRUST_LOOPBACK=0`.

## The root helper

The dashboard runs as your normal user, never as root. Settings that need root go through one
script, `/usr/local/sbin/jetson-dashboard-helper`, installed by `install.sh --admin`.

```mermaid
flowchart LR
    D[Dashboard<br/>your user] -- "sudo -n helper, fixed command" --> S{sudoers rule:<br/>exact commands only}
    S -- allowed --> H[Helper, root:<br/>checks every argument again]
    S -- anything else --> X[Refused: password needed]
    H --> A[nvpmodel, jetson_clocks,<br/>nvfancontrol, swap, systemctl,<br/>hostnamectl, dmesg]
```

The sudoers rule (`/etc/sudoers.d/jetson-dashboard-helper`) lets your user run only these, with
no password:

| Command | Limits |
| --- | --- |
| `power <id>` | Only IDs listed in `/etc/nvpmodel.conf` |
| `clocks on` / `off` | `jetson_clocks`, and restoring the clocks it saved |
| `fan <profile>` | Only profiles in `/etc/nvfancontrol.conf` |
| `swapfile 0/2/4/8/16` | Only `/swapfile`; needs the size plus 5 GB free |
| `boot desktop` / `headless` | Default systemd target |
| `service enable/disable/restart` | Only `ollama`, `docker`, `ssh`; SSH cannot be restarted |
| `hostname <name>` | Lowercase letters, digits and hyphens |
| `system reboot` / `shutdown` / `restart-dashboard` | |
| `dmesg` | Last 400 kernel log lines, for the diagnostic bundle |

Without `--admin` there is no sudoers rule at all, and the Settings page is read-only. Remove
the helper and its rule with `sudo deploy/install.sh --uninstall`.

## What else is protected

- **API keys** are kept in a 0600 file, never sent to a browser (only the last four
  characters), and never put in the diagnostic bundle.
- **Free memory** only stops processes of your own user that match a known task, and never the
  dashboard or anything above it.
- **The assistant** is read-only: it can look things up and suggest an action, never run one.
- **Input** is checked on the server: every number has a range, every name a pattern.
- **Every command** the dashboard runs has a time limit.

## What is not protected

- **No HTTPS**. On the network, the token and readings travel unencrypted. Someone who can
  watch your network can read them.
- **Readings are public** to anyone who can reach the port: host name, IP addresses, running
  processes, log lines.
- **No login and no rate limit.** With `DASHBOARD_REQUIRE_TOKEN=0` (the default) there is no gate
  on controls beyond the host and same-origin checks. Set it to `1` on a shared network.
- **Anything running as your user** on the Jetson can read the token and API keys.

## Recommendations

- Keep the dashboard on a network you trust. Do not forward its port from your router to the
  internet.
- For remote access, use a VPN (WireGuard, Tailscale) or an SSH tunnel:
  `ssh -L 5000:127.0.0.1:5000 <user>@<jetson>`, then open `http://localhost:5000`. Through a
  tunnel the dashboard sees a request from the Jetson itself, so no token is asked: SSH has
  already checked who you are.
- To use it only on the Jetson, set `HOST=127.0.0.1` (without nginx).
- Make a new token if a device that had it is lost or given away.
- Install `--admin` only if you want the Settings page to change the system.
- Use a firewall if the Jetson is on a shared network, for example
  `sudo ufw allow from 192.168.1.0/24 to any port 5000`.
