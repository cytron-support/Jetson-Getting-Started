"""Settings read from the environment. Nothing here is required; every value has a default."""
import os

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(BASE_DIR, "static")
APP_DIR = os.path.join(STATIC_DIR, "app")  # the dashboard: React build output (web/ -> npm run build)

CONFIG_DIR = os.path.expanduser(os.getenv("DASHBOARD_CONFIG_DIR", "~/.config/jetson-dashboard"))


def _env_int(name, default):
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


def _env_float(name, default):
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        return default


# ---- HTTP server -----------------------------------------------------------
HOST = os.getenv("HOST", "0.0.0.0")  # set HOST=127.0.0.1 when running behind nginx
PORT = _env_int("PORT", 5000)
THREADS = _env_int("THREADS", 8)

# ---- Access control (see server/security.py and docs/security.md) ----------
# Comma-separated host names the dashboard answers to, in addition to the ones it detects
# for itself (localhost, this machine's host name and IP addresses). "*" turns the check off.
ALLOWED_HOSTS = [h.strip().lower() for h in os.getenv("ALLOWED_HOSTS", "").split(",") if h.strip()]
# Token for state-changing requests from other machines. Empty: one is generated on first run
# and stored in CONFIG_DIR/token (mode 0600).
DASHBOARD_TOKEN = os.getenv("DASHBOARD_TOKEN", "").strip()
TOKEN_FILE = os.path.join(CONFIG_DIR, "token")
# Choices made in the Settings page (stress limits, Free memory defaults). See server/prefs.py.
SETTINGS_FILE = os.path.join(CONFIG_DIR, "settings.json")
# Controls (clocks, fan, power mode, services, reboot...) work from any device that can open
# the dashboard, with no token. Set DASHBOARD_REQUIRE_TOKEN=1 to ask other devices for the token.
REQUIRE_TOKEN = os.getenv("DASHBOARD_REQUIRE_TOKEN", "0") == "1"
# Requests from this machine's own browser (loopback, not via a proxy) need no token.
TRUST_LOOPBACK = os.getenv("TRUST_LOOPBACK", "1") != "0"

# ---- Telemetry -------------------------------------------------------------
SNAPSHOT_TTL = _env_float("SNAPSHOT_TTL", 1.5)  # seconds one telemetry snapshot is reused

# ---- AI assistant (see server/ai/) ------------------------------------------
# Provider used when the browser has not picked one: anthropic, openai, openrouter or ollama.
# Empty: Claude when it has an API key, otherwise the local Ollama model.
AI_PROVIDER = os.getenv("AI_PROVIDER", "").strip().lower()
ANTHROPIC_URL = os.getenv("ANTHROPIC_URL", "https://api.anthropic.com/v1")
ANTHROPIC_VERSION = "2023-06-01"
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5")
ANTHROPIC_MAX_TOKENS = _env_int("ANTHROPIC_MAX_TOKENS", 2048)
OPENAI_URL = os.getenv("OPENAI_URL", "https://api.openai.com/v1")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4.1-mini")
OPENROUTER_URL = os.getenv("OPENROUTER_URL", "https://openrouter.ai/api/v1")
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "openrouter/auto")
OLLAMA_API = os.getenv("OLLAMA_API", "http://127.0.0.1:11434").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "nemotron-3-nano:4b")
OLLAMA_NUM_CTX = _env_int("OLLAMA_NUM_CTX", 8192)  # context window asked of Ollama
# Limits per answer: lookups (tool calls) the model may make, and seconds before it must answer.
AI_MAX_LOOKUPS = _env_int("AI_MAX_LOOKUPS", 4)
AI_TIME_BUDGET = _env_float("AI_TIME_BUDGET", 90)
AI_TOOLS = os.getenv("AI_TOOLS", "1") != "0"  # 0: never let the model call tools (guided mode)
MAX_MESSAGE_CHARS = 8000


AI_KEYS_FILE = os.path.expanduser(os.getenv("AI_KEYS_FILE", "") or os.path.join(CONFIG_DIR, "ai_keys.json"))

JETSON_SKILL_PATH = os.path.join(BASE_DIR, ".github", "skills", "jetson-hardware-assistant", "SKILL.md")

# ---- Stress test -----------------------------------------------------------
# These four are defaults: a value saved in Settings (server/prefs.py) wins.
STRESS_MAX_TEMP = _env_float("STRESS_MAX_TEMP", 80)  # auto-stop at this temperature (°C)
STRESS_MAX_SECONDS = _env_int("STRESS_MAX_SECONDS", 600)  # hard cap per run
STRESS_COOLDOWN_SECONDS = _env_int("STRESS_COOLDOWN_SECONDS", 600)  # wait between runs
STRESS_DEFAULT_SECONDS = 120
STRESS_MAX_OC_EVENTS = _env_int("STRESS_MAX_OC_EVENTS", 25)  # new over-current events tolerated per run
STRESS_DIR = os.path.join(os.path.expanduser("~"), ".cache", "jetson-dashboard-stress")
NVCC = "/usr/local/cuda/bin/nvcc"

# ---- Free memory / camera / power -----------------------------------------
RAM_CLEAR_EXTRA = os.getenv("RAM_CLEAR_EXTRA", "")
CAMERA_UNIT = os.getenv("CAMERA_UNIT", "ai_camera.service")
NVPMODEL = "/usr/sbin/nvpmodel"
NVPMODEL_CONF = "/etc/nvpmodel.conf"
FAN_CONF = "/etc/nvfancontrol.conf"
# Root helper behind the Settings page (deploy/jetson-dashboard-helper, installed by install.sh --admin).
ADMIN_HELPER = "/usr/local/sbin/jetson-dashboard-helper"
