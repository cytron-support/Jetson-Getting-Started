import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from server import config, create_app, security  # noqa: E402

REMOTE = {"REMOTE_ADDR": "192.168.1.50"}


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    """Keep tests away from the real token, saved API keys and cloud keys."""
    monkeypatch.setattr(config, "TOKEN_FILE", str(tmp_path / "token"))
    monkeypatch.setattr(config, "DASHBOARD_TOKEN", "")
    monkeypatch.setattr(config, "REQUIRE_TOKEN", True)  # the token rules are tested with it on
    monkeypatch.setattr(config, "SETTINGS_FILE", str(tmp_path / "cfg" / "settings.json"))
    monkeypatch.setattr(config, "AI_KEYS_FILE", str(tmp_path / "cfg" / "ai_keys.json"))
    monkeypatch.setattr(config, "ALLOWED_HOSTS", [])
    monkeypatch.setattr(security, "_token_value", None)
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    monkeypatch.setenv("OPENROUTER_API_KEY", "")


@pytest.fixture
def app():
    return create_app()


@pytest.fixture
def client(app):
    return app.test_client()
