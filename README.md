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

## Tests

```sh
python -m unittest -v
```

See [docs/ai-chat.md](docs/ai-chat.md) for backend configuration and API
details. Do not commit credentials; use environment variables or an untracked
`.env` file managed by your deployment environment.
