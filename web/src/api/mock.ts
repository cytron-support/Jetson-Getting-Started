/**
 * Demo telemetry simulator, ported from the browser-side fallback in the original single-page dashboard
 * (`const S`, `SIM_PROFILES`, `stepDemoTelemetry`). Used when /api/stats cannot be reached.
 */
import type { GpioPin, GpioPinKind, Stats } from "./types";

export type DemoFault = "normal" | "ai" | "hot" | "fan" | "mem" | "disk";

export const DEMO_FAULTS: readonly { id: DemoFault; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "ai", label: "AI Inference Load" },
  { id: "hot", label: "Overheating" },
  { id: "fan", label: "Fan Stall" },
  { id: "mem", label: "Memory Pressure" },
  { id: "disk", label: "Disk Full" },
];

interface SimProfile {
  cpu: number;
  gpu: number;
  mem: number;
  disk: number;
  tcpu: number;
  tgpu: number;
  pwm: number;
  rpm: number;
  pwr: number;
}

export const SIM_PROFILES: Record<DemoFault, SimProfile> = {
  normal: { cpu: 18, gpu: 15, mem: 42, disk: 54, tcpu: 44, tgpu: 42, pwm: 28, rpm: 2150, pwr: 8.6 },
  ai: { cpu: 66, gpu: 93, mem: 74, disk: 56, tcpu: 67, tgpu: 73, pwm: 76, rpm: 4650, pwr: 19.6 },
  hot: { cpu: 96, gpu: 98, mem: 79, disk: 58, tcpu: 90, tgpu: 93, pwm: 100, rpm: 5900, pwr: 26.2 },
  fan: { cpu: 36, gpu: 28, mem: 46, disk: 54, tcpu: 85, tgpu: 87, pwm: 100, rpm: 0, pwr: 13.4 },
  mem: { cpu: 58, gpu: 44, mem: 96, disk: 58, tcpu: 61, tgpu: 58, pwm: 54, rpm: 3350, pwr: 14.8 },
  disk: { cpu: 25, gpu: 12, mem: 48, disk: 96, tcpu: 47, tgpu: 44, pwm: 30, rpm: 2250, pwr: 9.1 },
};

const GPIO_HEADER_40: readonly [number, string, GpioPinKind, string][] = [
  [1, "3.3V Power", "pwr3v3", "-"],
  [2, "5.0V Power", "pwr5v", "-"],
  [3, "I2C1_SDA", "i2c", "PDD.00"],
  [4, "5.0V Power", "pwr5v", "-"],
  [5, "I2C1_SCL", "i2c", "PCC.07"],
  [6, "Ground (GND)", "gnd", "-"],
  [7, "GPIO09 / AUD_MCLK", "gpio", "PAC.06"],
  [8, "UART1_TXD", "uart", "PR.02"],
  [9, "Ground (GND)", "gnd", "-"],
  [10, "UART1_RXD", "uart", "PR.03"],
  [11, "UART1_RTS", "uart", "PR.04"],
  [12, "I2S0_SCLK", "i2s", "PH.07"],
  [13, "SPI1_SCK", "spi", "PY.00"],
  [14, "Ground (GND)", "gnd", "-"],
  [15, "GPIO12 / PWM", "pwm", "PN.01"],
  [16, "SPI1_CS1", "spi", "PY.04"],
  [17, "3.3V Power", "pwr3v3", "-"],
  [18, "SPI1_CS0", "spi", "PY.03"],
  [19, "SPI0_MOSI", "spi", "PZ.05"],
  [20, "Ground (GND)", "gnd", "-"],
  [21, "SPI0_MISO", "spi", "PZ.04"],
  [22, "SPI1_MISO", "spi", "PY.01"],
  [23, "SPI0_SCK", "spi", "PZ.03"],
  [24, "SPI0_CS0", "spi", "PZ.06"],
  [25, "Ground (GND)", "gnd", "-"],
  [26, "SPI0_CS1", "spi", "PZ.07"],
  [27, "I2C0_SDA", "i2c", "PEE.01"],
  [28, "I2C0_SCL", "i2c", "PEE.00"],
  [29, "GPIO01 / CAM_CLK", "gpio", "PQ.05"],
  [30, "Ground (GND)", "gnd", "-"],
  [31, "GPIO11 / CLK", "gpio", "PQ.06"],
  [32, "GPIO07 / PWM0", "pwm", "PG.06"],
  [33, "GPIO13 / PWM1", "pwm", "PH.00"],
  [34, "Ground (GND)", "gnd", "-"],
  [35, "I2S0_FS", "i2s", "PI.02"],
  [36, "UART1_CTS", "uart", "PR.05"],
  [37, "SPI1_MOSI", "spi", "PY.02"],
  [38, "I2S0_DIN", "i2s", "PI.01"],
  [39, "Ground (GND)", "gnd", "-"],
  [40, "I2S0_DOUT", "i2s", "PI.00"],
];

function defaultPins(): GpioPin[] {
  return GPIO_HEADER_40.map(([pin, name, kind, tegra]) => ({
    pin,
    name,
    kind,
    tegra,
    state:
      kind === "pwr3v3"
        ? "3.3V Rail"
        : kind === "pwr5v"
          ? "5.0V Rail"
          : kind === "gnd"
            ? "Ground (0V)"
            : "Ready (Unclaimed)",
    mode: kind === "pwr3v3" || kind === "pwr5v" ? "PWR" : kind === "gnd" ? "GND" : "FREE",
    status: "ok",
  }));
}

/** The initial demo snapshot (a healthy, idle board). Returns a fresh object each call. */
export function initialDemoStats(): Stats {
  return {
    cpu: 18,
    cores: [24, 16, 21, 14, 19, 15],
    freq: 1510,
    freq_max: 1728,
    gpu_freq: 625,
    oc_events: 0,
    net_rx: 48_000_000,
    net_tx: 12_000_000,
    disk_read: 2_400_000_000,
    disk_write: 900_000_000,
    gpu: 15,
    mem: 42,
    mem_total_mb: 7620,
    swap: 4,
    disk: 54,
    disk_free_gb: 112.4,
    tcpu: 44.5,
    tgpu: 42.1,
    tmax: 45.4,
    temps: { "cpu-thermal": 44.5, "gpu-thermal": 42.1, "tj-thermal": 45.4 },
    pwm: 28,
    rpm: 2150,
    pwr: 8.6,
    rails: { VDD_IN: 8.6, VDD_CPU_GPU_CV: 3.1, VDD_SOC: 2.1 },
    usb: {
      status: "ok",
      connected_count: 2,
      ports: [
        {
          port: 1,
          label: "USB-A #1 (Top-Left)",
          connected: true,
          device: "Logitech USB Receiver",
          speed: "480 Mbps (USB 2.0)",
          status: "ok",
        },
        {
          port: 2,
          label: "USB-A #2 (Bottom-Left)",
          connected: true,
          device: "Intel RealSense D435i",
          speed: "5000 Mbps (USB 3.2)",
          status: "ok",
        },
        {
          port: 3,
          label: "USB-A #3 (Top-Right)",
          connected: false,
          device: "Empty (Ready)",
          speed: "Ready",
          status: "ok",
        },
        {
          port: 4,
          label: "USB-A #4 (Bottom-Right)",
          connected: false,
          device: "Empty (Ready)",
          speed: "Ready",
          status: "ok",
        },
      ],
      errors: [],
    },
    eth: {
      status: "ok",
      iface: "eth0",
      link_up: true,
      operstate: "up",
      speed: 1000,
      duplex: "full",
      ip: "192.168.1.42",
      mac: "48:b0:2d:8e:14:9a",
      rx_errors: 0,
      tx_errors: 0,
      rx_dropped: 0,
      tx_dropped: 0,
      summary: "Link Up · 1000 Mbps (full)",
    },
    dp: {
      status: "ok",
      connector: "DP-1",
      connected: true,
      enabled: true,
      monitor: "DELL U2723QE",
      resolution: "2560x1440",
      modes: ["2560x1440", "1920x1080", "1280x720"],
      errors: [],
      summary: "Connected · DELL U2723QE (2560x1440)",
    },
    gpio: {
      status: "ok",
      total_pins: 40,
      signal_pins: 28,
      power_pins: 12,
      active_count: 0,
      summary: "40 Pins Verified · 0/28 signals active",
      pins: defaultPins(),
    },
    uptime: 16420,
    procs: [
      { name: "trtexec", cpu: "14.2", mem: "12.8" },
      { name: "python3 (app.py)", cpu: "4.8", mem: "3.4" },
      { name: "nvargus-daemon", cpu: "2.3", mem: "2.9" },
      { name: "containerd", cpu: "1.4", mem: "2.1" },
      { name: "systemd-journald", cpu: "0.6", mem: "0.8" },
    ],
    info: {
      model: "NVIDIA Orin Nano Developer Kit",
      l4t: "R36 (release) REVISION: 4.0",
      os: "Ubuntu 22.04.5 LTS",
      kernel: "5.15.148-tegra",
      host: "jetson-orin-nano",
      ip: "192.168.1.42",
    },
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const round = (v: number, digits: number) => Number(v.toFixed(digits));

export interface DemoSource {
  /** Advance the simulation one poll toward the fault profile and return a fresh snapshot. */
  next(fault?: DemoFault): Stats;
  /** Continue the simulation from a real snapshot (e.g. the last live reading). */
  seed(stats: Stats): void;
  /** The current snapshot without advancing. */
  peek(): Stats;
}

export interface DemoSourceOptions {
  /** Random source in [0, 1); injectable for deterministic tests. */
  random?: () => number;
  initial?: Stats;
}

export function createDemoSource(options: DemoSourceOptions = {}): DemoSource {
  const random = options.random ?? Math.random;
  let s: Stats = structuredClone(options.initial ?? initialDemoStats());
  const noise = (amp: number) => (random() - 0.5) * amp;

  function step(fault: DemoFault): void {
    const t = SIM_PROFILES[fault] ?? SIM_PROFILES.normal;
    const prevPwr = s.pwr ?? t.pwr;
    const prevTcpu = s.tcpu ?? t.tcpu;
    const prevTgpu = s.tgpu ?? t.tgpu;

    s.cpu = clamp(lerp(s.cpu, t.cpu, 0.25) + noise(4), 2, 100);
    s.gpu = clamp(lerp(s.gpu ?? t.gpu, t.gpu, 0.25) + noise(5), 0, 100);
    s.mem = clamp(lerp(s.mem, t.mem, 0.22) + noise(1.4), 12, 99);
    s.disk = clamp(lerp(s.disk ?? t.disk, t.disk, 0.25) + noise(0.3), 10, 99);
    s.disk_free_gb = round((100 - s.disk) * 2.4, 1);
    s.tcpu = round(clamp(lerp(prevTcpu, t.tcpu, 0.22) + noise(1.2), 28, 102), 1);
    s.tgpu = round(clamp(lerp(prevTgpu, t.tgpu, 0.22) + noise(1.2), 28, 104), 1);
    s.tmax = round(Math.max(s.tcpu, s.tgpu) + 1.3, 1);
    s.temps = { "cpu-thermal": s.tcpu, "gpu-thermal": s.tgpu, "tj-thermal": s.tmax };
    s.pwm = Math.round(clamp(lerp(s.pwm ?? t.pwm, t.pwm, 0.25) + noise(2), 0, 100));
    s.rpm =
      fault === "fan"
        ? 0
        : Math.round(clamp(lerp(s.rpm ?? t.rpm, t.rpm, 0.25) + noise(65), 0, 6500));
    s.pwr = round(clamp(lerp(prevPwr, t.pwr, 0.24) + noise(0.6), 4.5, 32), 2);
    s.freq = Math.round(clamp(729 + (s.cpu / 100) * 781, 729, 1510));
    s.gpu_freq = Math.round(clamp(306 + ((s.gpu ?? 0) / 100) * 625, 306, 931));
    // counters only grow: a few hundred kB/s of traffic and a little disk activity per poll
    s.net_rx = (s.net_rx ?? 0) + Math.round(random() * 400_000);
    s.net_tx = (s.net_tx ?? 0) + Math.round(random() * 120_000);
    s.disk_read = (s.disk_read ?? 0) + Math.round(random() * 3_000_000);
    s.disk_write = (s.disk_write ?? 0) + Math.round(random() * 1_500_000);
    s.swap = Math.round(s.mem > 82 ? clamp((s.mem - 76) * 3.2, 4, 94) : 4 + random() * 2);
    s.uptime += 1;

    const cpu = s.cpu;
    s.cores = s.cores.map((c, idx) => {
      const bias = ((idx % 3) - 1) * 8;
      return Math.round(clamp(lerp(c, cpu + bias, 0.35) + noise(11), 1, 100));
    });

    const gpu = s.gpu;
    s.rails = {
      VDD_IN: s.pwr,
      VDD_CPU_GPU_CV: round(s.pwr * (0.28 + (gpu / 100) * 0.24), 2),
      VDD_SOC: round(s.pwr * 0.22, 2),
    };

    const pct = (v: number) => v.toFixed(1);
    s.procs = [
      {
        name: fault === "ai" || fault === "hot" ? "tensorrt-llm" : "trtexec",
        cpu: pct(cpu * 0.54),
        mem: pct(s.mem * 0.42),
      },
      {
        name: fault === "mem" ? "ros2-slam-node" : "deepstream-app",
        cpu: pct(cpu * 0.24),
        mem: pct(s.mem * 0.31),
      },
      { name: "nvargus-daemon", cpu: pct(2.2 + random() * 1.4), mem: "4.2" },
      { name: "python3 (app.py)", cpu: pct(1.7 + random() * 0.8), mem: "2.8" },
      { name: "dockerd", cpu: pct(0.9 + random() * 0.5), mem: "2.1" },
    ];
  }

  return {
    next(fault = "normal") {
      step(fault);
      return structuredClone(s);
    },
    seed(stats) {
      s = structuredClone(stats);
    },
    peek() {
      return structuredClone(s);
    },
  };
}
