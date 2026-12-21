"""Jetson Getting Started: Flask server for the Jetson Orin Nano dashboard."""
from flask import Flask

from . import security


def create_app():
    from .ai.prompts import load_skill
    from .routes import admin, ai, control, settings, system, web

    load_skill()  # a missing or empty assistant skill file stops the app from starting

    app = Flask(__name__, static_folder=None)  # the web blueprint serves the built app
    app.before_request(security.check_host)
    for module in (web, system, ai, control, settings, admin):
        app.register_blueprint(module.bp)
    return app
