# Jetson Getting Started

A Flask dashboard for monitoring NVIDIA Jetson system telemetry, with an
interactive hardware visualization and an optional AI assistant.

## Requirements

- Python 3.10 or newer
- Flask (install from `requirements.txt`)
- A Jetson device for live telemetry; on other systems, unavailable readings
  are reported as `n/a`

## Run locally

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

Open <http://127.0.0.1:5000/>. The server listens on all interfaces, so other
devices on your LAN can reach it at `http://<jetson-ip>:5000/`; set `PORT` to
change the port. The Flask development server is intended for
local development, not production deployment.

## AI assistant

The default `AI_BACKEND=ollama` uses an OpenAI-compatible endpoint at
`http://127.0.0.1:11434/v1/chat/completions`. Configure `OPENAI_BASE_URL` and
`OPENAI_MODEL` to use another compatible service. For OpenAI, set
`AI_BACKEND=openai` and `OPENAI_API_KEY`. Other options are `codex` (Codex CLI,
with local reports as a fallback) and `local` (telemetry-based reports only).

The default model is `nemotron-3-nano:4b` (the 30B variant needs far more RAM
than this device has):

```sh
ollama pull nemotron-3-nano:4b
```

### Running Ollama on a Jetson (memory tuning)

With the model loaded the device uses most of its RAM, and the kernel's OOM
killer can kill Ollama mid-request (symptoms: chat hangs or "thinks" for a long
time, `oom-kill` in `journalctl -u ollama`). Recommended setup:

1. Start Ollama at boot: `sudo systemctl enable --now ollama`.
2. The systemd service runs as the `ollama` user and has its **own** model
   store (`/usr/share/ollama/.ollama/models`), separate from `~/.ollama`. Pull
   the model with the service running so it lands in the right place, or you
   will get `model 'nemotron-3-nano:4b' not found` (HTTP 404).
3. Keep a swapfile active (`swapon --show`) as a safety net.
4. Shrink the model's footprint with `sudo systemctl edit ollama`:

   ```ini
   [Service]
   Environment="OLLAMA_CONTEXT_LENGTH=2048"
   Environment="OLLAMA_NUM_PARALLEL=1"
   Environment="OLLAMA_KEEP_ALIVE=30m"
   ```

   Then `sudo systemctl restart ollama`. Freeing GUI memory (for example
   headless mode) helps as well.

## Tests

```sh
python -m unittest -v
```

See [docs/ai-chat.md](docs/ai-chat.md) for backend configuration and API
details. Do not commit credentials; use environment variables or an untracked
`.env` file managed by your deployment environment.
