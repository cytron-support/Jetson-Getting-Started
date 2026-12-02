# Security

This page lists the security risks of running the dashboard on a Jetson, and
especially on many of them. It is based on a read of `app.py`, the README and
the files in `deploy/`; it has not been through a penetration test.

The short version: **the dashboard has no login and listens on every network
interface.** Treat any network that can reach it as fully trusted, or put
access control in front of it.

## Risks

### High

| Risk | Detail |
| --- | --- |
| No authentication, bound to `0.0.0.0` | Anyone who can reach port 5000 (or port 80 through the nginx config) can use every endpoint: run the stress test, start or stop the camera service, switch the power mode, run Free memory, and read telemetry (hostname, processes, USB, network, GPIO, kernel logs). |
| Cross-origin check is not access control | `_same_origin()` rejects only requests whose `Origin` header names another site. Requests with no `Origin` header (`curl`, scripts, other devices) pass. It protects against other websites driving your browser, nothing more. |
| Fleet-wide exposure | Identical, unauthenticated installs mean one compromised device on the LAN can scan for port 5000 and control every Jetson. |

### Medium

| Risk | Detail |
| --- | --- |
| Stored cloud API keys | Keys are saved as plain JSON in `~/.config/macmini/ai_keys.json` (mode 0600). Anyone with access as that user, or a copy of the file, gets the key. Reusing one key on every device makes a single stolen device expose all of them. |
| Unauthenticated key and sign-in endpoints | Anyone on the LAN can spend your key's quota through `/api/chat`, overwrite or delete keys through `/api/ai/key`, and start, cancel or sign out the Codex sign-in. |
| Sudoers rule for `nvpmodel` | `deploy/macmini-nvpmodel.sudoers` lets the dashboard user run exactly `nvpmodel -m 1` and `-m 2` as root without a password. It is tightly scoped, but anything running as that user can change the power mode. Do not widen it. |
| Telemetry sent to cloud AI | With OpenAI, Claude or Codex selected, questions and live system data (hostnames, process names, IPs, kernel log lines) leave the device. The local Ollama default stays on the device. |
| Remote Ollama server | Ollama has no authentication. With `OLLAMA_HOST=0.0.0.0`, anyone on the network can use that server's GPU and models. |
| Plain HTTP | Nothing is encrypted, including keys typed into the dashboard and chat contents. Anyone sniffing the network can read them. |

### Lower

| Risk | Detail |
| --- | --- |
| No rate limiting | `/api/chat` and the stress test can be called repeatedly to load the board. The stress test is bounded by temperature, time, cooldown and over-current limits. |
| Logs | `app.log` can contain telemetry and error details. |
| Flask debug mode | It is off (`debug=False`). Keep it off: the Flask debugger allows remote code execution. |

## Hardening checklist

1. **Bind to localhost.** Run Flask on `127.0.0.1` and expose it only through a
   reverse proxy. The shipped `deploy/macmini-nginx.conf` proxies to Flask but
   adds **no authentication or TLS**; add `auth_basic` and a certificate.
2. **Restrict the network.** Use a firewall rule or VLAN so only your admin
   machine can reach port 80 or 5000.
3. **Keep cloud keys off the devices.** Use the local Ollama default, or a
   remote Ollama server on a restricted network.
4. **If you must use cloud keys,** give each device its own key with a spend
   limit, so one stolen device does not expose the others.
5. **Skip the sudoers rule** on devices that do not need power-mode switching.
6. **Protect a remote Ollama server** with a firewall rule that allows only the
   Jetsons, or an authenticating proxy.
7. **Do not commit credentials.** Use environment variables or an untracked
   `.env`.

## Not implemented

The app has no built-in access check. A token in a request header, verified on
every endpoint, would close the biggest gap without needing a proxy. Until
then, use the checklist above.
