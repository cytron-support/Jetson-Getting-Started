"""Allowed hosts, same-origin check and the control token."""
import os

from conftest import REMOTE

from server import config, security


def test_unknown_host_is_refused(client):
    r = client.get("/api/auth", base_url="http://attacker.example")
    assert r.status_code == 400
    assert "ALLOWED_HOSTS" in r.get_json()["error"]


def test_localhost_and_configured_hosts_are_allowed(client, monkeypatch):
    assert client.get("/api/auth", base_url="http://localhost:5000").status_code == 200
    assert client.get("/api/auth", base_url="http://127.0.0.1:5000").status_code == 200
    monkeypatch.setattr(config, "ALLOWED_HOSTS", ["dash.lab.example"])
    monkeypatch.setattr(security, "_hosts_cache", (0.0, frozenset()))
    assert client.get("/api/auth", base_url="http://dash.lab.example").status_code == 200


def test_wildcard_turns_host_check_off(client, monkeypatch):
    monkeypatch.setattr(config, "ALLOWED_HOSTS", ["*"])
    assert client.get("/api/auth", base_url="http://anything.example").status_code == 200


def test_host_parsing_handles_ports_and_ipv6():
    assert security._host_only("Example.local:5000") == "example.local"
    assert security._host_only("[::1]:5000") == "::1"
    assert security._host_only("127.0.0.1") == "127.0.0.1"


def test_local_browser_needs_no_token(client):
    r = client.post("/api/stress", json={"action": "nope"})
    assert r.status_code == 400  # got past access control to body validation


def test_other_device_needs_the_token(client):
    r = client.post("/api/stress", json={"action": "nope"}, environ_base=REMOTE)
    assert r.status_code == 401
    assert r.get_json()["needs_token"] is True

    token = security.get_token()
    r = client.post("/api/stress", json={"action": "nope"}, environ_base=REMOTE,
                    headers={"X-Dashboard-Token": token})
    assert r.status_code == 400

    r = client.post("/api/stress", json={"action": "nope"}, environ_base=REMOTE,
                    headers={"X-Dashboard-Token": token + "x"})
    assert r.status_code == 401


def test_proxied_loopback_request_is_not_trusted(client):
    """Behind nginx the client address is 127.0.0.1, but the proxy headers give it away."""
    r = client.post("/api/stress", json={"action": "nope"}, headers={"X-Real-IP": "192.168.1.9"})
    assert r.status_code == 401


def test_every_control_route_is_guarded(client):
    for method, url in [("post", "/api/assistant/chat"),
                        ("post", "/api/ai/key"), ("delete", "/api/ai/key"), ("post", "/api/ai/release-local"),
                        ("post", "/api/stress"), ("post", "/api/ram"),
                        ("post", "/api/camera"), ("post", "/api/power"),
                        ("post", "/api/settings"), ("delete", "/api/settings"),
                        ("post", "/api/admin/clocks"), ("post", "/api/admin/fan"), ("post", "/api/admin/swapfile"),
                        ("post", "/api/admin/boot"), ("post", "/api/admin/service"),
                        ("post", "/api/admin/hostname"), ("post", "/api/admin/system"),
                        ("post", "/api/admin/token")]:
        r = getattr(client, method)(url, json={}, environ_base=REMOTE)
        assert r.status_code == 401, (method, url, r.status_code)


def test_bundle_needs_access_even_though_it_is_a_get(client):
    assert client.get("/api/admin/bundle", environ_base=REMOTE).status_code == 401


def test_read_routes_stay_open_to_other_devices(client, monkeypatch):
    monkeypatch.setattr("server.telemetry.snapshot", lambda: {"cpu": 1})
    assert client.get("/api/stats", environ_base=REMOTE).status_code == 200
    monkeypatch.setattr("server.stress.status", lambda: {"active": False})
    assert client.get("/api/stress", environ_base=REMOTE).status_code == 200


def test_cross_origin_is_refused_even_with_token(client):
    r = client.post("/api/power", json={"mode": "normal"}, environ_base=REMOTE,
                    headers={"X-Dashboard-Token": security.get_token(), "Origin": "http://evil.example"})
    assert r.status_code == 403


def test_token_is_generated_once_and_private():
    token = security.get_token()
    assert len(token) >= 20
    assert os.stat(config.TOKEN_FILE).st_mode & 0o777 == 0o600
    security._token_value = None
    assert security.get_token() == token  # read back from the file


def test_env_token_wins(monkeypatch):
    monkeypatch.setattr(config, "DASHBOARD_TOKEN", "from-env-123456")
    assert security.get_token() == "from-env-123456"
    assert not os.path.exists(config.TOKEN_FILE)


def test_auth_endpoint_reports_access(client):
    assert client.get("/api/auth").get_json() == {"authorized": True, "local": True}
    assert client.get("/api/auth", environ_base=REMOTE).get_json() == {"authorized": False, "local": False}
    r = client.get("/api/auth", environ_base=REMOTE, headers={"X-Dashboard-Token": security.get_token()})
    assert r.get_json()["authorized"] is True


def test_controls_need_no_token_when_not_required(client, monkeypatch):
    monkeypatch.setattr(config, "REQUIRE_TOKEN", False)
    assert client.get("/api/auth", environ_base=REMOTE).get_json()["authorized"] is True
    r = client.post("/api/admin/token", environ_base=REMOTE)
    assert r.status_code != 401
    r = client.post("/api/admin/token", environ_base=REMOTE, headers={"Origin": "http://evil.example"})
    assert r.status_code == 403  # other websites are still refused
