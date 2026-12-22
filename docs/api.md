# HTTP API

The dashboard's page uses a JSON API that scripts can use too. All paths start with `/api/`.
The exact response shapes are the TypeScript types in `web/src/api/types.ts`; Python `None`
is `null`. Readings that are not available are `null` or `"n/a"`.

## Access

- **Reading** (GET) needs nothing, as long as the `Host` header names the Jetson.
- **Changing** (POST, DELETE, and the diagnostic bundle download) needs nothing by default
  (`DASHBOARD_REQUIRE_TOKEN=0`). With `DASHBOARD_REQUIRE_TOKEN=1` it needs one of:
  - the request comes from the Jetson itself (loopback, no proxy headers), or
  - the header `X-Dashboard-Token: <token>`.
- A browser request whose `Origin` is another site is refused.

| Status | Body | Meaning |
| --- | --- | --- |
| 400 | `{"error": "Unknown host 'x'. Add it to ALLOWED_HOSTS..."}` | Host not allowed |
| 401 | `{"error": "...", "needs_token": true}` | Token missing or wrong |
| 403 | `{"error": "Cross-origin requests are not allowed"}` | Another site's Origin |
| 404 | `{"error": "not found"}` | Unknown `/api/` path |

Errors are always JSON with an `error` string.

```sh
TOKEN=$(cat ~/.config/jetson-dashboard/token)
curl -s http://jetson.local:5000/api/stats
curl -s -X POST -H "Content-Type: application/json" -H "X-Dashboard-Token: $TOKEN" \
     -d '{"action":"start","mode":"cpu","seconds":60}' http://jetson.local:5000/api/stress
```

## Overview

| Method | Path | Token (when required) | Purpose |
| --- | --- | --- | --- |
| GET | `/api/stats` | | Live readings |
| GET | `/api/device` | | Slow-changing device facts |
| GET | `/api/scan` | | Failed services, recent errors, JetPack, CUDA, ports |
| GET, POST | `/api/pcb` | | Carrier-board checks |
| GET | `/api/auth` | | Can this client use the controls? |
| GET, POST | `/api/stress` | POST | Stress test status, start, stop |
| GET, POST | `/api/ram` | POST | Free memory status and clear |
| GET, POST | `/api/camera` | POST | Camera AI service |
| GET, POST | `/api/power` | POST | Power mode |
| GET, POST, DELETE | `/api/settings` | POST, DELETE | Saved settings |
| GET | `/api/admin` | | Everything the Settings page shows |
| POST | `/api/admin/clocks`, `/fan`, `/swapfile`, `/boot`, `/service`, `/hostname`, `/system`, `/token` | yes | Change the Jetson |
| GET | `/api/admin/bundle` | yes | Diagnostic bundle (zip) |
| GET | `/api/ai/providers` | | AI providers and their state |
| GET | `/api/ai/models?provider=ID` | | Models for one provider |
| POST, DELETE | `/api/ai/key` | yes | Save or remove an API key |
| POST | `/api/ai/release-local` | yes | Unload local models |
| POST | `/api/assistant/chat` | yes | Ask the assistant (server-sent events) |

## Readings

### `GET /api/stats`

One snapshot of every reading, shared between requests for `SNAPSHOT_TTL` seconds (1.5).

| Field | Meaning |
| --- | --- |
| `cpu`, `cores[]` | CPU load % overall and per core |
| `freq`, `freq_max` | CPU clock and its maximum, MHz |
| `gpu`, `gpu_freq` | GPU load %, GPU clock MHz |
| `mem`, `mem_total_mb`, `swap` | Memory used %, total MB, swap used % |
| `disk`, `disk_free_gb` | Root file system used %, free GB |
| `temps{}`, `tmax`, `tcpu`, `tgpu` | Every thermal zone in °C, the hottest, CPU and GPU |
| `rpm`, `pwm` | Fan speed and duty % |
| `rails{}`, `pwr` | INA3221 rails in W, total board power (`VDD_IN`) |
| `oc_events` | Over-current throttle events since boot |
| `net_rx`, `net_tx`, `disk_read`, `disk_write` | Byte counters (the page turns them into rates) |
| `usb`, `eth`, `dp`, `gpio` | Port state, each with `status` and `summary` |
| `procs[]` | Busiest processes: `name`, `cpu`, `mem` |
| `uptime`, `info{}` | Seconds since boot; model, host, IP, OS, kernel, L4T |

### `GET /api/device`

Serial number, software versions (`jetpack`, `l4t`, `cuda`, `tensorrt`, `cudnn`), storage
devices, network interfaces (with Wi-Fi network and signal), Bluetooth, cameras, L4T release.
Cached for a minute.

### `GET /api/scan`

`{failed: [unit], errors: [log line], jetpack, cuda: bool, usb, eth, dp, gpio}`.

### `GET|POST /api/pcb`

Carrier-board checks: `{score, status: "ok"|"warn"|"crit", crit, warn, checks: [{id, name,
status, detail}], log: [line], ts}`. The score is 100 minus 30 per critical and 10 per warning
check. Check ids: `board`, `power`, `thermal`, `pcie`, `nvme`, `i2c`, `usb`, `eth`, `dp`,
`gpio`, `oc`, `kernel`. Read-only, so it needs no token.

### `GET /api/auth`

`{authorized: bool, local: bool}`: whether this client may use the controls, and whether it
counts as the Jetson's own browser.

## Controls

### `GET|POST /api/stress`

GET: `{active, mode, elapsed, remaining, reason, tmax, max_temp, cpu_count, gpu_available,
cpu_tool: "stress-ng"|"python"}`. `reason` says why the last run ended.

POST `{"action": "start", "mode": "cpu"|"gpu"|"both", "seconds": 120}` or
`{"action": "stop"}`. `seconds` is clamped to 10 up to the longest-run limit. Returns the
status; 409 with `error` when refused (cooling down, too hot, GPU unavailable).

### `GET|POST /api/ram`

GET: `{tasks: [{id, label, note, default, processes, rss_mb}], models_default, used_pct,
total_mb, swap_pct, ollama_reachable, models: [{name, size_mb}], reclaimable_mb}`.

POST `{"action": "clear", "models": true, "tasks": ["camera_ai"]}`. Returns
`{before_pct, after_pct, unloaded, stopped_tasks, errors, ...}`. 503 when only models were
asked for and Ollama is not reachable.

### `GET|POST /api/camera`

GET: `{state, running, enabled}`. POST `{"action": "start"|"stop"|"enable"|"disable"}`.

### `GET|POST /api/power`

GET: `{mode_name, mode_id, maxn, normal_name, available, modes: [{id, name}], can_change}`.

POST `{"mode_id": 2}` for any mode in `/etc/nvpmodel.conf`, or `{"mode": "normal"|"maxn"}`
for 25W or MAXN_SUPER. 409 when switching to MAXN during a stress test; 500 when the admin helper is
not installed.

### `GET|POST|DELETE /api/settings`

GET returns the saved settings merged over the defaults, plus what the page needs to draw the
controls:

```json
{
  "stress": {"max_temp": 80, "max_seconds": 600, "cooldown_seconds": 600, "max_oc_events": 25},
  "ram": {"models": true, "tasks": null},
  "bounds": {"max_temp": {"min": 50, "max": 95, "int": false}, "...": {}},
  "env_defaults": {"max_temp": 80, "...": 0},
  "ram_tasks": [{"id": "camera_ai", "label": "Camera AI detection", "note": "...", "default": true}]
}
```

POST a partial change, for example `{"stress": {"max_temp": 75}}`. `null` resets a value to its
default. Out-of-range values are refused with 400. DELETE resets everything.

## Jetson settings (`/api/admin`)

GET `/api/admin`: `{helper: bool, clocks, fan, swap, boot, services, hostname}`.

Every POST below needs the admin helper (`install.sh --admin`) and returns the new state of
what it changed; 500 with `error` when the helper fails.

| Path | Body |
| --- | --- |
| `/api/admin/clocks` | `{"on": true}` |
| `/api/admin/fan` | `{"profile": "quiet"}`, a name from `fan.profiles` |
| `/api/admin/swapfile` | `{"gb": 8}`: 0, 2, 4, 8 or 16. 409 when the disk is too full. |
| `/api/admin/boot` | `{"mode": "desktop"\|"headless"}` |
| `/api/admin/service` | `{"name": "ollama"\|"docker"\|"ssh", "action": "enable"\|"disable"\|"restart"}` |
| `/api/admin/hostname` | `{"name": "my-jetson"}` |
| `/api/admin/system` | `{"action": "reboot"\|"shutdown"\|"restart-dashboard", "confirm": true}`. Runs 2 s later. |
| `/api/admin/token` | `{}`. Returns `{"token": "..."}`; 409 when `DASHBOARD_TOKEN` is set. |

GET `/api/admin/bundle` (token needed) returns `jetson-diagnostics-<date>.zip`.

## AI assistant

### `GET /api/ai/providers`

```json
{
  "providers": [{"id": "anthropic", "label": "Claude", "cloud": true, "needs_key": true,
                 "configured": true, "key_source": "saved", "key_hint": "…a1b2",
                 "available": true, "detail": "", "default_model": "claude-sonnet-5-5"}],
  "default": {"provider": "anthropic", "model": "claude-sonnet-5-5"}
}
```

### `GET /api/ai/models?provider=ID`

`{provider, models: [{id, label, tools}], warning}`. For `ollama` each model also has
`size_mb` and `need_mb`, plus `available_mb` and `loaded`.

### `POST|DELETE /api/ai/key`

`{"provider": "anthropic", "key": "sk-..."}` to save; DELETE with `{"provider": "..."}` to
remove. Keys are never returned.

### `POST /api/ai/release-local`

Unloads every local model. `{freed: [{name, size_mb}], freed_mb}`.

### `POST /api/assistant/chat`

```json
{
  "provider": "anthropic",
  "model": "claude-sonnet-5-5",
  "messages": [{"role": "user", "content": "Why is my fan loud?"}],
  "focus": {"kind": "part", "label": "Fan", "detail": "2150 rpm"},
  "confirm_memory": false
}
```

`provider` and `model` are optional (defaults apply). `messages` have the role `user`
or `assistant`, end with the question, and each is at most 8000 characters. `focus` (optional)
is a part or diagnosis finding the question is about. `confirm_memory: true` loads a local
model even when the memory check says it may not fit.

Problems found before the answer starts are plain JSON:

| Status | Body |
| --- | --- |
| 400 | Invalid request |
| 401 | `{"error", "needs_key": true, "provider"}` |
| 409 | `{"error", "low_memory": true, "need_mb", "available_mb"}` |
| 503 | Ollama is not running |

Otherwise the answer streams as `text/event-stream`, one JSON object per `data:` line:

| `type` | Fields | Meaning |
| --- | --- | --- |
| `start` | `provider`, `model`, `mode` (`tools`/`guided`), `cloud` | Answer started |
| `check` | `label` | A lookup was made |
| `step` | | Lookups happened; following text is a new paragraph |
| `text` | `delta` | Part of the answer |
| `suggest` | `action`, `label`, `reason` | Offer a button: `free_memory`, `power_25w`, `run_diagnosis`, `stop_stress_test` |
| `done` | `usage: {input, output}`, `lookups`, `limited` | Finished |
| `error` | `message`, `kind`, `provider`, `cloud` | Failed. `kind`: `auth`, `credit`, `rate`, `network`, `model`, `memory`, `other` |

## Pages

Every path outside `/api/` returns the app (`static/app/index.html`), so page addresses such as
`/system/monitoring` work on reload. Files under `/assets/` carry a content hash and are cached
for a year.
