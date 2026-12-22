# CLAUDE.md

Guide for Claude Code sessions on this repo. Read this first; it replaces re-reading the
whole codebase.

## What this is

**Jetson Getting Started**: a dashboard for the NVIDIA Jetson Orin Nano developer kit, made
by Cytron. Flask serves a JSON API and a React app from the Jetson itself.

- **Target: Jetson Orin Nano only** (Ubuntu / JetPack on arm64). The Mac is only for
  editing. Do not add macOS or other platform support. Off Linux, readings show `n/a` and
  the UI may fall back to the simulated demo; that is expected.
- Not a git repository: there is no history to recover deleted files from. Look before
  deleting or overwriting.

## Layout

```text
app.py                  Entry point (server.create_app + server.run.main, waitress)
server/                 Flask back end
  config.py             Every setting, from environment variables
  security.py           Host allowlist, same-origin check, X-Dashboard-Token, @control
  telemetry.py          sysfs/procfs readers, cached snapshot()
  diagnosis.py          Carrier-board (PCB) checks
  stress.py ram.py devices.py ollama.py   Stress test, Free memory, camera/power, Ollama
  prefs.py              Saved Settings (stress limits, Free memory defaults): settings.json, range-checked
  admin.py helper.py    Clocks, fan, swap, boot mode, services, host name, reboot, support bundle.
                        All writes go through deploy/jetson-dashboard-helper (root, fixed commands,
                        sudoers rule), installed by `install.sh --admin`; never run other root commands
  ai/                   Assistant (see below)
  routes/               Blueprints: web (pages), system, ai, control, settings, admin
web/                    Front end source: React 19 + TypeScript (strict) + Vite + three.js
  src/app/              Shell, telemetry poll, settings, token prompt, toasts, diagnosis
  src/pages/            home/ (3D Home), system/, DiagnosePage, SettingsPage + settings/ (tabs)
  src/three/            model.ts (procedural kit), BoardScene.ts, layout.ts, textures.ts
  src/assistant/        Assistant sidebar, store, Markdown, RAM fit, suggestions
  src/api/              types.ts (API contract), client.ts, mock.ts (demo simulator)
static/app/             Built front end, served at /. Committed on purpose: the Jetson
                        does not need Node. Never edit by hand; rebuild after changing web/.
deploy/                 install.sh, systemd unit, nginx site, sudoers rule, env file
tests/                  pytest (no Jetson or model needed)
docs/                   User and developer docs (getting-started, installation, user-guide,
                        assistant, configuration, security, troubleshooting, api,
                        architecture, development), Mermaid diagrams, images/
                        (screenshots of the demo build). README.md is the entry point.
.github/skills/jetson-hardware-assistant/SKILL.md
                        The dashboard assistant's guide, sent in its system prompt.
                        Required: the server refuses to start without it.
```

## Commands

```sh
# back end (from the repo root)
.venv/bin/pytest
.venv/bin/ruff check server tests app.py
PORT=5050 .venv/bin/python app.py          # 5000 is taken by AirPlay on macOS

# front end (Node 24 via nvm on the Mac)
export PATH="$HOME/.nvm/versions/node/v24.19.0/bin:$PATH"
cd web
npm run dev        # http://localhost:5173/, proxies /api to 127.0.0.1:5050
npm run typecheck && npm run lint && npx prettier --check src && npm test
npm run build      # writes ../static/app
```

Run all of these before calling a change done. The Python tests and Vitest (jsdom) never
touch real hardware, Ollama or cloud APIs.

## How it works

- **Routes**: `/` and every non-API path return `static/app/index.html` (client routing);
  `/assets/*` is cached for a year; unknown `/api/*` is a JSON 404.
- **Security**: state-changing routes use `@control`. By default no token is needed
  (`DASHBOARD_REQUIRE_TOKEN=0`, the owner's choice); with `=1` the Jetson's own browser (loopback)
  needs none and other devices send `X-Dashboard-Token` (the UI asks once). Keep it that way
  for any new control route, and add it to `tests/test_security.py`.
- **Front end data**: one TanStack Query poll of `/api/stats`. If the API is unreachable the
  app switches to "Simulated demo" (`api/mock.ts`) and disables controls.
- **Home / 3D**: plain three.js, lazy-loaded. `model.ts` is laid out in CAD millimetres from
  NVIDIA's P3768 carrier drawing (100 × 79 mm) and the kit drawing (103 × 90.5 × 34.77 mm);
  NVIDIA's drawings beat the Wendy Labs CAD, which was only a measuring reference (none of
  its files ship). Colours go through sRGB→linear (`c()`), because colour management is off.
  The board is framed into the area the overlays leave free (`layout.ts`, `freeArea`).
- **Assistant** (`server/ai/`, `web/src/assistant/`):
  - Providers: Claude (primary; default once it has a key), OpenAI, OpenRouter, Ollama.
    Keys are saved in `~/.config/jetson-dashboard/ai_keys.json` (0600) and never returned.
  - `POST /api/assistant/chat` streams server-sent events (`start`, `check`, `step`,
    `text`, `suggest`, `done`, `error`). Problems found before streaming (no key 401, Ollama
    down 503, low memory 409) are plain JSON.
  - Read-only tools in `tools.py`; at most `AI_MAX_LOOKUPS` (4) per answer and
    `AI_TIME_BUDGET` (90 s). Models without tool support run in "guided" mode, where
    `context.py` picks the lookups. `suggest_action` only offers a button; the UI routes it
    to the existing confirm dialogs.
  - Ollama: memory is checked before loading (`memory_check`); other local models are
    unloaded first; cloud calls unload idle local models.
  - Eval set: `python -m server.ai.eval --provider <id> [--model <m>]`, cases in
    `server/ai/eval_cases.json`. Use it to compare models on the Jetson.
  - nginx needs `proxy_buffering off` for `/api/assistant/` (in `deploy/`), or answers
    arrive all at once.

## Conventions

- UI: NVIDIA App look (flat tiles, green accent, square corners; reference screenshots from the Windows
  app), set in Inter. NVIDIA Sans is not licensed for us, so Inter is the closest free match (same width,
  single-story g, plain 1). Plex Mono stays for real code only; readings use the sans. Type scale is the
  `--fs-*` tokens in `tokens.css` (12 px minimum, 13 px body, chosen because Inter runs large); no literal font sizes. Tabular digits only on live readings
  (Inter widens hyphens with them). Flat, Cytron mark for the app and favicon (NVIDIA's logo only where the owner has approved it). CSS uses the
  tokens in `web/src/styles/tokens.css`; check both NVIDIA Dark and Light.
- Plain-language labels, sentence case, no emoji, no em dashes in UI text.
- Telemetry readers never raise: return `None` / `"n/a"`. Subprocesses always get a timeout.
- Keep `web/src/api/types.ts` in step with the routes.
- Python on the Jetson is 3.10 (JetPack 6): no same-type quotes nested in f-strings, no 3.12-only syntax.
  The Mac runs a newer Python and will not catch it.
- Readings and limits stay in °C; `lib/temp.ts` converts for display only (Settings > General).
- React Compiler lint rules are on: no reading refs during render, no setState directly in
  effects (`app/openRequest.ts` shows the pattern for one-off requests).

## Decisions already made

- Flask stays (FastAPI was judged not worth it); the browser polls `/api/stats` rather than
  getting live pushes.
- The old single-page UI is gone; nothing needs to stay compatible with it.
- 3D: our procedural model, not the Wendy Labs GLB (no licence, 1.3M triangles).
- Assistant: Claude primary, plus OpenAI, OpenRouter and Ollama; a pop-up sidebar toggled
  from the title bar; read-only, with suggestion buttons.
- Docs were rewritten from scratch in December 2026 (old ones removed). When code changes,
  update the matching page in docs/ (settings tables, API, user guide).

## State (December 2026)

Everything above is built and passes every check on the Mac.

Not yet done:

- **Nothing has been verified on the Jetson yet**: hardware readings, fan spin from real
  RPM, power-mode switch, `install.sh`, 3D frame rate with Ollama running, assistant
  streaming through nginx, RAM figures, and running the eval set per model to choose defaults.
- The 3D underside follows the P3768 A04 assembly drawing (NVIDIA reference design files): SSD is
  a 2280 in J11, Wi-Fi a 2230 in J10 (Key E), J24 (Key M 2230) is empty. The window cut in the base
  floor under the cards is our own addition: check it against the real base. The drawing also puts
  the mounting holes at roughly 75 × 75 mm, not the 86 × 58 mm pattern in `model.ts` (`HOLES`): unchecked.
- Documentation describes the code as of December 2026 but, like the code, is unverified on a
  Jetson. DESIGN.md and PRODUCT.md (root) are the design system and product brief, in the
  impeccable tool's format; .impeccable/design.json mirrors DESIGN.md. Keep them in step with
  `tokens.css`.
