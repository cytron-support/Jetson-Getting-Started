# Architecture

How the code fits together. For setting up a development machine, see
[Development](development.md).

## The big picture

A Flask server on the Jetson reads the hardware and serves a React app built ahead of time.
The browser polls one endpoint for readings and calls others for actions.

```mermaid
flowchart TB
    subgraph Browser
        UI[React app<br/>static/app]
        Q[TanStack Query<br/>poll /api/stats]
        LS[(localStorage<br/>theme, alerts,<br/>history, chat, token)]
        UI --- Q
        UI --- LS
    end
    subgraph Jetson[Jetson: jetson-dashboard service]
        W[waitress] --> F[Flask app<br/>server/__init__.py]
        F --> SEC[security.py<br/>host, origin, token]
        SEC --> RT[routes/<br/>web, system, control,<br/>settings, admin, ai]
        RT --> TEL[telemetry.py<br/>diagnosis.py, device.py]
        RT --> CTL[stress.py, ram.py,<br/>devices.py, prefs.py]
        RT --> ADM[admin.py, helper.py]
        RT --> AI[ai/<br/>assistant, providers,<br/>tools, context]
    end
    TEL --> HW[(sysfs, procfs,<br/>journalctl, nvpmodel)]
    CTL --> HW
    ADM -- sudo -n --> HLP[jetson-dashboard-helper<br/>root]
    AI --> OL[Ollama]
    AI --> CL[Claude, OpenAI,<br/>OpenRouter]
    Q -- HTTP JSON --> W
    UI -- SSE --> W
```

## Repository layout

```text
app.py                  Entry point: create_app() and run.main() (waitress)
requirements.txt        Flask, waitress. requirements-dev.txt adds pytest and ruff.
server/
  __init__.py           create_app(): loads the assistant guide, installs the host check,
                        registers the blueprints
  config.py             Every setting, read from environment variables
  run.py                Starts waitress (or Flask's server), prints the token, stops the
                        stress test on SIGTERM
  security.py           Allowed hosts, same-origin check, token, @control decorators
  util.py               run() with a timeout, read_file(), kernel log cache, log snapshot
  telemetry.py          sysfs and procfs readers, ports, GPIO; snapshot() cached for SNAPSHOT_TTL
  device.py             Slow facts: serial, software versions, disks, network (cached 60 s)
  diagnosis.py          Carrier-board checks and score
  stress.py             CPU and GPU load workers and their watchdog
  ram.py                Free memory: Ollama unload and allow-listed tasks
  devices.py            Camera user service, power mode (nvpmodel)
  prefs.py              settings.json: stress limits, Free memory defaults, range-checked
  admin.py              Clocks, fan, swap, boot mode, services, host name, restart, bundle
  helper.py             Runs the root helper through sudo -n
  ollama.py             Ollama: loaded models, unload
  ai/
    assistant.py        One answer as a stream of events; the lookup loop and its limits
    providers.py        Claude, OpenAI, OpenRouter, Ollama: streaming, models, memory check
    tools.py            Lookups the model may call, and LiveSource (this board's data)
    context.py          Board summary for every question; lookups for guided mode
    prompts.py          Instructions and the guide from .github/skills/.../SKILL.md
    keys.py             API keys in ai_keys.json (0600)
    eval.py             Model evaluation; cases in eval_cases.json
  routes/
    web.py              The app (index.html for any non-API path), assets, favicon
    system.py           /api/stats, device, scan, pcb, auth
    control.py          /api/stress, ram, camera, power
    settings.py         /api/settings
    admin.py            /api/admin/*
    ai.py               /api/ai/*, /api/assistant/chat
web/                    Front end source (React 19, TypeScript, Vite, three.js, Chart.js)
static/app/             Built front end, committed so the Jetson needs no Node
deploy/                 install.sh, systemd unit, env file, nginx site, root helper,
                        sudoers rules, setup-network.sh
tests/                  pytest; no Jetson, model or network needed
.github/skills/jetson-hardware-assistant/SKILL.md
                        The assistant's guide. Required: the server will not start without it.
```

## Back end

### Requests

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as security.check_host
    participant C as @control
    participant R as Route
    participant M as Module
    B->>S: request
    S-->>B: 400 if host unknown
    S->>C: allowed
    C-->>B: 403 cross-origin / 401 no token (state-changing only)
    C->>R: allowed
    R->>R: validate JSON body
    R-->>B: 400 if invalid
    R->>M: call
    M-->>R: (body, status)
    R-->>B: JSON
```

- Every state-changing route has `@control`. GET routes that should still be protected (the
  diagnostic bundle) use `@control_all_methods`.
- Modules return `(body, http_status)` tuples; routes turn them into JSON.

### Readings

- `telemetry.snapshot()` collects everything at once and caches it for `SNAPSHOT_TTL`
  (1.5 s), so many browsers cost the same as one. Readers never raise: a missing file or
  tool gives `None` or `"n/a"`.
- `util.run()` gives every subprocess a timeout and returns `""` on any failure.
- `device.device_info()` holds the slow facts for 60 s.

### Controls

- **Stress test** (`stress.py`): workers run in their own process groups so they can be
  killed together. A watchdog thread checks every second for the time limit, temperature,
  over-current events and dead workers. `run.py` and `atexit` stop the workers with the server;
  the systemd unit uses `KillMode=mixed`.
- **Free memory** (`ram.py`): the browser sends task ids only. The server finds the PIDs
  itself: processes of the same user whose command line contains the task's marker, never the
  server or its ancestors. Only SIGTERM is sent.
- **Root actions** (`admin.py`, `devices.py`): through `helper.run_helper()`, which runs
  `sudo -n /usr/local/sbin/jetson-dashboard-helper <command> <args>`. The sudoers rule lists
  the exact commands; the helper checks every argument again.
- **Saved settings** (`prefs.py`): written atomically (temp file, then rename), mode 0600.
  Values are range-checked on the way in and on the way out.

### Assistant

```mermaid
flowchart TD
    Q[POST /api/assistant/chat] --> V[Validate, trim history<br/>cloud: 20 msgs / 24k chars<br/>local: 6 msgs / 6k chars]
    V --> K{Provider ready?}
    K -- cloud --> U[Unload idle local models]
    K -- ollama --> MC[Memory check,<br/>unload other local models]
    U --> T{Model supports tools?}
    MC --> T
    T -- yes --> L[Tool loop: model asks,<br/>server runs lookups<br/>max 4, 90 s]
    T -- no --> G[Guided: context.pick_lookups<br/>from question words]
    G --> A[Single model call]
    L --> E[SSE events to browser]
    A --> E
```

- The system prompt is two parts: fixed instructions plus the SKILL.md guide (cacheable),
  then the live board summary for this question.
- `providers.stream()` normalises every provider to `("text" | "tool" | "usage", value)`
  tuples, so `assistant.answer()` does not care which one it talks to.
- `tools.LiveSource` is the only place lookups touch the board; tests and the eval set swap in
  a fake source with fixed data.

## Front end

```text
web/src/
  main.tsx, App.tsx     Providers and routes
  app/                  Shell (title bar, rail), telemetry poll, settings, token prompt,
                        toasts, alerts, diagnosis state, admin actions
  pages/
    home/               3D Home: stage, reading strip, parts panel, inspector, labels
    system/             Performance (tiles and controls), Monitoring (charts), My Jetson
    DiagnosePage.tsx    Report
    SettingsPage.tsx    Tabs in settings/; AI services in AiServices.tsx
    DocsPage.tsx        Guides list (content in lib/docs.ts)
    AboutPage.tsx
  three/                model.ts (the kit), BoardScene.ts (renderer, camera, modes),
                        layout.ts (framing and label placement), textures.ts
  assistant/            Sidebar, store, Markdown, model picker, memory fit, suggestions
  api/                  types.ts (the API contract), client.ts, telemetry.ts, mock.ts (demo)
  lib/                  Pure helpers: health score, alerts, formatting, rates, CSV export,
                        temperature units, history store
  components/           Dialog, Switch, Sparkline, icons, logos
  styles/               tokens.css (design tokens), base, shell, components, pages
```

### Data flow

```mermaid
flowchart LR
    P[TelemetryProvider<br/>one poll of /api/stats<br/>every 2, 5 or 10 s] --> H[History: last 60 samples<br/>saved in the browser]
    P --> PG[Every page reads<br/>the same sample]
    P -- API unreachable --> M[mock.ts simulator<br/>Simulated demo,<br/>controls disabled]
    PG --> HL[lib/health.ts<br/>levels and score]
    PG --> AL[lib/alerts.ts<br/>limits, re-arm]
```

- One TanStack Query poll feeds the whole app; nothing else polls readings. Polling pauses
  while the tab is hidden.
- Actions call `api/client.ts`. A 401 with `needs_token` opens the token prompt, then retries.
- `api/types.ts` must match the routes exactly.

### 3D board

- `model.ts` builds the kit from primitives in CAD millimetres, following NVIDIA's P3768
  carrier drawing (100 × 79 mm) and the kit drawing (103 × 90.5 × 34.77 mm). No model files
  ship.
- `BoardScene.ts` owns the renderer, OrbitControls, camera presets, exploded view, Showcase and
  Thermal modes, airflow, the fan spin, picking and snapshots.
- `layout.ts` is pure maths: where to centre the board given the panels, and where labels go
  so they do not overlap each other or the panels. It is unit-tested.
- three.js is a lazy chunk loaded only by Home.

## Design decisions

| Decision | Why |
| --- | --- |
| Flask, not FastAPI | Small, synchronous, enough for one board; waitress for production. |
| Polling, not push | One cached snapshot is cheap; polling is simple and survives reconnects. |
| Built front end committed | The Jetson needs no Node toolchain. |
| Procedural 3D model | No licence issues, tiny, and every dimension can be checked against NVIDIA's drawings. |
| Root through one helper | The service never runs as root; sudo allows a fixed list of commands. |
| Read-only assistant | It may suggest an action; a person always confirms. |
| Claude as primary provider | Best at following the lookups; Ollama keeps an offline option. |
