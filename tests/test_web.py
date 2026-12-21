"""Pages: the React build (static/app) at /, with client-side routes."""
import pytest

from server import config


@pytest.fixture
def app_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "APP_DIR", str(tmp_path))
    return tmp_path


@pytest.fixture
def built(app_dir):
    (app_dir / "index.html").write_text("<!doctype html><title>dashboard</title>")
    (app_dir / "assets").mkdir()
    (app_dir / "assets" / "index-abc123.js").write_text("console.log(1)")
    return app_dir


def test_404_with_build_hint_until_built(client, app_dir):
    r = client.get("/")
    assert r.status_code == 404
    assert b"npm run build" in r.data


def test_serves_index_and_client_routes(client, built):
    for path in ("/", "/system/monitoring", "/diagnose"):
        r = client.get(path)
        assert r.status_code == 200, path
        assert b"dashboard" in r.data
        assert "no-cache" in r.headers["Cache-Control"]


def test_assets_are_cached_and_missing_ones_404(client, built):
    asset = client.get("/assets/index-abc123.js")
    assert asset.status_code == 200
    assert "immutable" in asset.headers["Cache-Control"]
    assert client.get("/assets/missing.js").status_code == 404


def test_unknown_api_path_is_json_404_not_the_page(client, built):
    r = client.get("/api/does-not-exist")
    assert r.status_code == 404
    assert r.is_json


def test_real_api_routes_still_win(client, built):
    assert client.get("/api/auth").is_json
