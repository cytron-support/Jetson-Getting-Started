"""Start the dashboard: waitress when installed (production), else Flask's development server."""
import logging
import signal
import sys

from . import config, security, stress

log = logging.getLogger("jetson-dashboard")


def main(app):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    # Make sure stress workers never outlive the server (systemd stop / restart sends SIGTERM).
    signal.signal(signal.SIGTERM, lambda *_: (stress.stop_all(), sys.exit(0)))

    token = security.get_token()
    where = "DASHBOARD_TOKEN" if config.DASHBOARD_TOKEN else config.TOKEN_FILE
    log.info("Dashboard on http://%s:%d/", config.HOST, config.PORT)
    if config.REQUIRE_TOKEN:
        log.info("Controls from other devices need the dashboard token (from %s). "
                 "This machine's own browser does not.", where)
        if sys.stdout.isatty():
            print(f"\n  Dashboard token: {token}\n")
    else:
        log.info("Controls need no token (DASHBOARD_REQUIRE_TOKEN=1 turns the token back on).")

    try:
        from waitress import serve
    except ImportError:
        log.warning("waitress is not installed; using Flask's development server. "
                    "Install it with: pip install waitress")
        app.run(host=config.HOST, port=config.PORT, debug=False, threaded=True)
        return
    serve(app, host=config.HOST, port=config.PORT, threads=config.THREADS, ident="jetson-dashboard")
