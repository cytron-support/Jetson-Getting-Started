/**
 * Typed contract for the Flask dashboard API (server/routes/*.py).
 *
 * Source of truth: the route handlers in server/routes/; docs/api.md describes them. Python `None` is `| null`.
 * Fields that only appear in some branches of a handler are optional (`?`).
 */

/* -------------------------------------------------------------------------- */
/* Shared                                                                     */
/* -------------------------------------------------------------------------- */

export type Status = "ok" | "warn" | "crit";

/** Error body returned with any non-2xx JSON response. */
export interface ApiErrorBody {
  error: string;
  /** 401 from /api/assistant/chat: the provider has no API key. */
  needs_key?: boolean;
  /** 409 from /api/assistant/chat: the local model may not fit in free memory. */
  low_memory?: boolean;
  need_mb?: number;
  available_mb?: number;
  /** 401 from a state-changing route when the dashboard token is missing or wrong. */
  needs_token?: boolean;
  provider?: AiProviderId;
}

/* -------------------------------------------------------------------------- */
/* GET /api/stats                                                             */
/* -------------------------------------------------------------------------- */

export interface UsbPort {
  port: 1 | 2 | 3 | 4;
  label: string;
  connected: boolean;
  /** Device label, or "Empty (Ready)" when nothing is plugged in. */
  device: string;
  /** e.g. "5000 Mbps (USB 3.2)", or "Ready" when empty. */
  speed: string;
  /** "warn" when the device is not authorized. */
  status: "ok" | "warn";
}

export interface UsbInfo {
  status: Status;
  connected_count: number;
  ports: UsbPort[];
  /** Up to 4 recent kernel log lines about USB faults. */
  errors: string[];
}

export interface EthernetInfo {
  status: Status;
  /** Interface name, or "none" when no wired interface exists. */
  iface: string;
  link_up: boolean;
  /** Absent when no interface exists. */
  operstate?: string;
  /** Mbps, null when unknown or link down. */
  speed: number | null;
  duplex: string;
  /** IPv4 address, "unassigned", or "n/a". */
  ip: string;
  mac: string;
  rx_errors: number;
  tx_errors: number;
  rx_dropped: number;
  tx_dropped: number;
  summary: string;
}

export interface DisplayPortInfo {
  status: Status;
  connector: string;
  connected: boolean;
  enabled: boolean;
  monitor: string;
  resolution: string;
  /** Up to 6 EDID modes, e.g. "1920x1080". */
  modes: string[];
  /** Absent when no DP/HDMI connector is exposed. */
  errors?: string[];
  summary: string;
}

export type GpioPinKind =
  "pwr3v3" | "pwr5v" | "gnd" | "i2c" | "gpio" | "uart" | "i2s" | "spi" | "pwm";
export type GpioPinMode = "PWR" | "GND" | "ACTIVE" | "FREE";

export interface GpioPin {
  pin: number;
  name: string;
  kind: GpioPinKind;
  /** Tegra line name (e.g. "PDD.00"), "-" for power and ground pins. */
  tegra: string;
  state: string;
  mode: GpioPinMode;
  status: "ok";
}

export interface GpioInfo {
  status: "ok";
  total_pins: 40;
  signal_pins: 28;
  power_pins: 12;
  active_count: number;
  summary: string;
  /** Present in /api/stats and /api/scan. */
  pins: GpioPin[];
}

export interface ProcessInfo {
  name: string;
  /** Raw `ps` column text, e.g. "12.3". */
  cpu: string;
  /** Raw `ps` column text, e.g. "4.1". */
  mem: string;
}

export interface SysInfo {
  model: string;
  host: string;
  /** First address from `hostname -I`, or "n/a". */
  ip: string;
  os: string;
  kernel: string;
  /** First line of /etc/nv_tegra_release, or "n/a". */
  l4t: string;
}

/** Full telemetry snapshot (`snapshot()` in app.py). */
export interface Stats {
  /** Overall CPU %. */
  cpu: number;
  /** Per-core CPU %. */
  cores: number[];
  /** CPU0 frequency in MHz. */
  freq: number | null;
  /** CPU0 highest allowed frequency in MHz. */
  freq_max: number | null;
  /** GPU clock in MHz. */
  gpu_freq: number | null;
  /** GPU load %. */
  gpu: number | null;
  /** Memory used %. */
  mem: number;
  mem_total_mb: number;
  /** Swap used %. */
  swap: number;
  /** Root filesystem used %. */
  disk: number | null;
  disk_free_gb: number | null;
  /** Thermal zone name to °C. */
  temps: Record<string, number>;
  tmax: number | null;
  tcpu: number | null;
  tgpu: number | null;
  /** Fan speed (RPM). */
  rpm: number | null;
  /** Fan PWM duty %. */
  pwm: number | null;
  /** INA3221 rail label to watts. */
  rails: Record<string, number>;
  /** Total input power (VDD_IN, or sum of rails), W. */
  pwr: number | null;
  /** SoC over-current throttle events since boot. */
  oc_events: number | null;
  /** Bytes received and sent on real network interfaces since boot. */
  net_rx: number | null;
  net_tx: number | null;
  /** Bytes read from and written to whole disks since boot. */
  disk_read: number | null;
  disk_write: number | null;
  usb: UsbInfo;
  eth: EthernetInfo;
  dp: DisplayPortInfo;
  gpio: GpioInfo;
  procs: ProcessInfo[];
  /** Seconds since boot. */
  uptime: number;
  info: SysInfo;
}

/* -------------------------------------------------------------------------- */
/* GET /api/device                                                            */
/* -------------------------------------------------------------------------- */

export interface StorageDevice {
  name: string;
  model: string | null;
  size_gb: number | null;
  /** "NVMe", "SD card", "USB" or "Disk". */
  bus: string;
}

export interface NetworkInterface {
  name: string;
  kind: "Ethernet" | "Wi-Fi";
  state: string;
  mac: string | null;
  ip: string | null;
  /** Mbps. */
  speed: number | null;
  /** Wi-Fi only: the network joined and its signal strength in %. */
  ssid: string | null;
  signal: number | null;
}

export interface CameraDevice {
  device: string;
  name: string;
}

/** Slow-changing facts about the board (server/device.py). */
export interface DeviceDetails {
  serial: string | null;
  software: {
    jetpack: string | null;
    l4t: string | null;
    cuda: string | null;
    tensorrt: string | null;
    cudnn: string | null;
  };
  storage: StorageDevice[];
  network: NetworkInterface[];
  bluetooth: { present: boolean; powered: boolean };
  cameras: CameraDevice[];
  /** First line of /etc/nv_tegra_release. */
  release: string | null;
}

/* -------------------------------------------------------------------------- */
/* GET /api/scan                                                              */
/* -------------------------------------------------------------------------- */

export interface ScanResult {
  /** Failed systemd unit names. */
  failed: string[];
  /** Latest error-level journal lines (max 8, 240 chars each). */
  errors: string[];
  /** First line of /etc/nv_tegra_release, or "not found". */
  jetpack: string;
  cuda: boolean;
  usb: UsbInfo;
  eth: EthernetInfo;
  dp: DisplayPortInfo;
  gpio: GpioInfo;
}

/* -------------------------------------------------------------------------- */
/* GET|POST /api/pcb                                                          */
/* -------------------------------------------------------------------------- */

export type PcbCheckId =
  | "board"
  | "power"
  | "thermal"
  | "pcie"
  | "nvme"
  | "i2c"
  | "usb"
  | "eth"
  | "dp"
  | "gpio"
  | "oc"
  | "kernel";

export interface PcbCheck {
  /** Not unique: one "pcie" check is added per PCIe endpoint. */
  id: PcbCheckId;
  name: string;
  status: Status;
  detail: string;
}

export interface PcbReport {
  /** 100 - 30 per crit - 10 per warn, floored at 0. */
  score: number;
  status: Status;
  crit: number;
  warn: number;
  checks: PcbCheck[];
  /** Up to 6 matching kernel log lines (last 200 chars each). */
  log: string[];
  /** Unix time (s). */
  ts: number;
}

/* -------------------------------------------------------------------------- */
/* GET|POST /api/stress                                                       */
/* -------------------------------------------------------------------------- */

export type StressMode = "cpu" | "gpu" | "both";

export interface StressStatus {
  active: boolean;
  mode: StressMode | null;
  elapsed: number;
  remaining: number;
  /** Why the last run ended; "" while active or before any run. */
  reason: string;
  tmax: number | null;
  /** Auto-stop temperature (°C). */
  max_temp: number;
  cpu_count: number;
  gpu_available: boolean;
  cpu_tool: "stress-ng" | "python";
}

export type StressRequest =
  { action: "start"; mode?: StressMode; seconds?: number } | { action: "stop" };

/** 409 body when a run cannot start: the error plus the current status. */
export type StressConflictBody = ApiErrorBody & StressStatus;

/* -------------------------------------------------------------------------- */
/* GET|POST /api/ram                                                          */
/* -------------------------------------------------------------------------- */

export interface OllamaModel {
  name: string;
  size_mb: number;
}

export interface RamTask {
  id: string;
  label: string;
  note: string;
  /** Pre-selected in the Clear RAM dialog. */
  default: boolean;
  processes: number;
  rss_mb: number;
}

export interface RamStatus {
  /** Saved in Settings: "Unload AI models" is ticked when the dialog opens. */
  models_default: boolean;
  used_pct: number;
  total_mb: number;
  swap_pct: number;
  ollama_reachable: boolean;
  models: OllamaModel[];
  reclaimable_mb: number;
  tasks: RamTask[];
}

export interface RamClearRequest {
  action: "clear";
  /** Default true. */
  models?: boolean;
  /** Task ids from RamStatus.tasks. Default []. */
  tasks?: string[];
}

export interface RamClearResult {
  before_pct: number;
  after_pct: number;
  /** Model names that were unloaded. */
  unloaded: string[];
  /** Labels of tasks that were stopped. */
  stopped_tasks: string[];
  errors: string[];
  total_mb: number;
  swap_pct: number;
  models: OllamaModel[];
  tasks: RamTask[];
}

/** 503 body when only models were requested and Ollama is unreachable. */
export type RamUnavailableBody = ApiErrorBody & RamStatus;

/* -------------------------------------------------------------------------- */
/* GET|POST /api/camera                                                       */
/* -------------------------------------------------------------------------- */

/** systemd `is-active` output, or "unknown" when systemctl could not run. */
export type CameraState =
  | "active"
  | "activating"
  | "deactivating"
  | "inactive"
  | "failed"
  | "reloading"
  | "unknown"
  | (string & {});

export interface CameraStatus {
  state: CameraState;
  running: boolean;
  /** Starts by itself at boot (systemd `enable`). */
  enabled: boolean;
}

export interface CameraRequest {
  action: "start" | "stop" | "enable" | "disable";
}

/* -------------------------------------------------------------------------- */
/* GET|POST /api/power                                                        */
/* -------------------------------------------------------------------------- */

export interface PowerMode {
  id: number;
  name: string;
}

export interface PowerStatus {
  /** nvpmodel mode name, e.g. "MAXN_SUPER" or "25W"; "" when nvpmodel is unavailable. */
  mode_name: string;
  /** nvpmodel mode id, or null when it could not be read. */
  mode_id: number | null;
  /** Every mode listed in /etc/nvpmodel.conf (15W, 25W, MAXN_SUPER, 7W on an Orin Nano). */
  modes: PowerMode[];
  /** The sudo rule that lets the dashboard switch modes is installed. */
  can_change: boolean;
  maxn: boolean;
  normal_name: "25W";
  available: boolean;
}

export type PowerRequest = { mode: "normal" | "maxn" } | { mode_id: number };

/* -------------------------------------------------------------------------- */
/* GET|POST|DELETE /api/settings                                              */
/* -------------------------------------------------------------------------- */

export type StressLimitKey = "max_temp" | "max_seconds" | "cooldown_seconds" | "max_oc_events";

export interface SavedSettings {
  stress: Record<StressLimitKey, number>;
  ram: {
    /** Unload Ollama models by default in Free memory. */
    models: boolean;
    /** Task ids ticked by default; null means each task's own default. */
    tasks: string[] | null;
  };
  /** Allowed range of each stress limit. */
  bounds: Record<StressLimitKey, { min: number; max: number; int: boolean }>;
  /** What the limits are without anything saved (from the environment). */
  env_defaults: Record<StressLimitKey, number>;
  ram_tasks: { id: string; label: string; note: string; default: boolean }[];
}

/** A partial change. `null` puts a stress limit, or the task list, back to its default. */
export interface SettingsPatch {
  stress?: Partial<Record<StressLimitKey, number | null>>;
  ram?: { models?: boolean; tasks?: string[] | null };
}

/* -------------------------------------------------------------------------- */
/* GET /api/admin and POST /api/admin/*                                       */
/* -------------------------------------------------------------------------- */

export interface ClocksStatus {
  available: boolean;
  /** CPU lowest clock equals its highest, as jetson_clocks leaves it. */
  on: boolean;
  cpu_min_mhz: number | null;
  cpu_max_mhz: number | null;
}

export interface FanSettings {
  available: boolean;
  profiles: string[];
  current: string | null;
  /** systemd state of nvfancontrol. */
  service: string;
}

export interface SwapDevice {
  name: string;
  kind: "zram" | "file" | "partition";
  size_mb: number;
  used_mb: number;
}

export interface SwapStatus {
  devices: SwapDevice[];
  /** Size of /swapfile in GB, 0 when there is none. */
  swapfile_gb: number;
  sizes_gb: number[];
  disk_free_gb: number | null;
}

export interface BootStatus {
  mode: "desktop" | "headless" | null;
  target: string | null;
  running_desktop: boolean;
}

export interface ServiceStatus {
  id: "ollama" | "docker" | "ssh";
  label: string;
  note: string;
  restart: boolean;
  installed: boolean;
  enabled: boolean;
  active: boolean;
}

export interface AdminStatus {
  /** The root helper (install.sh --admin) is installed, so changes can be made. */
  helper: boolean;
  clocks: ClocksStatus;
  fan: FanSettings;
  swap: SwapStatus;
  boot: BootStatus;
  services: ServiceStatus[];
  hostname: { name: string };
}

export type SystemAction = "reboot" | "shutdown" | "restart-dashboard";

/* -------------------------------------------------------------------------- */
/* Assistant: /api/ai/*, POST /api/assistant/chat                              */
/* -------------------------------------------------------------------------- */

export type AiProviderId = "anthropic" | "openai" | "openrouter" | "ollama";
export type AiKeyProviderId = Exclude<AiProviderId, "ollama">;

export interface AiProvider {
  id: AiProviderId;
  label: string;
  /** Runs off the board: questions and readings leave the Jetson. */
  cloud: boolean;
  needs_key: boolean;
  configured: boolean;
  key_source: "saved" | "env" | null;
  /** "…" plus the last 4 characters, only for saved keys. */
  key_hint: string | null;
  /** Cloud: the API host is reachable. Ollama: it is running. */
  available: boolean;
  detail: string;
  default_model: string;
}

export interface AiProvidersResponse {
  providers: AiProvider[];
  default: { provider: AiProviderId; model: string };
}

export interface AiModel {
  id: string;
  label: string;
  /** Can call the lookup tools; otherwise the server looks things up for it ("guided"). */
  tools: boolean;
  /** Ollama only: size on disk and the RAM it needs once loaded. */
  size_mb?: number;
  need_mb?: number;
}

export interface AiModelsResponse {
  provider: AiProviderId;
  models: AiModel[];
  /** Error text when the live list failed and a fallback list is returned. */
  warning: string | null;
  /** Ollama only. available_mb is null off Linux. */
  available_mb?: number | null;
  loaded?: OllamaModel[];
}

export interface AiReleaseLocalResponse {
  freed: OllamaModel[];
  freed_mb: number;
}

export interface AiKeySetRequest {
  provider: AiKeyProviderId;
  key: string;
}

export interface AiKeyDeleteRequest {
  provider: AiKeyProviderId;
}

export interface OkResponse {
  ok: true;
}

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

/** What "Ask about this" attaches to a question. */
export interface ChatFocus {
  kind: "part" | "finding";
  label: string;
  detail?: string;
}

export interface ChatRequest {
  provider?: AiProviderId;
  model?: string;
  /** Last must be "user". Max 8000 characters each; the server keeps the most recent. */
  messages: ChatMessage[];
  focus?: ChatFocus;
  /** Load a local model even though it may not fit in free memory. */
  confirm_memory?: boolean;
}

export type SuggestedAction = "free_memory" | "power_25w" | "run_diagnosis" | "stop_stress_test";

/** One server-sent event of an answer. */
export type ChatEvent =
  | {
      type: "start";
      provider: AiProviderId;
      model: string;
      mode: "tools" | "guided";
      cloud: boolean;
    }
  | { type: "check"; label: string }
  | { type: "step" }
  | { type: "text"; delta: string }
  | { type: "suggest"; action: SuggestedAction; label: string; reason: string }
  | {
      type: "done";
      usage: { input: number; output: number };
      lookups: number;
      limited: boolean;
    }
  | {
      type: "error";
      message: string;
      kind: "auth" | "credit" | "rate" | "network" | "model" | "other";
      provider: AiProviderId;
      cloud: boolean;
    };

/* -------------------------------------------------------------------------- */
/* GET /api/auth                                                              */
/* -------------------------------------------------------------------------- */

/** Whether this browser may use the controls (state-changing routes). */
export interface AuthStatus {
  /** True on the Jetson's own browser, or with a valid dashboard token. */
  authorized: boolean;
  /** True when the request came from the Jetson itself (loopback, not via a proxy). */
  local: boolean;
}
