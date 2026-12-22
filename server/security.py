"""Access control for the dashboard.

Three layers, in order:

1. Allowed hosts (every request). The Host header must name this machine: localhost, its host
   name, its IP addresses, or a name in ALLOWED_HOSTS. Blocks DNS-rebinding attacks, where a web
   page on another site points its own domain at this device's address.
2. Same origin (state-changing requests). A browser request whose Origin names another site is
   refused, so other websites cannot drive the dashboard through your browser.
3. Control token (state-changing requests), only when DASHBOARD_TOKEN is required
   (DASHBOARD_REQUIRE_TOKEN=1; by default every device that can reach the dashboard may use the
   controls). Requests from this machine's own browser (loopback and
   not forwarded by a proxy) are trusted. Anything else must send the token in the
   X-Dashboard-Token header. The token comes from DASHBOARD_TOKEN, or is generated on first run and
   saved to ~/.config/jetson-dashboard/token (mode 0600).
"""
import functools
import hmac
import ipaddress
import os
import secrets
import socket
import threading
import time

from flask import jsonify, request

from . import config
from .util import run

TOKEN_HEADER = "X-Dashboard-Token"
_PROXY_HEADERS = ("X-Forwarded-For", "X-Real-IP", "Forwarded")

# ---- 1. Allowed hosts -------------------------------------------------------
_hosts_lock = threading.Lock()
_hosts_cache = (0.0, frozenset())
_HOSTS_TTL = 60.0  # re-detect addresses every minute (DHCP, Wi-Fi changes)


def _local_addresses():
    addrs = set()
    for word in run(["hostname", "-I"], timeout=2).split():  # Linux: every configured address
        addrs.add(word.lower())
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None):
            addrs.add(info[4][0].lower())
    except OSError:
        pass
    try:  # the address used for the default route, without sending anything
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))
            addrs.add(s.getsockname()[0])
    except OSError:
        pass
    return addrs


def allowed_hosts():
    global _hosts_cache
    with _hosts_lock:
        ts, hosts = _hosts_cache
        if time.monotonic() - ts < _HOSTS_TTL and hosts:
            return hosts
        name = socket.gethostname().lower()
        found = {"localhost", "127.0.0.1", "::1", name, name.split(".")[0],
                 name.split(".")[0] + ".local"}
        try:
            found.add(socket.getfqdn().lower())
        except OSError:
            pass
        found |= _local_addresses()
        found |= set(config.ALLOWED_HOSTS)
        hosts = frozenset(h for h in found if h)
        _hosts_cache = (time.monotonic(), hosts)
        return hosts


def _host_only(host_header):
    host = (host_header or "").strip().lower()
    if host.startswith("["):  # [::1]:5000
        return host[1:host.find("]")] if "]" in host else host
    if host.count(":") == 1:
        return host.split(":", 1)[0]
    return host


def host_allowed(host_header):
    if "*" in config.ALLOWED_HOSTS:
        return True
    host = _host_only(host_header)
    if not host:
        return False
    return host in allowed_hosts()


def check_host():
    """Flask before_request hook: refuse requests for host names that are not this machine."""
    if not host_allowed(request.host):
        return jsonify({"error": f"Unknown host {_host_only(request.host)!r}. "
                                 "Add it to ALLOWED_HOSTS if this is how you reach the dashboard."}), 400
    return None


# ---- 2. Same origin -----------------------------------------------------------
def same_origin():
    origin = request.headers.get("Origin")
    return not origin or origin.split("://", 1)[-1] == request.host


# ---- 3. Control token -----------------------------------------------------------
_token_lock = threading.Lock()
_token_value = None


def get_token():
    """The control token: DASHBOARD_TOKEN, else the saved one, else a new one saved with mode 0600."""
    global _token_value
    with _token_lock:
        if _token_value:
            return _token_value
        if config.DASHBOARD_TOKEN:
            _token_value = config.DASHBOARD_TOKEN
            return _token_value
        try:
            with open(config.TOKEN_FILE, encoding="utf-8") as f:
                saved = f.read().strip()
            if saved:
                _token_value = saved
                return _token_value
        except OSError:
            pass
        token = secrets.token_urlsafe(18)
        os.makedirs(os.path.dirname(config.TOKEN_FILE), mode=0o700, exist_ok=True)
        fd = os.open(config.TOKEN_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(token + "\n")
        _token_value = token
        return token


def is_local_request():
    """True for this machine's own browser: a loopback client that did not come through a proxy."""
    if not config.TRUST_LOOPBACK:
        return False
    if any(request.headers.get(h) for h in _PROXY_HEADERS):
        return False
    try:
        return ipaddress.ip_address((request.remote_addr or "").split("%", 1)[0]).is_loopback
    except ValueError:
        return False


def token_ok():
    sent = request.headers.get(TOKEN_HEADER, "")
    return bool(sent) and hmac.compare_digest(sent.encode(), get_token().encode())


def control_allowed():
    return not config.REQUIRE_TOKEN or is_local_request() or token_ok()


def control(view):
    """Decorator for state-changing routes: same origin, then local request or a valid token."""
    @functools.wraps(view)
    def wrapper(*args, **kwargs):
        if request.method not in ("GET", "HEAD", "OPTIONS") or getattr(view, "_control_all_methods", False):
            if not same_origin():
                return jsonify({"error": "Cross-origin requests are not allowed"}), 403
            if not control_allowed():
                return jsonify({"error": "This action needs the dashboard token. "
                                         "Find it on the Jetson in ~/.config/jetson-dashboard/token.",
                                "needs_token": True}), 401
        return view(*args, **kwargs)
    return wrapper


def control_all_methods(view):
    """Like control, but also guards GET (for GET routes that cost money or change state)."""
    view._control_all_methods = True
    return control(view)


def regenerate_token():
    """Replace the saved token with a new one. Returns (token, None) or (None, error message).

    Not possible when the token is fixed by DASHBOARD_TOKEN in the environment.
    """
    global _token_value
    if config.DASHBOARD_TOKEN:
        return None, "The token is set by DASHBOARD_TOKEN in /etc/default/jetson-dashboard. Change it there."
    token = secrets.token_urlsafe(18)
    with _token_lock:
        try:
            os.makedirs(os.path.dirname(config.TOKEN_FILE), mode=0o700, exist_ok=True)
            fd = os.open(config.TOKEN_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(token + "\n")
        except OSError as exc:
            return None, f"Could not save the new token: {exc}"
        _token_value = token
    return token, None
