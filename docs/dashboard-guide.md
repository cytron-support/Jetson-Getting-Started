# Dashboard guide

![Dashboard overview](images/dashboard-xray.png)

## Header and status

The badge shows whether data is **Live** (from `/api/stats`) or **Simulated
Demo** (API unreachable). The toolbar toggles overlays: HUD, 3D labels,
controls, toasts, sidebar, light/dark mode, and **Hide All**.

## Panels

| Panel | Shows |
| --- | --- |
| Diagnosis Report | Combined result of **Run Diagnosis** with severity per subsystem. |
| Hardware Parts & I/O | Parts list and port status (USB, Ethernet, DisplayPort, GPIO). |
| Part Inspector | Details of the part you click in the 3D view. |
| Temperature & Fan Speed | Thermal zones and fan RPM over time. |
| CPU, GPU & Memory Load | Utilisation history. |
| Per-Core CPU Utilization | One bar per core. |
| Power Draw & INA3221 Rails | Per-rail power. |
| Memory, Swap & Storage | RAM, swap and disk usage. |
| Subsystem Health Radar | Overall health at a glance. |
| Device Information | Model, host, IP, OS, kernel, L4T. |
| Top 5 Busiest Processes | By CPU. |
| AI Assistant | Chat panel (see [ai-chat.md](ai-chat.md)). |

## 3D view modes

- **Showcase**: clean presentation. *Cinematic* turntable with gentle explode,
  *Hero* camera fly-to, *Exposure* slider, *Snapshot* (saves a PNG).
- **X-Ray**: see through the heatsink. Toggle layers (Carrier, SSD, Module,
  Heatsink, Fan), set heatsink *Opacity*, and enable *Wire* overlay.
- **Thermal** (below): colours parts by temperature. *Hottest* flies to the hottest
  subsystem, *Live Values* pins readings to 3D labels, *Legend* shows the scale.

![Thermal mode](images/thermal.png)

Shared scene controls: **Explode** slider (0 / 50 / 100 %), **Turntable**,
**Airflow** streamlines, floor **Grid**, camera presets (Iso, Top, Side, Front,
Rear, Reset), mouse orbit / zoom, theme (NVIDIA Dark, NVIDIA Light, Charcoal
Lab, Midnight, Emerald, Blueprint CAD) and heatsink finish (Titanium,
Graphite).

In demo mode a **Simulate** menu appears to preview fault states: AI inference
load, overheating, fan stall, memory pressure and disk full.

## Run Diagnosis

Scans the system and the carrier PCB (`/api/scan` and `/api/pcb`) and fills the
Diagnosis Report with `ok`, `warn` and `crit` findings plus suggested fixes.
The AI assistant's **Run Diagnosis** button asks the language model for a
written diagnosis of the same snapshot.

![Diagnosis report](images/diagnosis.png)

## Stress test

Use the **Stress Test** switch in the dock. Choose the load (CPU, GPU or both)
and duration (1, 2, 5 or 10 minutes) first.

Safety limits (configurable, see [README](../README.md#configuration)):

- Stops automatically at the time limit or above `STRESS_MAX_TEMP` (80 °C).
- Refuses to start if the board is already hot, or during the cooldown after a
  previous run (default 10 minutes).
- Stops if new SoC over-current events exceed `STRESS_MAX_OC_EVENTS`.
- CPU load needs `stress-ng` (otherwise a Python fallback is used); GPU load
  needs the CUDA toolkit (`nvcc`), and compiles a small burner on first use.

Stop it at any time by switching it off. The server also stops stress workers
when it exits.

## Clear RAM

The **Clear RAM** button (next to **Run Diagnosis**) frees memory held by AI
models that Ollama keeps loaded. Clicking it opens a confirmation dialog with
the current RAM and swap use and the models that would be unloaded, with their
sizes. Nothing happens until you press **Unload models**; Cancel, Esc or a
click outside closes the dialog.

![Clear RAM button in the dock](images/dashboard-clear-ram.png)

![Clear RAM confirmation dialog](images/clear-ram-dialog.png)

A toast then shows RAM use before and after. No processes are killed and no
files change, but the next AI chat reply is slower while the model reloads.
RAM climbs again if something keeps querying Ollama; set `OLLAMA_KEEP_ALIVE`
(for example `1m`) so models do not stay resident. The button does not clear
swap or page cache, and it needs the live backend (not demo mode).

## AI Assistant panel

Preset buttons (Thermals, CPU / GPU, Memory, Storage, Power, Logs, Info) send
ready-made questions. **Run Diagnosis** requests a full diagnosis, **Send**
submits typed questions and **Clear** resets the conversation. A usage bar
shows how much of the context budget is used; the chat resets itself when it
fills.

![AI assistant](images/ai-assistant.png)
