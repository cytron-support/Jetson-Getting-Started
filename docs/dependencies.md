# Dependencies

Everything the dashboard needs, in one place. Versions are the ones the project was built and
tested with (December 2026). Nothing here is needed on the Jetson beyond the system and
Python parts: the front end is prebuilt and committed in `static/app/`.

## 1. On the Jetson (to run the dashboard)

### Hardware and operating system

| Need | Details |
| --- | --- |
| Board | NVIDIA Jetson Orin Nano developer kit (8 GB, original or Super), arm64 |
| OS | JetPack 6 (L4T R36, Ubuntu 22.04) |
| Python | 3.10 or newer (JetPack 6 ships 3.10). The code avoids 3.12-only syntax. |
| Browser | Any current browser (Chrome, Edge, Firefox, Safari) on the Jetson or the network. WebGL is needed for the 3D board; without it the Home page falls back to a flat view. |

### Python packages (`requirements.txt`)

| Package | Version range | Used for |
| --- | --- | --- |
| Flask | `>=3.0,<4.0` | JSON API and static file serving |
| waitress | `>=3.0,<4.0` | Production web server |

Flask brings its own dependencies. The tested set:

| Package | Tested version |
| --- | --- |
| Flask | 3.1.3 |
| Werkzeug | 3.1.9 |
| Jinja2 | 3.1.6 |
| MarkupSafe | 3.0.4 |
| itsdangerous | 2.2.0 |
| click | 8.5.1 |
| blinker | 1.9.0 |
| waitress | 3.0.2 |

The AI providers (Claude, OpenAI, OpenRouter, Ollama) are called over plain HTTP from the
standard library; no vendor SDK is installed.

### System packages (apt)

| Package | Needed | Added by |
| --- | --- | --- |
| `git` | To download the project | You (`sudo apt install git`) |
| `python3-venv` | The Python environment | `install.sh`, if missing |
| `stress-ng` | CPU stress test | `install.sh`, if it can |
| `nvidia-jetpack` (CUDA toolkit, `nvcc`) | GPU stress test | You (`sudo apt install nvidia-jetpack`) |
| `nginx` | Optional: serve on port 80 | `install.sh --nginx` |
| `sudo` | The root helper | Already on JetPack |

### Tools the dashboard calls (already on JetPack)

| Tool | Used for |
| --- | --- |
| `nvpmodel`, `jetson_clocks` | Power mode and maximum clocks (through the root helper) |
| `systemctl`, `journalctl`, `dmesg` | Services, logs, diagnostic bundle |
| `nmcli` / `ip` | Network facts |
| `lspci`, `lsusb` | PCIe and USB checks |
| `free`, `df` | Memory and storage |
| `/sys` and `/proc` | Temperatures, fan, clocks, INA3221 power rails, load |

### Optional services

| Service | Needed for |
| --- | --- |
| [Ollama](https://ollama.com) | Local AI models (no internet needed once pulled) |
| Anthropic, OpenAI or OpenRouter account and API key | Cloud AI models |

## 2. On a development computer (to change the code)

| Need | Version |
| --- | --- |
| Node.js | 24 (for example through nvm) |
| npm | Comes with Node 24 |
| Python | 3.10 or newer |

### Python development packages (`requirements-dev.txt`)

| Package | Version range | Tested | Used for |
| --- | --- | --- | --- |
| pytest | `>=8` | 9.2.0 | Back end tests |
| ruff | `>=0.6` | 0.17.8 | Linting |

Plus `iniconfig 2.3.1`, `packaging 26.4`, `pluggy 1.7.0` and `Pygments 2.21.0`, which pytest
installs.

### Front end runtime libraries (`web/package.json`, `dependencies`)

| Package | Version | Used for |
| --- | --- | --- |
| react, react-dom | 19.3.1 | UI |
| react-router-dom | 7.18.8 | Page routing |
| @tanstack/react-query | 5.108.9 | The `/api/stats` poll and API calls |
| three | 0.187.0 | The 3D board |
| chart.js | 4.6.3 | Monitoring charts |
| react-chartjs-2 | 6.0.2 | Chart.js for React |
| @fontsource/inter | 5.3.2 | Inter, the interface font |
| @fontsource/ibm-plex-mono | 5.3.2 | Plex Mono, for code only |

### Front end build and test tools (`devDependencies`)

| Package | Version | Used for |
| --- | --- | --- |
| vite | 8.4.4 | Dev server and build |
| @vitejs/plugin-react | 6.3.1 | React in Vite |
| typescript | 6.0.3 | Types for the editor and eslint |
| typescript-7 (`typescript@^7.1.2`) | 7.1.2 | The `npm run typecheck` compiler |
| vitest | 5.1.2 | Tests |
| jsdom | 31.3.0 | Browser stand-in for tests |
| @testing-library/react | 16.3.3 | Component tests |
| @testing-library/dom | 10.4.2 | Component tests |
| @testing-library/jest-dom | 8.0.0 | Test matchers |
| eslint | 10.17.0 | Linting |
| @eslint/js | 10.0.1 | ESLint rules |
| typescript-eslint | 8.76.0 | TypeScript lint rules |
| eslint-plugin-react-hooks | 7.1.1 | Hooks and React Compiler rules |
| eslint-plugin-react-refresh | 0.5.8 | Fast refresh rules |
| globals | 17.15.0 | Lint globals |
| prettier | 3.10.3 | Formatting |
| @types/node | 26.6.12 | Node types |
| @types/react, @types/react-dom | 19.3.4, 19.3.0 | React types |
| @types/three | 0.187.0 | three.js types |

`web/package-lock.json` pins every nested package; install with `npm ci`.

## 3. Install everything

```sh
# Jetson (runtime only)
sudo apt update && sudo apt install -y git python3-venv stress-ng
sudo apt install -y nvidia-jetpack        # GPU stress test, if not already there
sudo deploy/install.sh --admin

# Development computer
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cd web && npm ci
```
