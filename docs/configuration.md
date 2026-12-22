# Configuration

The dashboard needs no configuration: every setting has a default. To change one, set an
environment variable.

- **Installed as a service**: edit `/etc/default/jetson-dashboard`, then
  `sudo systemctl restart jetson-dashboard`.
- **Run by hand**: put it before the command, for example `PORT=5050 .venv/bin/python app.py`.

Many day-to-day choices are made in the Settings page instead; see
[User guide](user-guide.md#settings).

```mermaid
flowchart LR
    D[Built-in default] --> E[Environment variable<br/>/etc/default/jetson-dashboard] --> S[Saved in Settings<br/>settings.json, ai_keys.json]
    S --> V[Value used]
```

For the stress limits and API keys, a value saved in the Settings page wins over the
environment, and **Reset** in **Settings > Maintenance** falls back to it again.

## Server

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Address to listen on. `127.0.0.1` behind nginx (set by `install.sh --nginx`). |
| `PORT` | `5000` | HTTP port. |
| `THREADS` | `8` | waitress worker threads. |
| `SNAPSHOT_TTL` | `1.5` | Seconds one set of readings is shared between requests, so many browsers do not each read every sensor. |

## Access

| Variable | Default | Meaning |
| --- | --- | --- |
| `ALLOWED_HOSTS` | empty | Extra host names the dashboard answers to, comma separated. Its own names and IP addresses are always allowed. `*` turns the check off. |
| `DASHBOARD_TOKEN` | generated | Token for controls from other devices. Empty: a random one is made on first start and saved in `~/.config/jetson-dashboard/token`. When set here, **Make a new token** in Settings is disabled. |
| `DASHBOARD_REQUIRE_TOKEN` | `0` | `0`: every device that can open the dashboard can use the controls, with no token. `1`: other devices must send the token. |
| `TRUST_LOOPBACK` | `1` | `0` requires the token in the Jetson's own browser as well. |
| `DASHBOARD_CONFIG_DIR` | `~/.config/jetson-dashboard` | Where the token, saved settings and API keys are kept. |

See [Security](security.md).

## AI assistant

| Variable | Default | Meaning |
| --- | --- | --- |
| `AI_PROVIDER` | empty | Provider used when the browser has not picked one: `anthropic`, `openai`, `openrouter` or `ollama`. Empty: Claude if it has a key, else Ollama. |
| `ANTHROPIC_API_KEY` | empty | Claude key (a key saved in Settings wins). |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Default Claude model. |
| `ANTHROPIC_MAX_TOKENS` | `2048` | Longest Claude answer, in tokens. |
| `ANTHROPIC_URL` | `https://api.anthropic.com/v1` | Claude API address. |
| `OPENAI_API_KEY` | empty | OpenAI key. |
| `OPENAI_MODEL` | `gpt-4.1-mini` | Default OpenAI model. |
| `OPENAI_URL` | `https://api.openai.com/v1` | OpenAI API address. |
| `OPENROUTER_API_KEY` | empty | OpenRouter key. |
| `OPENROUTER_MODEL` | `openrouter/auto` | Default OpenRouter model. |
| `OPENROUTER_URL` | `https://openrouter.ai/api/v1` | OpenRouter API address. |
| `OLLAMA_API` | `http://127.0.0.1:11434` | Ollama address. |
| `OLLAMA_MODEL` | `nemotron-3-nano:4b` | Default local model. |
| `OLLAMA_NUM_CTX` | `8192` | Context window asked of Ollama. Larger uses more memory. |
| `AI_MAX_LOOKUPS` | `4` | Lookups the model may make per answer. |
| `AI_TIME_BUDGET` | `90` | Seconds before the model must answer with what it has. |
| `AI_TOOLS` | `1` | `0`: never let models call tools (every model runs in guided mode). |
| `AI_KEYS_FILE` | `<config dir>/ai_keys.json` | Where API keys saved in Settings are kept. |

See [AI assistant](assistant.md).

## Stress test

Defaults for the limits in **Settings > Performance > Stress test limits**.

| Variable | Default | Allowed in Settings | Meaning |
| --- | --- | --- | --- |
| `STRESS_MAX_TEMP` | `80` | 50 to 95 | Stop when the hottest sensor reaches this (°C). |
| `STRESS_MAX_SECONDS` | `600` | 30 to 3600 | Longest run. |
| `STRESS_COOLDOWN_SECONDS` | `600` | 0 to 3600 | Rest between runs. |
| `STRESS_MAX_OC_EVENTS` | `25` | 1 to 100 | Stop after this many new over-current events. |

## Free memory and camera

| Variable | Default | Meaning |
| --- | --- | --- |
| `RAM_CLEAR_EXTRA` | empty | More tasks Free memory may stop, as `marker=Label` pairs separated by commas, for example `demo_app.py=My demo,other.py=Other`. A task is any process of your user whose command line contains the marker. |
| `CAMERA_UNIT` | `ai_camera.service` | The user service behind the Camera AI control. |

## Files the dashboard keeps

| Path | Mode | What |
| --- | --- | --- |
| `~/.config/jetson-dashboard/token` | 0600 | Dashboard token |
| `~/.config/jetson-dashboard/settings.json` | 0600 | Stress limits and Free memory defaults saved in Settings |
| `~/.config/jetson-dashboard/ai_keys.json` | 0600 | API keys saved in Settings |
| `~/.cache/jetson-dashboard-stress/` | | The compiled GPU stress program |
| `/var/lib/jetson-dashboard/clocks.conf` | | Clocks saved before **Maximum clocks** was turned on (root helper) |

Fixed paths, not configurable: `/usr/sbin/nvpmodel`, `/etc/nvpmodel.conf`,
`/etc/nvfancontrol.conf`, `/usr/local/cuda/bin/nvcc`, `/usr/local/sbin/jetson-dashboard-helper`.
