# User guide

Every page, control and setting in the dashboard. If you have not installed it yet, start with
[Getting started](getting-started.md).

```mermaid
flowchart LR
    T[Title bar<br/>status, assistant, theme] --- R
    R[Left rail] --> H[Home<br/>3D board, readings, parts]
    R --> S[System]
    R --> D[Diagnose<br/>whole-board report]
    R --> DC[Docs<br/>NVIDIA and Cytron guides]
    R --> ST[Settings]
    R --> AB[About<br/>specs, help]
    S --> S1[Performance<br/>readings and controls]
    S --> S2[Monitoring<br/>charts, CSV]
    S --> S3[My Jetson<br/>device facts]
    ST --> G1[General]
    ST --> G2[Performance]
    ST --> G3[Memory and services]
    ST --> G4[AI assistant]
    ST --> G5[Alerts]
    ST --> G6[Access]
    ST --> G7[Maintenance]
```

## Contents

- [Title bar](#title-bar)
- [Home](#home)
- [System](#system): [Performance](#performance), [Monitoring](#monitoring), [My Jetson](#my-jetson)
- [Diagnose](#diagnose)
- [Docs and About](#docs-and-about)
- [Settings](#settings)
- [AI assistant sidebar](#ai-assistant-sidebar)
- [Demo mode](#demo-mode)
- [Where choices are kept](#where-choices-are-kept)

## Title bar

| Item | What it does |
| --- | --- |
| Cytron mark | Opens Cytron's website. |
| Status badge | **Live**: readings come from the Jetson. **Connecting…**: waiting for the first reading. **Simulated demo**: the Jetson cannot be reached (see [Demo mode](#demo-mode)). |
| Chat icon | Opens and closes the [AI assistant](#ai-assistant-sidebar). |
| Sun or moon icon | Switches between NVIDIA Dark and NVIDIA Light. |

Readings refresh every 2 seconds by default (**Settings > General > Update rate**) and pause
while the browser tab is in the background.

## Home

![Home](images/home.png)

The 3D model of the kit, with a strip of live readings and the list of parts.

**Reading strip** (top left): Health score, CPU, GPU, Temp, Power and Memory, each with a
small trend line. The health score starts at 100 and drops for each part that is in a warning
or critical state. Click it to open the Diagnose page.

**Parts panel** (right): every part of the kit (Orin SoC, Memory, Fan, NVMe SSD, Power, USB
ports, Ethernet, DisplayPort, 40-pin GPIO, Carrier PCB) with its key reading and a status dot.
Click a part to select it on the board and open its details: what it is, its live readings,
and an **Ask about this** button for the assistant. The arrow at the top folds the panel away.

**Modes** (top right):

- **Showcase**: the kit as it looks, with the heatsink in place.
- **Thermal**: each part coloured by its temperature, with a legend and the airflow shown.
  The values option shows live readings on the labels.

**Run diagnosis** (top right) runs the same scan as the Diagnose page and reports the result
in a message.

**View bar** (bottom):

| Control | What it does |
| --- | --- |
| Overview, Top, Underside, Ports | Move the camera to a set view. Underside shows the M.2 cards. |
| Rotate | Turn the kit slowly. |
| Labels | Show or hide the part labels on the 3D board. |
| Exploded | Pull the heatsink, module and carrier board apart. |
| Fly to the hottest subsystem | Thermal mode: jump to the hottest part. |
| View options | Part labels, airflow, and **Save image** (a PNG of the current view). |
| Focus mode | Hide every panel and show only the board. Shortcut **F**, leave with **F** or **Esc**. |

With the mouse: drag to turn, scroll to zoom, right-drag to move. The fan on the model spins at
the real fan's speed. If the browser has no WebGL, the board is not drawn and the parts panel
still shows every reading. **Settings > General > 3D board detail** lowers the detail on a
busy Jetson.

## System

### Performance

![System, Performance](images/system-performance.png)

**Statistics**: CPU clock, CPU utilisation, GPU utilisation, maximum temperature, board power,
memory used, storage used and fan speed, each with a trend line.

Below them are the board controls. Each one that changes the board asks you to confirm.
From another device they need the [dashboard token](security.md#the-dashboard-token).

**Max performance**: switches between MAXN_SUPER (fastest, most power) and 25W (the board's
normal mode). The change applies straight away. It is refused while a stress test runs. Every
power mode on the board is in **Settings > Performance > Power mode**. Needs the admin helper
(`install.sh --admin`).

**Stress test**: loads the CPU, the GPU, or both, for 1, 2, 5 or 10 minutes, to check cooling
and the power supply. It stops by itself:

```mermaid
flowchart TD
    A[Start: CPU, GPU or both] --> B{Cooling-down period<br/>over and board below<br/>limit minus 5 °C?}
    B -- No --> X[Refused, with how long to wait]
    B -- Yes --> R[Running: checked every second]
    R --> C{Time is up?}
    C -- Yes --> S[Stopped: completed]
    C -- No --> D{Hottest sensor at<br/>the temperature limit?}
    D -- Yes --> S2[Stopped: temperature limit]
    D -- No --> E{Too many new<br/>over-current events?}
    E -- Yes --> S3[Stopped: power supply<br/>may be too weak]
    E -- No --> F{A worker exited?}
    F -- Yes --> S4[Stopped]
    F -- No --> R
```

The default limits are 80 °C, 10 minutes per run, 10 minutes between runs and 25 over-current
events. Change them in **Settings > Performance > Stress test limits**. The CPU load comes from
`stress-ng` (or Python workers when it is not installed); the GPU load is a small CUDA program
compiled the first time. Stopping the dashboard service stops the test too.

**Free memory**: shows what is using memory that can be given back, then, after you confirm:

- **Unload AI models**: asks Ollama to drop the models it holds in memory. They load again
  the next time they are used.
- **Optional tasks** you tick, such as **Camera AI detection**. Only processes run by your own
  user that match a known task are stopped. Nothing else is ever touched: not the desktop,
  your editor, system services, Ollama itself or the dashboard.

The ticks it starts with come from **Settings > Memory and services > Free memory defaults**.

**Camera AI**: starts and stops the camera demo service (`ai_camera.service`, a user service
you install separately).

### Monitoring

![System, Monitoring](images/system-monitoring.png)

Charts of the last few minutes: temperature and fan; CPU, GPU and memory load; per-core CPU
load; power draw and the INA3221 rails; memory, swap and storage; network and disk activity;
subsystem health; and a table of every temperature sensor with throttling state. The history
is kept in the browser, so it survives a page reload.

**Download readings (CSV)** saves the recorded history as a spreadsheet file.

### My Jetson

![System, My Jetson](images/system-device.png)

Facts about this board that rarely change: model, serial number and host name; software
versions (JetPack, L4T, CUDA, TensorRT, cuDNN); storage devices; network interfaces with
addresses, Wi-Fi network and signal; Bluetooth; cameras; the state of the ports; the busiest
processes; and failed services with recent errors from the system log. The copy button puts a
text summary on the clipboard, handy for a support request.

## Diagnose

![Diagnose](images/diagnose.png)

One scan of the whole board. It only reads sensors and logs; nothing is changed.

```mermaid
flowchart LR
    R[Run diagnosis] --> T[Live readings<br/>per subsystem]
    R --> P[Carrier-board checks]
    R --> L[Logs and software]
    P --> P1[Board identity<br/>Power rails<br/>Thermal sensors<br/>PCIe links, NVMe<br/>I2C buses<br/>USB, Ethernet, DP, GPIO<br/>Over-current events<br/>Kernel hardware faults]
    L --> L1[Failed services<br/>Recent errors<br/>JetPack and CUDA]
    T --> S[Score out of 100]
    P1 --> S
    L1 --> S
    S --> O[Report: problems first,<br/>healthy checks folded away]
```

The report shows the score, the number of healthy, warning and critical checks, then each
problem as a card with what was found and what to do. **Copy report** copies it as text and
**Ask the assistant** sends it to the assistant for an explanation.

What the levels mean, for example: the hottest sensor is a warning from 70 °C and critical from
85 °C; total power is a warning from 24 W and critical from 30 W; a PCIe link that trained
slower or narrower than it can is a warning; any over-current event is a warning; kernel
messages about over-current, brown-out or uncorrectable errors are critical.

## Docs and About

**Docs** collects NVIDIA's guides and Cytron's tutorials for the Orin Nano, grouped by topic,
with a search box. Links open in a new tab.

**About** shows the kit's specifications (Orin Nano and Orin Nano Super), what is on the carrier
board, the dashboard version, and links to Cytron, its tutorials, and the Jetson community.

## Settings

![Settings](images/settings.png)

Some settings belong to the Jetson and apply to every browser; others are kept only in the
browser you are using. Each tab says which.

### General (this browser)

| Setting | Choices |
| --- | --- |
| Theme | NVIDIA Dark, NVIDIA Light, or Same as device |
| Update rate | Normal (every 2 s), Relaxed (every 5 s), Slow (every 10 s). Slower uses less of the Jetson and the charts cover a longer time. |
| Temperature unit | Celsius or Fahrenheit, everywhere readings are shown |
| 3D board detail | Automatic (lowers itself if the view runs slowly), High, Low |
| Simulate a fault | Demo mode only: show what a fault looks like (AI load, overheating, fan stall, memory pressure, disk full) |

### Performance (the Jetson)

| Setting | What it does |
| --- | --- |
| Power mode | Every mode in `/etc/nvpmodel.conf` (on the Orin Nano Super, modes such as 15W, 25W and MAXN_SUPER). |
| Maximum clocks | Runs `jetson_clocks`: CPU, GPU and memory at full speed all the time. Turning it off restores the clocks saved when it was turned on; if they cannot be restored (the power mode changed meanwhile), the current power mode is applied again. |
| Fan profile | The `nvfancontrol` profiles on the board, such as quiet and cool. |
| Stress test limits | Stop at temperature (50 to 95 °C), longest run (30 s to 1 h), rest between runs (0 to 1 h), stop after over-current events (1 to 100). |

### Memory and services (the Jetson)

| Setting | What it does |
| --- | --- |
| Free memory defaults | What is ticked when Free memory opens. It still asks before stopping anything. |
| Swap | Size of the swap file `/swapfile`: none, 2, 4, 8 or 16 GB. Needs the size plus 5 GB of free disk. Useful for local AI models. |
| Services | Turn Ollama, Docker and SSH on or off at boot; restart Ollama or Docker. |
| Start with the desktop | Off: the next boot goes to a text console (headless), which frees memory. On: the desktop comes back after the next restart. |
| Start camera AI at boot | Enables the camera user service. Needs `sudo loginctl enable-linger $USER` once. |

### AI assistant (the Jetson)

Each provider with its status. Add, replace or remove API keys for Claude, OpenAI and
OpenRouter (with steps to get one), see the local models installed in Ollama with how much
memory each needs, and unload them. See [AI assistant](assistant.md).

### Alerts (this browser)

The dashboard shows a message when a reading crosses a limit, and again only after it has
recovered.

| Alert | Default | Choices |
| --- | --- | --- |
| Temperature | on, 85 °C | 70 to 90 °C |
| Memory | on, 90 % | 80 to 95 % |
| Storage | on, 90 % | 80 to 95 % |
| Fan stopped | on | when the fan is asked to spin but reports no speed |
| Over-current | on | when the board slows itself because the power supply cannot keep up |
| Notifications | off | also show a system notification (the browser asks permission) |

### Access (the Jetson)

- Whether this browser can use the controls, and why.
- **Dashboard token**: in the Jetson's own browser, see and copy it. On another device, enter
  it or remove it from this browser. **Make a new token** replaces it; other devices then need
  the new one.
- **Device name**: rename the Jetson (letters, digits and hyphens). Its `.local` address
  changes with it.

### Maintenance (the Jetson)

| Item | What it does |
| --- | --- |
| Back up these settings | Save the stress limits and Free memory defaults to a file, or load them from one. |
| Diagnostic bundle | A zip of readings, versions, settings and system logs to send to support. It never contains the token or API keys. |
| Reset | Stress limits and Free memory defaults back to the installed defaults. Browser choices, API keys and the token are kept. |
| Restart the dashboard | Restarts only the dashboard; the page reconnects in a few seconds. |
| Restart the Jetson | The dashboard is back in about a minute. |
| Shut down the Jetson | It stays off until you press its power button or reconnect power. |

A running stress test is stopped before any restart or shutdown.

Settings that change the Jetson need the admin helper. Without it the page shows a banner and
the controls are read-only: run `sudo deploy/install.sh --admin` on the Jetson.

## AI assistant sidebar

Open it with the green **Ask the assistant** button at the bottom right. Ask in plain words; the answer streams in as it
is written.

- **Model picker** (in the box where you type): choose the provider and model for this chat.
  Models marked *guided* cannot look things up themselves, so the dashboard picks the readings
  for them.
- **Checked: …** lines show what the assistant looked up (readings, logs, the board check).
- **Suggestion buttons**: when an action would help (free memory, switch to 25W, run the
  diagnosis, stop the stress test) the assistant offers a button. It opens the same confirm
  dialog as the dashboard; the assistant never acts by itself.
- **Ask about this** on a part or a diagnosis finding starts a question about it.
- Part names in answers are links that show the part on the 3D board.
- Under each answer: the model, how many lookups it made and how many tokens the provider
  counted (cloud providers charge by token).
- **Copy answer**, **Stop**, and **Start a new chat**. The conversation is kept in this browser.

See [AI assistant](assistant.md) for providers, keys, local models and privacy.

## Demo mode

When the browser cannot reach the Jetson's API, the dashboard switches to **Simulated demo**:
made-up readings that behave like a real board, so you can explore the interface. Every
control is off. **Settings > General > Simulate a fault** shows what different problems look
like. The badge goes back to **Live** by itself once the Jetson answers.

## Where choices are kept

| Kept in | What |
| --- | --- |
| This browser | Theme, update rate, temperature unit, 3D detail, alerts, chart history, the assistant conversation, the dashboard token (other devices) |
| The Jetson, `~/.config/jetson-dashboard/` | Stress limits and Free memory defaults (`settings.json`), API keys (`ai_keys.json`), the token (`token`) |
| The Jetson's system | Power mode, clocks, fan profile, swap, boot mode, services, host name |
