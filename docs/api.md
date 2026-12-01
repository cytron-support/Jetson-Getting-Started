# HTTP API

All endpoints are served by `app.py` on the dashboard's port (default `5000`).
Responses are JSON. There is no authentication; see the security notes in the
[README](../README.md#security-notes).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/` | The dashboard page. |
| GET | `/api/stats` | Full telemetry snapshot. |
| GET | `/api/scan` | Failed services, recent errors, JetPack/CUDA, I/O ports. |
| GET, POST | `/api/pcb` | Carrier-board diagnosis report. |
| GET, POST | `/api/diagnose` | AI diagnosis of the current snapshot. |
| POST | `/api/chat` | AI chat grounded in live telemetry. |
| GET, POST | `/api/stress` | Stress test status and control. |
| GET, POST | `/api/ram` | RAM status; unload Ollama models and stop optional tasks. |
| GET, POST | `/api/camera` | Start, stop or read the camera AI service (`ai_camera.service`). |
| GET, POST | `/api/power` | Read or switch the Jetson power mode (MAXN_SUPER or 25W). |
| GET, POST, DELETE | `/api/ai/*` | AI provider list, models, API keys, RAM release and Codex sign-in (see below). |

## `GET /api/stats`

Returns the snapshot used by the charts and the AI context. Main fields:

| Field | Meaning |
| --- | --- |
| `cpu`, `cores`, `freq` | Overall CPU %, per-core %, current frequency. |
| `gpu` | GPU load %. |
| `mem`, `mem_total_mb`, `swap` | Memory %, total MB, swap %. |
| `disk`, `disk_free_gb` | Root filesystem use % and free GB. |
| `temps`, `tmax`, `tcpu`, `tgpu` | Thermal zones, hottest, CPU and GPU temperatures (°C). |
| `rpm`, `pwm` | Fan speed and PWM duty. |
| `rails`, `pwr` | INA3221 rail readings and total power. |
| `usb`, `eth`, `dp`, `gpio` | Port and header state. |
| `procs` | Top processes by CPU. |
| `uptime`, `info` | Uptime and device info (model, host, IP, OS, kernel, L4T). |

Unavailable values are reported as `n/a` instead of failing the request.

## `GET /api/scan`

```json
{ "failed": ["some.service"], "errors": ["..."], "jetpack": "# R36 ...",
  "cuda": true, "usb": [], "eth": {}, "dp": {}, "gpio": {} }
```

## `GET|POST /api/pcb`

Returns a list of checks, each with a status of `ok`, `warn` or `crit`, plus
recent matching kernel log lines and a timestamp:

```json
{ "checks": [ { "id": "power", "name": "Power rails (INA3221)",
                "status": "ok", "detail": "..." } ],
  "log": ["..."], "ts": 1764000000 }
```

Check ids: `board`, `power`, `thermal`, `pcie`, `nvme`, `i2c`, `oc` and
`kernel`, plus connector subsystems. On failure the endpoint returns HTTP 500
with `{ "error": "PCB diagnosis failed: ..." }`.

## `POST /api/chat`

Request (the dashboard form):

```json
{ "messages": [ { "role": "user", "content": "Why is my GPU hot?" } ] }
```

A single question may instead be sent as `message`, `prompt`, `question`,
`query` or `text`.

Response:

```json
{ "reply": "...", "answer": "...", "response": "...", "diagnosis": "...",
  "usage": { "used": 1234, "limit": 8192 } }
```

`reply`, `answer`, `response` and `diagnosis` carry the same text. `usage` feeds
the chat usage bar: `used` comes from the model's token count when available
and is otherwise estimated at about 4 characters per token.

Validation (HTTP 400 on failure):

- Body must be a JSON object; messages a non-empty array.
- Each message needs string `role` (`user` or `assistant`) and `content`.
- `content` is limited to 8000 characters.
- Only the last `MAX_HISTORY_MESSAGES` (default 4) are used, and the last one
  must be from the user.

Optional `provider` (`ollama`, `openai`, `anthropic`, `codex`, `local`) and
`model` select the backend for this request; without them the `AI_BACKEND`
default is used. Unknown provider or invalid model gives HTTP 400; a cloud
provider with no API key gives HTTP 401 with `{ "needs_key": true, "provider": ... }`.

Backend failures return HTTP 500: `{ "error": "AI backend error: ..." }`.

## `/api/ai/*`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/ai/providers` | Providers with `configured`, `key_source`, `key_hint` (last 4 chars), `cloud`, `limit`, and the server default. |
| GET | `/api/ai/models?provider=ID` | Model names for a provider (live when possible). |
| POST | `/api/ai/release-local` | Unload Ollama models from RAM; returns `freed` and `freed_mb`. |
| POST | `/api/ai/key` | `{ "provider": "openai\|anthropic", "key": "..." }` stores a key (file mode 0600). |
| DELETE | `/api/ai/key` | `{ "provider": ... }` removes a saved key. |
| GET | `/api/ai/codex/login` | Codex device-code sign-in status: `state`, `url`, `code`, `error`, `expires_in`. |
| POST | `/api/ai/codex/login` | Starts `codex login --device-auth` and returns the link and code. `404` if the CLI is missing, `409` if already signed in. |
| DELETE | `/api/ai/codex/login` | Cancels a pending sign-in. |
| POST | `/api/ai/codex/logout` | Signs Codex out and drops any half-finished sign-in. |

Keys are write-only: no endpoint returns one. State-changing calls reject cross-origin requests with `403`. When a provider needs a key or sign-in, `/api/chat` and `/api/diagnose` return `401` with `needs_key` or `needs_login` set.

## `GET|POST /api/diagnose`

No body needed. Collects a snapshot, asks the backend to diagnose it and
returns the same shape as `/api/chat`; it also accepts `provider` and `model` in a JSON body.

## `GET|POST /api/stress`

`GET` returns status:

```json
{ "active": false, "mode": null, "elapsed": 0, "remaining": 0,
  "reason": "", "tmax": 46.5, "max_temp": 80, "cpu_count": 6,
  "gpu_available": true, "cpu_tool": "stress-ng" }
```

`POST` with a JSON object controls it:

```json
{ "action": "start", "mode": "both", "seconds": 120 }
{ "action": "stop" }
```

- `mode`: `cpu`, `gpu` or `both` (default `both`).
- `seconds`: clamped to 10 to `STRESS_MAX_SECONDS` (default 120 when omitted).
- Cross-origin requests return 403; invalid input returns 400.
- Returns 409 with an `error` when a run cannot start: still cooling down,
  board already too hot, or CUDA toolkit missing for GPU mode.

`reason` explains why the last run ended (time limit, temperature cut-off or
over-current events).

## `GET|POST /api/ram`

`GET` returns memory use, the Ollama models held in RAM and the optional tasks
that are running and may be stopped:

```json
{ "used_pct": 85.7, "total_mb": 7421, "swap_pct": 47.5,
  "ollama_reachable": true,
  "models": [{ "name": "nemotron-3-nano:4b", "size_mb": 3035 }],
  "reclaimable_mb": 3035,
  "tasks": [{ "id": "camera_ai", "label": "Camera AI detection",
              "note": "...", "default": true, "processes": 1, "rss_mb": 1704 }] }
```

`POST` frees what you select:

```json
{ "action": "clear", "models": true, "tasks": ["camera_ai"] }
```

- `models` (boolean, default `true`): unload every loaded Ollama model
  (`keep_alive: 0`). The model reloads on the next chat request.
- `tasks` (list of ids, default `[]`): stop those optional tasks with `SIGTERM`
  (never `SIGKILL`). Unknown ids return `400`.

The response has `before_pct`, `after_pct`, `unloaded`, `stopped_tasks`,
`errors` (for example a task that did not exit), and the remaining `total_mb`,
`swap_pct`, `models` and `tasks`. It returns `503` if only models were asked for
and Ollama is unreachable. Cross-origin requests are rejected and no root access
is needed.

Only tasks in the server-side allowlist (`RAM_TASKS` in `app.py`) can be stopped,
and only processes owned by the dashboard's user whose command line contains the
task's marker. The client sends ids, never PIDs. Add more with
`RAM_CLEAR_EXTRA="script.py=Label,other.py=Label"`. The Ollama address comes from
`OLLAMA_API`.

## `GET|POST /api/camera`

Controls the camera AI service (`ai_camera.service`, a `systemctl --user` unit).
`GET` returns `{"state": "active", "running": true}` (`state` is the systemd
state, such as `active`, `activating`, `inactive` or `failed`). `POST` takes
`{"action": "start"}` or `{"action": "stop"}` and returns the new status; any
other body returns `400`, a failed `systemctl` returns `500`, and cross-origin
requests are rejected with `403`.

## `GET|POST /api/power`

`GET` returns `{"mode_name": "MAXN_SUPER", "maxn": true, "normal_name": "25W",
"available": true}`. `POST {"mode": "normal"}` switches to the 25W default
(`nvpmodel -m 1`) and `{"mode": "maxn"}` to MAXN_SUPER (`nvpmodel -m 2`). Switching
to `maxn` returns `409` while a stress test runs; a bad `mode` returns `400`.

Changing mode needs root, so the dashboard runs
`sudo -n /usr/sbin/nvpmodel -m N`. Install the restricted rule in
[`deploy/macmini-nvpmodel.sudoers`](../deploy/macmini-nvpmodel.sudoers), which
allows only those two exact commands (see the install steps in that file).
Without it, `POST` fails with a "sudoers rule not installed?" error.

### Examples

```sh
curl -s http://127.0.0.1:5000/api/stats | python3 -m json.tool
curl -s -X POST http://127.0.0.1:5000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"How is memory?"}]}'
curl -s -X POST http://127.0.0.1:5000/api/stress \
  -H 'Content-Type: application/json' -d '{"action":"start","mode":"cpu","seconds":60}'
curl -s -X POST http://127.0.0.1:5000/api/ram \
  -H 'Content-Type: application/json' -d '{"action":"clear","models":true,"tasks":["camera_ai"]}'
curl -s -X POST http://127.0.0.1:5000/api/camera \
  -H 'Content-Type: application/json' -d '{"action":"stop"}'
curl -s -X POST http://127.0.0.1:5000/api/power \
  -H 'Content-Type: application/json' -d '{"mode":"normal"}'
```
