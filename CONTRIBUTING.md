# Contributing

## Setup

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

## Tests

```sh
python -m unittest -v
```

The tests cover chat request validation, history trimming, GPIO parsing,
keyword matching and the Codex fallback. Add a test for any new endpoint or
parsing logic. They do not need a Jetson or a running model; the AI backend is
mocked.

## Conventions

- Backend changes go in `app.py`; keep telemetry readers tolerant of missing
  files and return `n/a` instead of raising.
- Run subprocesses with a timeout.
- The whole front end is `static/index.html`. Keep new CDN dependencies
  version-pinned.
- Anything that changes system state (like the stress test) must have limits,
  reject cross-origin requests and clean up when the server exits.
- Do not commit secrets, logs (`*.log`) or backups (`*.bak`); see `.gitignore`.
- The assistant's behaviour is defined in
  `.github/skills/jetson-hardware-assistant/SKILL.md`.
- Update the matching file in `docs/` when you change behaviour, config
  variables or endpoints.

## Pull requests

Keep changes focused, describe how you tested them, and note whether they were
verified on real Jetson hardware or in demo mode.
