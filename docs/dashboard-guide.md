# Dashboard guide

![Dashboard overview](images/dashboard.png)

## Header and status

The badge shows whether data is **Live** (from `/api/stats`) or **Simulated
Demo** (API unreachable). The HUD at top left shows the Cytron logo, the badge,
the title and the overall diagnosis score. The **View** bar at top right toggles
overlays: HUD, part labels, controls, sidebar, light/dark mode, and **Hide All**.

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

- **Showcase**: clean presentation, the default. *Auto tour* is a turntable with
  gentle explode, *Best angle* flies the camera to a hero view, *Brightness*
  adjusts exposure, *Save image* saves a PNG.
- **Thermal** (below): colours parts by temperature. *Hottest* flies to the hottest
  subsystem, *Live Values* pins readings to 3D labels, *Legend* shows the scale.

![Thermal mode](images/thermal.png)

Shared scene controls: **Exploded view** slider (0 / 50 / 100 %), **Auto-rotate**,
**Airflow** streamlines, floor **Grid**, camera presets (Iso, Top, Side, Front,
Rear, Reset), mouse orbit / zoom, theme (NVIDIA Dark or NVIDIA Light, also set by the moon/sun button)
and heatsink finish (Titanium, Graphite), under **Appearance**.

The **Controls** panel at the bottom is open by default; the **Controls** button
at its right edge collapses it to a single action bar to give the 3D model more
room.

In demo mode a **Simulate** menu appears to preview fault states: AI inference
load, overheating, fan stall, memory pressure and disk full.

## Run Diagnosis

Scans the system and the carrier PCB (`/api/scan` and `/api/pcb`) and fills the
Diagnosis Report with `ok`, `warn` and `crit` findings plus suggested fixes.
The AI assistant's **Run Diagnosis** button asks the language model for a
written diagnosis of the same snapshot.

![Diagnosis report](images/diagnosis.png)

## Stress test

Use the **Stress test** switch in the Controls panel. Choose the load (CPU, GPU or both)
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

## Free memory

The **Free memory** button (beside **Run Diagnosis**) frees memory. Clicking it
opens a dialog with the current RAM and swap use and a checkbox for each thing
that can be freed, with its size:

- **Unload AI models**: models Ollama keeps loaded (the next chat reply is
  slower while the model reloads).
- **Stop optional tasks**: for example **Camera AI detection**
  (`d4_web_dashboard.py`). The task stops and has to be restarted by hand.

![Free memory button in the Controls panel](images/dashboard-free-memory.png)

![Free memory confirmation dialog](images/free-memory-dialog.png)

Nothing happens until you press **Free selected**, which stays disabled while
nothing is ticked. Cancel, Esc or a click outside closes the dialog. A toast
then shows RAM use before and after.

Only the listed items can be stopped. Important processes (system services,
this dashboard, the desktop, your editor) are never touched, and tasks get a
normal stop signal, not a force kill. Add your own with `RAM_CLEAR_EXTRA` (see
[API](api.md#getpost-apiram)). RAM climbs again if something keeps querying
Ollama; set `OLLAMA_KEEP_ALIVE` (for example `1m`) so models do not stay
resident. The button does not clear swap or page cache, and it needs the live
backend (not demo mode).

## Camera start / stop

The **Start Camera** button (beside **Free memory**) is a toggle for the camera AI
detection page (port 5001, the `ai_camera.service` user unit). It reads
**Start Camera** when the camera is off and **Stop Camera** when it is running,
and checks the real state every 8 seconds, so it stays correct if Free memory or
something else stops the camera. It needs the live backend (not demo mode).

The **GPIO** part in the Part Inspector lists all 40 pins; the list keeps its
scroll position while the dashboard refreshes.

## Power mode (overclock) switch

The **Max performance** switch beside **Free memory** toggles between **MAXN_SUPER** (overclock, red
when on) and the normal **25W** mode. It shows the board's real mode and
refreshes every 15 seconds. Every switch asks for confirmation first, and going
up to MAXN_SUPER warns that it raises power draw and can worsen over-current
throttling. MAXN_SUPER is refused while a stress test is running.

Changing power mode needs root, so a one-time setup is required:

```sh
sudo install -m 0440 -o root -g root deploy/macmini-nvpmodel.sudoers /etc/sudoers.d/macmini-nvpmodel
sudo visudo -cf /etc/sudoers.d/macmini-nvpmodel
sudo systemctl restart macmini
```

The rule only allows `nvpmodel -m 1` and `nvpmodel -m 2`. Remove it with
`sudo rm /etc/sudoers.d/macmini-nvpmodel`.

## AI Assistant panel

The **Topics** drawer is collapsed by default; click it to show the preset
buttons (Thermals, CPU / GPU, Memory, Storage, Power, Logs, Info), which send
ready-made questions. **Run Diagnosis** requests a full diagnosis, **Send**
submits typed questions and **Clear** resets the conversation. A usage bar
shows how much of the context budget is used; the chat resets itself when it
fills.

The two dropdowns at the top choose the provider and model: local Ollama models,
OpenAI, Claude, or the Codex CLI. Cloud providers that need an API key prompt
for one (**Set key** / **Change key**); the key is stored on the Jetson and never
shown again. See [ai-chat.md](ai-chat.md#choosing-a-model).

![AI assistant](images/ai-assistant.png)
