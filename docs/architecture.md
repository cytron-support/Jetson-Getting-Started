# Architecture

The project is deliberately small: one Python file serves a JSON API and one
static HTML page that does all rendering in the browser.

```mermaid
flowchart LR
    subgraph Jetson
      Sys["/proc, /sys, hwmon,<br/>journalctl, lspci, gpioinfo"]
      Flask["app.py (Flask)"]
      Ollama["Ollama<br/>:11434"]
      Stress["stress-ng / gpu_burn"]
    end
    Browser["Browser<br/>static/index.html<br/>Three.js + Chart.js"]
    Cloud["OpenAI / Claude / Codex<br/>(optional)"]
    Sys --> Flask
    Flask -->|"JSON"| Browser
    Browser -->|"poll /api/stats"| Flask
    Flask -->|"chat completions"| Ollama
    Flask -.->|"selected provider"| Cloud
    Flask -->|"spawn / watchdog"| Stress
```

## Back end (`app.py`)

| Area | What it does |
| --- | --- |
| Telemetry (`snapshot()`) | Reads sysfs/procfs and runs short, time-limited commands (`ps`, `hostname`, `journalctl`, `lspci`, `gpioinfo`, `i2cdetect`) to build one dictionary: CPU, GPU, memory, swap, disk, temperatures, fan, power rails, USB, Ethernet, DisplayPort, GPIO, processes, uptime and device info. Missing sources yield `n/a` rather than errors. Kernel log reads are cached for a short TTL. |
| AI (`ask_ai()`) | Uses the provider and model the browser selects (Ollama, OpenAI, Claude, Codex CLI or the built-in local report), or the `AI_BACKEND` default when none is sent. API keys are stored server-side (mode 0600) and Codex sign-in runs through the device-code flow. Choosing a cloud provider unloads idle Ollama models to free RAM. The system prompt is built server-side from `JETSON_SCOPE_PROMPT`, the assistant skill file and compact telemetry JSON. |
| PCB diagnosis (`_pcb_report()`) | Runs a set of checks (board identity, INA3221 rails, thermal zones, PCIe link speed/width, NVMe temperature, I2C buses, connector subsystems, SoC over-current counters, kernel hardware faults) and returns each as `ok`, `warn` or `crit`. |
| Stress test | Starts `stress-ng` (or a Python fallback) for CPU and compiles then runs a CUDA burn kernel for GPU. A watchdog thread stops the run on the time limit, the temperature cut-off or new over-current events, and enforces a cooldown. Workers are killed when the server exits. |

The AI assistant's role text lives in
`.github/skills/jetson-hardware-assistant/SKILL.md` and is loaded at startup.
A missing or empty file stops the app from starting.

## Front end (`static/index.html`)

A single file with inline CSS and JavaScript, organised in numbered sections:

1. Telemetry state, API contract and the demo fallback simulator.
2. Three.js scene, studio lighting and edge outlines.
3. Procedural canvas textures (PCB, labels).
4. Hardware model: carrier, NVMe SSD, Orin module (SoC, RAM, heatsink),
   fan, ports and headers, each registered for the exploded-view slider.
   Part labels are laid out each frame and pushed apart when they would overlap.
5. Charts (Chart.js), diagnosis report, Part Inspector, AI chat panel, dock
   controls and stress test UI.

The page polls `/api/stats`. If the API cannot be reached it switches to
**Simulated Demo** mode so the UI remains usable anywhere. The badge in the
header shows whether data is live or simulated.

Rendering notes: the scene uses linear tone mapping and a dark coloured studio
environment so colours stay saturated; theme (NVIDIA Light or Dark), brightness and finish are
adjustable from the Controls panel.

## Data flow for an AI question

1. Browser sends the conversation to `POST /api/chat`.
2. Flask validates it, resolves the chosen provider and model, keeps the last `MAX_HISTORY_MESSAGES`, takes a fresh
   telemetry snapshot (including GPIO pins only when the question mentions
   them) and prepends the system prompt.
3. The selected backend returns text. Reasoning blocks (`</think>`) are
   stripped.
4. The reply returns with token usage, which drives the chat usage bar.

See [ai-chat.md](ai-chat.md) for the diagrams and backend details.

## Design decisions

- **No database, no build step.** State is in memory or the browser.
- **Read-only by default.** The only actions that change the system are the
  stress test, Free memory, the camera and power-mode toggles, and the AI
  backends; everything else reads.
- **Graceful degradation.** Every telemetry source is optional, and the UI has a
  demo mode.
- **Small-model friendly.** Short history, compact telemetry and a short system
  prompt keep a 4B local model fast on limited RAM.
