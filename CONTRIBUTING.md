# Contributing

Thank you for helping. Everything you need is in [docs/development.md](docs/development.md):
setup, running the dashboard locally, the checks, the build, and the conventions.

In short:

1. Keep the dashboard focused on the Jetson Orin Nano.
2. Run every check before you open a pull request:

   ```sh
   .venv/bin/pytest && .venv/bin/ruff check server tests app.py
   cd web && npm run typecheck && npm run lint && npx prettier --check src && npm test
   ```

3. If you changed `web/`, rebuild (`cd web && npm run build`) and include `static/app/` in the
   same change.
4. Python must run on 3.10 (JetPack 6).
5. New controls need `@control` and a test in `tests/test_security.py`.
6. Say in the pull request what you verified on a real Jetson, and what you could not.
