# Development

How to work on the dashboard's code. Read [Architecture](architecture.md) first for how the
parts fit together.

The dashboard only targets the Jetson Orin Nano. A Mac or Linux PC is fine for editing and
running the tests; hardware readings there show `n/a`, and the front end can run against its
simulated demo.

## Workflow

```mermaid
flowchart LR
    E[Edit server/ or web/src/] --> T[Checks:<br/>pytest, ruff,<br/>typecheck, lint,<br/>prettier, vitest]
    T --> B[npm run build<br/>writes static/app]
    B --> J[Copy to the Jetson<br/>and restart the service]
    J --> V[Verify on the<br/>real board]
```

## Set up

### Back end

Python 3.10 or newer (the Jetson runs 3.10).

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
```

### Front end

Node.js 24 (for example through nvm).

```sh
cd web
npm ci
```

## Run

Two terminals, from the repository root:

```sh
# 1. API on port 5050 (5000 is taken by AirPlay on macOS)
PORT=5050 .venv/bin/python app.py

# 2. Front end with hot reload, proxying /api to 127.0.0.1:5050
cd web && npm run dev          # http://localhost:5173/
```

To work on the interface with realistic readings, stop the API: the app switches to
**Simulated demo**, and **Settings > General > Simulate a fault** shows each fault state.

`python app.py` alone serves the last build from `static/app/` on its own port.

## Check

Run all of these before calling a change done:

```sh
# back end, from the repo root
.venv/bin/pytest
.venv/bin/ruff check server tests app.py

# front end, in web/
npm run typecheck && npm run lint && npx prettier --check src && npm test
```

- `tests/` (pytest) and `web/src/**/*.test.ts(x)` (Vitest, jsdom) never touch real hardware,
  Ollama or cloud APIs. Hardware readers are tested against fake sysfs trees and command
  output.
- `npm run format` fixes formatting.

## Build

```sh
cd web
npm run build          # typecheck, then Vite writes ../static/app
```

`static/app/` is committed on purpose: the Jetson serves it as is and does not need Node.
Never edit it by hand; rebuild after every change in `web/`. Asset file names carry a content
hash, so browsers pick up the new build at once.

## Try a change on the Jetson

Readings, controls, the root helper and the assistant's memory handling can only be verified
on a real board. Get the code there (push and `git pull`, or `rsync`), then:

```sh
sudo systemctl restart jetson-dashboard     # code change only
sudo deploy/install.sh --admin              # if deploy/ or requirements.txt changed
journalctl -u jetson-dashboard -f
```

## Conventions

### Python

- Must run on **Python 3.10** (JetPack 6). No 3.11+ syntax, and no quotes of the same kind
  nested inside an f-string (`f"{d["k"]}"` fails on 3.10). A newer Python on your computer will
  not catch this.
- Hardware readers never raise: return `None` or `"n/a"`.
- Every subprocess gets a timeout (use `util.run()`).
- Every new state-changing route gets `@control`, and a case in `tests/test_security.py`.
- Anything that needs root goes into `deploy/jetson-dashboard-helper` as a fixed subcommand
  that checks its arguments, plus a line in `jetson-dashboard-helper.sudoers`. Never run other
  root commands.
- Every setting comes from `server/config.py`, with a default.
- Temperatures stay in °C everywhere on the server.

### TypeScript and React

- Strict TypeScript. Keep `web/src/api/types.ts` in step with the routes.
- React Compiler lint rules are on: no reading refs during render, no `setState` directly in
  effects (`app/openRequest.ts` shows the pattern for one-off requests).
- Pure logic goes in `lib/` or `three/layout.ts`, with tests.
- `lib/temp.ts` converts temperatures for display only.

### Interface text

- Plain language, sentence case, no emoji, no em dashes.
- Name parts the way the dashboard does (SoC, Memory, Fan, NVMe SSD, Power, USB ports,
  Ethernet, DisplayPort, 40-pin GPIO, Carrier PCB).
- Risky actions always go through a confirm dialog.

### Styling

See [DESIGN.md](../DESIGN.md): tokens only, flat tiles, square corners, Inter, and check both
NVIDIA Dark and NVIDIA Light.

## Adding things

| To add | Touch |
| --- | --- |
| A reading | `server/telemetry.py` (in `collect()`), `web/src/api/types.ts`, `api/mock.ts`, the page, a test |
| A control | Module in `server/`, route with `@control`, `types.ts`, `api/client.ts`, confirm dialog, `tests/test_security.py` |
| A root action | Helper subcommand, sudoers line, `server/admin.py`, route, Settings tab |
| A carrier-board check | `server/diagnosis.py` `pcb_report()` |
| An assistant lookup | `server/ai/tools.py` (`TOOLS` and `run()`), maybe `context.py` for guided mode, a case in `eval_cases.json` |
| An AI provider | `server/ai/providers.py`, `keys.py` if it needs a key, `web/src/assistant/providers.ts` |
| A setting saved on the Jetson | `server/prefs.py` (with its range), `routes/settings.py`, a Settings tab |
| A setting kept in the browser | `web/src/app/settings.tsx` |

## The assistant guide

`.github/skills/jetson-hardware-assistant/SKILL.md` is sent to the model with every question:
board facts, the 40-pin header, safety rules. Edit it like code: keep it accurate, then run the
eval set on the Jetson (see [AI assistant](assistant.md#compare-models-eval-set)). The server
refuses to start if it is missing or empty.
