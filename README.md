# Jetson Getting Started

A dashboard for the **NVIDIA Jetson Orin Nano developer kit**, made by Cytron. It runs on the
Jetson itself and opens in any browser on the board or on your network. It shows what the
board is doing, which part is which, and whether anything is wrong.

![Home: the 3D kit with live readings and the parts panel](docs/images/home.png)

## What it does

- **Live readings**: CPU and GPU load, per-core load, clocks, memory, swap, storage,
  temperatures, fan speed, power draw (INA3221 rails), USB, Ethernet, DisplayPort, the
  40-pin header and the busiest processes.
- **3D board**: an interactive model of the kit, built from NVIDIA's mechanical drawings.
  Click a part to see its readings. Thermal mode colours the parts by temperature.
- **Diagnose**: one scan of the whole board (power rails, thermal zones, PCIe and NVMe, I2C,
  over-current events, kernel faults, failed services, JetPack and CUDA) with a score and a
  plain-language report.
- **Controls**: power mode, maximum clocks, fan profile, a guarded CPU and GPU stress test,
  Free memory, swap file, boot mode, services, host name, restart and shut down.
- **AI assistant**: a sidebar that answers questions about this board using its live
  readings. It works with Claude, OpenAI, OpenRouter, or a local model through Ollama
  (no internet needed). It can look things up, but it never changes anything by itself.
- **Safe by default**: risky actions ask first, the stress test stops itself when the board
  gets too hot, and an optional token (`DASHBOARD_REQUIRE_TOKEN=1`) locks the controls to the
  Jetson's own browser. By default, any device that can open the dashboard can use them.

## Install

On the Jetson, in a terminal:

```sh
sudo apt update && sudo apt install -y git
git clone https://github.com/cytron-support/Jetson-Getting-Started.git
cd Jetson-Getting-Started
sudo deploy/install.sh --admin
```

Then open **http://localhost:5000** in the Jetson's browser, or
**http://&lt;jetson-name&gt;.local:5000** from another computer on the same network.

That installs the dashboard as a service that starts at boot. New to the Jetson? Start with
the [Getting started guide](docs/getting-started.md): it covers the hardware, the first boot,
and your first ten minutes with the dashboard.

## Documentation

| Guide | For |
| --- | --- |
| [Getting started](docs/getting-started.md) | New users: from a boxed kit to a working dashboard |
| [Installation](docs/installation.md) | Every install option, nginx, Ollama, updating and removing |
| [User guide](docs/user-guide.md) | Every page, control and setting in the dashboard |
| [AI assistant](docs/assistant.md) | Providers, API keys, local models, memory, privacy |
| [Configuration](docs/configuration.md) | Environment variables and the files the dashboard keeps |
| [Dependencies](docs/dependencies.md) | Every library, package and tool the dashboard needs, with versions |
| [Security](docs/security.md) | Who can use the controls, the token, the root helper |
| [Troubleshooting](docs/troubleshooting.md) | Problems and fixes |
| [HTTP API](docs/api.md) | Every endpoint, for scripts and integrations |
| [Architecture](docs/architecture.md) | How the code fits together |
| [Development](docs/development.md) | Working on the code: setup, build, tests, conventions |
| [Design system](DESIGN.md) and [product brief](PRODUCT.md) | Colours, type, layout, component rules; who it is for |

## Requirements

| Need | Notes |
| --- | --- |
| Jetson Orin Nano developer kit | 8 GB, original or Super. JetPack 6 (Ubuntu 22.04, Python 3.10). |
| A browser | Any modern browser with WebGL for the 3D view. |
| Internet | Only to install, and for the cloud AI providers. The dashboard itself works offline. |
| Optional | `stress-ng` and the CUDA toolkit for the stress test, Ollama for local AI, nginx for port 80. |

The dashboard runs on the Jetson Orin Nano only. On any other computer it starts, but the
readings show `n/a`, and a browser that cannot reach a Jetson shows a simulated demo.

## Licence

MIT. See [LICENSE](LICENSE).
