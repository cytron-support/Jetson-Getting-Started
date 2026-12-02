# Jetson Getting Started

A single-page Flask dashboard for the **NVIDIA Jetson Orin Nano** developer kit.
It combines live system telemetry, an interactive 3D model of the board, a
carrier-board (PCB) diagnosis, a guarded CPU/GPU stress test, and an AI
assistant that answers questions using the device's own live data.

![status](https://img.shields.io/badge/platform-Jetson%20Orin%20Nano-76b900)
![python](https://img.shields.io/badge/python-3.10%2B-blue)
![license](https://img.shields.io/badge/license-MIT-lightgrey)

![Dashboard in Showcase mode](docs/images/dashboard.png)

## Features

- **Live telemetry**: CPU/GPU load, per-core usage, memory, swap, storage,
  temperatures, fan speed, INA3221 power rails, USB / Ethernet / DisplayPort /
  GPIO state, top processes and device info.
- **Interactive 3D model** (Three.js): Showcase and Thermal modes, an
  exploded view, airflow streamlines, camera presets, NVIDIA Light and Dark
  themes and PNG snapshots (**Save image**). Part labels are spaced so they
  do not overlap. Click a part to inspect it.
- **Run Diagnosis**: scans every subsystem and the carrier PCB (power rails,
  thermal zones, PCIe links, NVMe, I2C, over-current events, kernel faults)
  and produces one combined report.
- **Stress test**: CPU (`stress-ng`) and GPU (a small CUDA burn kernel) with a
  temperature cut-off, a time cap, a cooldown and an over-current watchdog.
- **Free memory**: dashboard button that, after a confirmation dialog, unloads
  Ollama models and stops optional tasks (such as camera AI detection) you tick.
- **Camera control**: a **Start Camera / Stop Camera** toggle that starts or stops
  the camera AI service (`ai_camera.service`) from the dashboard.
- **Power mode switch**: toggle between Max performance (MAXN_SUPER) and 25W from the dashboard
  (needs a one-time sudoers rule, see the dashboard guide).
- **AI assistant**: chat panel grounded in live telemetry. Runs fully local by
  default (Ollama), or with OpenAI, Claude or the Codex CLI chosen from the panel.
- **Demo mode**: when the API is unreachable (for example when opened on a
  laptop) the page falls back to simulated telemetry with a fault simulator.

## Screenshots

| | |
| --- | --- |
| ![Showcase](docs/images/showcase.png)<br>**Showcase**: clean presentation view | ![Thermal](docs/images/thermal.png)<br>**Thermal**: parts coloured by temperature |
| ![Exploded](docs/images/exploded.png)<br>**Exploded view**: heatsink, module and carrier pulled apart | ![Diagnosis](docs/images/diagnosis.png)<br>**Run Diagnosis**: combined system and PCB report |
| ![AI assistant](docs/images/ai-assistant.png)<br>**AI assistant**: answers grounded in live telemetry | |

Screenshots are from a Jetson Orin Nano running the default local model.
Hostnames and attached-device names are masked.

## Requirements

| Need | Notes |
| --- | --- |
| Python 3.10+ | Flask 3 (see `requirements.txt`) is the only Python dependency. |
| A Jetson | Needed for real telemetry. Elsewhere, unavailable readings show `n/a`. |
| Internet on the **browser** | Three.js and Chart.js load from the jsDelivr CDN. |
| Ollama + a model | Optional, for the default AI backend (see below). |
| `stress-ng`, CUDA toolkit | Optional, for the CPU / GPU stress test. |

## Quick start

```sh
git clone https://github.com/Zulhakimi75/Jetson-Getting-Started.git
cd Jetson-Getting-Started
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

Open <http://127.0.0.1:5000/>. The server listens on all interfaces, so other
devices on your LAN can use `http://<jetson-ip>:5000/`. Set `PORT` to change
the port. The Flask development server is meant for local or trusted-LAN use,
not for production or the public internet.

## AI assistant setup (Ollama, default)

```sh
curl -fsSL https://ollama.com/install.sh | sh     # if not installed
sudo systemctl enable --now ollama                # start now and at boot
ollama pull nemotron-3-nano:4b                    # default model
```

The 4B model is the default because the 30B variant needs far more RAM than a
Jetson Orin Nano has. On an 8 GB board the model uses most of the memory, so
read [docs/deployment.md](docs/deployment.md) for swap and memory tuning that
prevents out-of-memory kills.

To use a different backend, set `AI_BACKEND` (`ollama`, `openai`, `codex` or
`local`). See [docs/ai-chat.md](docs/ai-chat.md).

## Configuration

All settings are environment variables; nothing is required.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | HTTP port. |
| `AI_BACKEND` | `ollama` | `ollama`, `openai`, `codex` or `local`. |
| `OPENAI_BASE_URL` | local Ollama (`http://127.0.0.1:11434/v1/chat/completions`) | OpenAI-compatible chat completions URL. |
| `OPENAI_MODEL` | `nemotron-3-nano:4b` | Model name sent to that endpoint. |
| `OPENAI_API_KEY` | empty | Required for non-local endpoints. Never commit it. |
| `ANTHROPIC_API_KEY` | empty | Optional Claude key. Keys can also be entered in the AI panel (stored in `~/.config/macmini/ai_keys.json`, mode 0600). |
| `CHAT_CONTEXT_LIMIT` | `8192` | Token budget shown in the chat usage bar. |
| `MAX_HISTORY_MESSAGES` | `4` | Recent chat messages forwarded to the model. |
| `CODEX_BIN`, `CODEX_SANDBOX`, `CODEX_MODEL` | `codex`, `read-only`, empty | Codex CLI backend options. |
| `STRESS_MAX_TEMP` | `80` | Stress test auto-stops above this °C. |
| `STRESS_MAX_SECONDS` | `600` | Hard cap per stress run. |
| `STRESS_COOLDOWN_SECONDS` | `600` | Wait required between stress runs. |
| `STRESS_MAX_OC_EVENTS` | `25` | New over-current events tolerated per run. |
| `OLLAMA_API` | `http://127.0.0.1:11434` | Ollama address used by Free memory (`/api/ram`). |
| `RAM_CLEAR_EXTRA` | empty | Extra stoppable tasks for Free memory, `script.py=Label,...`. |

## Project layout

```text
app.py                  Flask app: telemetry, AI backends, PCB diagnosis, stress test
static/index.html       Whole front end (HTML, CSS, JS, Three.js scene)
DESIGN.md               Visual design system for the dashboard
test_app.py             Unit tests
requirements.txt        Python dependencies
.github/skills/         Assistant role prompt (jetson-hardware-assistant)
docs/                   Documentation (see below)
```

## Documentation

| Document | Contents |
| --- | --- |
| [docs/dashboard-guide.md](docs/dashboard-guide.md) | Using the dashboard: panels, 3D controls, diagnosis, stress test, free memory, power mode. |
| [docs/architecture.md](docs/architecture.md) | How the app is built and how data flows. |
| [docs/api.md](docs/api.md) | Every HTTP endpoint with request and response examples. |
| [docs/ai-chat.md](docs/ai-chat.md) | AI backends, request validation, privacy. |
| [docs/deployment.md](docs/deployment.md) | Run on boot (systemd), Ollama and memory tuning. |
| [docs/troubleshooting.md](docs/troubleshooting.md) | Common problems and fixes. |
| [docs/security.md](docs/security.md) | Security risks of running this on a Jetson, and a hardening checklist. |
| [DESIGN.md](DESIGN.md) | Visual design system: colours, type, layout, components and rules for changing the UI. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Development setup, tests, conventions. |

## Tests

```sh
python -m unittest -v
```

## Security notes

- Binds to `0.0.0.0` with no authentication. Use it on a trusted network or
  put it behind a reverse proxy with auth.
- The stress test endpoint rejects cross-origin requests and is bounded by
  temperature, time, cooldown and over-current limits.
- Do not commit credentials. Use environment variables or an untracked `.env`.
- With a cloud backend (`AI_BACKEND=openai`) your questions and telemetry are
  sent to that provider. The default Ollama backend stays on the device.
- See [docs/security.md](docs/security.md) for the full risk list and a hardening checklist.

## License

MIT. See [LICENSE](LICENSE).
