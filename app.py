#!/usr/bin/env python3
"""Jetson Getting Started dashboard. Run: python app.py (settings: docs/configuration.md)."""
from server import create_app
from server.run import main

app = create_app()

if __name__ == "__main__":
    main(app)
