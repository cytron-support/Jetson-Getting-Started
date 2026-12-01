# AI Chat

The dashboard's AI Assistant is a browser-based chat panel for asking questions
about the Jetson and its current system state. It is implemented in
`static/index.html` and served by the Flask application in `app.py`.

## Components and data flow

```mermaid
flowchart LR
    Browser["Dashboard AI panel<br/>static/index.html"]
    Chat["POST /api/chat"]
    Diagnose["POST /api/diagnose"]
    Snapshot["snapshot()<br/>live system telemetry"]
    Router{"AI_BACKEND"}
    Codex["Codex CLI"]
    OpenAI["OpenAI Chat Completions"]
    Local["Local keyword-based reports"]
    Reply["JSON reply"]

    Browser -->|"question + message history"| Chat
    Browser -->|"Run Diagnosis"| Diagnose
    Chat --> Snapshot
    Diagnose --> Snapshot
    Chat --> Router
    Diagnose --> Router
    Router -->|"codex"| Codex
    Router -->|"ollama (default)"| OpenAI
    Router -->|"openai"| OpenAI
    Router -->|"local"| Local
    Codex -. "on error, use local" .-> Local
    Snapshot -->|"system prompt context"| Codex
    Snapshot -->|"system prompt context"| OpenAI
    Snapshot --> Local
    Codex --> Reply
    OpenAI --> Reply
    Local --> Reply
    Reply --> Browser
```

The `snapshot()` step collects current telemetry such as CPU and GPU load,
memory, storage, temperatures, fan, power rails, top processes, uptime, and
device/software information. The AI backend receives this telemetry as context
for each chat or diagnosis request.

## Assistant role

The assistant treats every technology question as in scope: the Jetson Orin Nano
and its hardware, JetPack and flashing, Linux on the device (logs, services,
networking, packages, security, scripts), software and AI workloads (Docker,
CUDA, TensorRT, DeepStream, running LLMs), peripherals and electronics. It only
refuses clearly unrelated topics such as cooking, sports or politics, and it is
told to answer when unsure. When a question mentions logs, services, errors,
boot or the kernel, the server adds the failed systemd units and the latest
error-level journal lines to the model's context, so the answer uses real data.

The reusable Jetson assistant role lives in
`.github/skills/jetson-hardware-assistant/SKILL.md`. The Flask app loads the
skill body at startup and includes it in both chat and diagnosis system prompts.
Edit that skill to tune the assistant's scope, diagnostic style, or hardware
safety guidance; a missing or empty skill prevents the app from starting rather
than silently dropping the role.

## Chat flow

```mermaid
flowchart TD
    Start([User opens AI Assistant])
    Choice{"User action"}
    Ask["Type a question or choose a topic"]
    Diagnose["Choose Run Diagnosis"]
    SendChat["Browser sends message history<br/>to /api/chat"]
    SendDiag["Browser sends request<br/>to /api/diagnose"]
    Context["Flask collects live snapshot<br/>and builds AI messages"]
    Backend{"Selected backend"}
    Reply["Backend returns answer"]
    Error["Endpoint returns an error<br/>or browser shows request error"]
    Show["Panel displays answer"]
    More{"Continue chatting?"}
    Clear["Clear resets displayed messages<br/>and browser-side chat history"]
    End([Done])

    Start --> Choice
    Choice -->|"Question / topic"| Ask
    Choice -->|"Diagnosis"| Diagnose
    Ask --> SendChat --> Context
    Diagnose --> SendDiag --> Context
    Context --> Backend
    Backend -->|"Success"| Reply --> Show --> More
    Backend -->|"Failure"| Error --> More
    More -->|"Yes"| Choice
    More -->|"No"| End
    Choice -->|"Clear"| Clear --> End
```

## User interface

- **Run Diagnosis** requests a fresh diagnosis from `/api/diagnose`.
- **Thermals, CPU / GPU, Memory, Storage, Power, Logs, and Info** send preset
  questions through `/api/chat`.
- **Send** submits the typed question. The browser sends the conversation
  history, which allows the selected backend to use earlier turns as context.
- **Clear** clears the visible conversation and its in-memory browser history.
  It does not clear server-side data because the chat history is held in the
  browser and sent with each request.

While a request is running, the panel disables message controls and shows a
progress message. It displays the answer on success, and displays a visible
error message when the endpoint reports a failure or the request cannot
complete.

## Choosing a model

The panel has a provider and a model dropdown, so you are not tied to the model
the server was started with. Your choice is remembered in the browser; until you
pick something, the server default (`AI_BACKEND`) is used.

| Provider | Key needed | Runs where | Notes |
| --- | --- | --- | --- |
| Local (Ollama) | No | On the Jetson | The model list is whatever you have pulled into Ollama. |
| OpenAI | Yes | Cloud | The model list is fetched live once a key is set. |
| Claude (Anthropic) | Yes | Cloud | The model list is fetched live once a key is set. |
| Codex CLI | No (uses `codex login`) | Cloud | The panel shows whether the CLI is installed and logged in. |
| Built-in report | No | On the Jetson | Keyword-based report, no LLM. |

When you pick a provider that needs a key, the panel asks for it. If a request
arrives without one, the server answers HTTP 401 with `needs_key: true` and the
panel opens the key box.

- **Where keys live:** `~/.config/macmini/ai_keys.json` (override with
  `AI_KEYS_FILE`), created with mode `0600`. The API never returns a key, only
  whether one is set and its last four characters. A key saved in the panel
  wins over `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` in the environment; the
  environment ones are used when nothing is saved and cannot be removed from the
  panel.
- **Privacy:** cloud providers receive your question history and the live
  telemetry JSON. The panel shows a note when a cloud provider is selected.
  Anyone who can open the dashboard can use or replace the saved keys, so only
  expose it on a network you trust (or put authentication in front of it).
- **RAM:** cloud providers need almost no memory on the Jetson (Codex peaks
  around 160 MB while answering). The local Ollama model is the big consumer
  (about 3 GB for the default model) and stays loaded after a local chat, so the
  server unloads it whenever a cloud provider is selected or used
  (`POST /api/ai/release-local`). The model reloads on the next local chat.
- **Errors are shown, not hidden:** an explicitly chosen provider never falls
  back silently to the built-in report. Only the legacy `AI_BACKEND=codex`
  default does.
- **Context bar:** the limit follows the selected provider (8,192 locally, 128k
  for OpenAI and Codex, 200k for Claude).

## HTTP API

### `GET /api/ai/providers`, `GET /api/ai/models?provider=ID`, `POST|DELETE /api/ai/key`

`providers` lists each provider with `configured`, `key_source`
(`saved`/`env`), `key_hint`, `cloud`, `limit` and a status `detail`, plus the
server `default`. `models` returns the model names for one provider
(`warning` is set if the live list failed and a built-in list was used).
`key` takes `{"provider": "openai|anthropic", "key": "..."}` to save a key, or
`DELETE` with `{"provider": ...}` to remove it.

### `POST /api/chat`

The dashboard sends JSON with the conversation in `messages`:

```json
{
  "messages": [
    { "role": "user", "content": "What is using the most memory?" }
  ]
}
```

Add `"provider"` (`ollama`, `openai`, `anthropic`, `codex`, `local`) and
optionally `"model"` to pick a backend for that request; leave them out to use
the server default. An unknown provider or malformed model name returns HTTP 400,
and a cloud provider without a key returns HTTP 401 with `needs_key: true`.

For callers that do not send a history, the endpoint also accepts one question
in any of `message`, `prompt`, `question`, `query`, or `text`. An empty request
returns HTTP 400.

The server validates the history before calling a backend:

- Each message must have string `role` and `content` fields; only `user` and
  `assistant` roles are accepted. The system prompt is always built
  server-side, so clients cannot replace it.
- Each `content` value is limited to 8000 characters.
- Only the most recent `MAX_HISTORY_MESSAGES` messages (default 4) are
  forwarded, and the last one must come from the user. The short history keeps
  small local models fast.

Requests that break these rules return HTTP 400. On success, the response includes the answer under `reply`,
`answer`, `response`, and `diagnosis`, plus `usage` (`{"used", "limit"}` tokens)
that drives the chat usage bar. Backend errors return HTTP 500 with an
`error` message.

### `POST /api/diagnose`

The dashboard sends an empty JSON object. The endpoint collects a live
snapshot, asks the selected backend to diagnose it, and returns the same
success and error response shape as `/api/chat`. The endpoint also accepts
`GET`, though the dashboard uses `POST`.

## Backend configuration

Set these environment variables before starting the application:

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_BACKEND` | `ollama` | Select `ollama`, `openai`, `codex`, or `local`. |
| `CODEX_BIN` | `codex` | Codex executable name or path. |
| `CODEX_SANDBOX` | `read-only` | Sandbox mode passed to Codex CLI. |
| `CODEX_MODEL` | empty | Optional model passed to Codex CLI. |
| `OPENAI_API_KEY` | empty | API key required for non-local OpenAI-compatible endpoints. |
| `OPENAI_BASE_URL` | local Ollama endpoint, or OpenAI when a key is set | OpenAI-compatible chat completions URL. |
| `OPENAI_MODEL` | `nemotron-3-nano:4b` locally, or `gpt-4o-mini` with an OpenAI key | Model sent to the configured endpoint. |
| `CHAT_CONTEXT_LIMIT` | `8192` | Token budget shown in the chat usage bar; the UI resets the conversation when it fills. |
| `MAX_HISTORY_MESSAGES` | `4` | Recent messages forwarded to the model. |
| `ANTHROPIC_API_KEY` | empty | Optional Claude key; a key saved in the panel takes precedence. |
| `AI_KEYS_FILE` | `~/.config/macmini/ai_keys.json` | Where keys saved from the panel are stored (mode `0600`). |
| `ANTHROPIC_MAX_TOKENS` | `1024` | Maximum reply length requested from Claude. |
| `PORT` | `5000` | Flask listening port. |

For local endpoints the request sets `reasoning_effort` to `none` and
`temperature` to `0.1`, and any `</think>` reasoning block is stripped from
replies. Requests time out after 120 s. To install Ollama, pull the model and
tune memory on a Jetson, see [deployment.md](deployment.md); for common errors
see [troubleshooting.md](troubleshooting.md). The full endpoint reference is in
[api.md](api.md).

The default `ollama` backend calls the configured OpenAI-compatible endpoint,
which defaults to `http://127.0.0.1:11434/v1/chat/completions`. The `openai`
backend uses the same endpoint client and requires `OPENAI_API_KEY` when the
endpoint is not local. With `AI_BACKEND=codex`, a Codex invocation failure
falls back to local reports. The `local` backend is selected directly, and an
unrecognised `AI_BACKEND` value also uses local reports (a warning is logged).

Start the application with:

```sh
python3 app.py
```

The dashboard is served at `http://localhost:5000/` unless `PORT` is changed.

## Privacy and operational notes

- The application collects system telemetry when a chat or diagnosis request
  is handled.
- With `AI_BACKEND=openai`, the question history and telemetry context are sent
  to the configured OpenAI API. Use a backend appropriate for the device's
  data-handling requirements.
- The local backend generates topic-specific reports from current telemetry;
  it does not provide general-purpose language-model responses.
- The browser keeps chat history in memory only. Reloading the page or using
  **Clear** removes that client-side history.
