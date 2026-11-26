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
| GET, POST | `/api/ram` | RAM status and unloading of Ollama models. |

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

Backend failures return HTTP 500: `{ "error": "AI backend error: ..." }`.

## `GET|POST /api/diagnose`

No body needed. Collects a snapshot, asks the backend to diagnose it and
returns the same shape as `/api/chat`.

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

`GET` returns memory use and the Ollama models currently held in RAM:

```json
{ "used_pct": 95.0, "total_mb": 7421, "swap_pct": 52.3,
  "ollama_reachable": true,
  "models": [{ "name": "nemotron-3-nano:4b", "size_mb": 3035 }],
  "reclaimable_mb": 3035 }
```

`POST {"action": "clear"}` asks Ollama to unload every loaded model
(`keep_alive: 0`) and returns `before_pct`, `after_pct`, `unloaded`, `errors`,
`total_mb`, `swap_pct` and the remaining `models`. It returns `503` if Ollama
is unreachable and `400` for any other body. Cross-origin requests are
rejected. No processes are killed and no root access is needed; the model
reloads on the next chat request. The Ollama address comes from `OLLAMA_API`.

### Examples

```sh
curl -s http://127.0.0.1:5000/api/stats | python3 -m json.tool
curl -s -X POST http://127.0.0.1:5000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"How is memory?"}]}'
curl -s -X POST http://127.0.0.1:5000/api/stress \
  -H 'Content-Type: application/json' -d '{"action":"start","mode":"cpu","seconds":60}'
curl -s -X POST http://127.0.0.1:5000/api/ram \
  -H 'Content-Type: application/json' -d '{"action":"clear"}'
```
