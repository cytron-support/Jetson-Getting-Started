/** Live detail for the selected part, inside the parts panel. */
import type { GpioPinKind, PcbReport, Stats } from "../../api/types";
import { clamp, deg, f0, has, pct } from "../../lib/format";
import { LEVEL_TONE, statusLevel, type Subsystem } from "../../lib/health";

function Chips({ items }: { items: [string, string][] }) {
  return (
    <dl className="chips">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className="mono">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Bar({ label, value }: { label: string; value: number | null | undefined }) {
  const v = has(value) ? clamp(Math.round(value), 0, 100) : null;
  const tone = v === null ? "ok" : v >= 85 ? "bad" : v >= 60 ? "warn" : "ok";
  return (
    <div className="ibar">
      <div className="ibar-label">
        <span>{label}</span>
        <span className="mono">{v === null ? "n/a" : `${v}%`}</span>
      </div>
      <div className="bar" aria-hidden="true">
        <span className={`bar-fill tone-${tone}`} style={{ width: `${v ?? 0}%` }} />
      </div>
    </div>
  );
}

const PIN_KIND_LABEL: Partial<Record<GpioPinKind, string>> = {
  pwr3v3: "3.3 V",
  pwr5v: "5 V",
  gnd: "GND",
  i2c: "I2C",
  spi: "SPI",
  uart: "UART",
  gpio: "GPIO / PWM",
};

interface InspectorProps {
  part: Subsystem;
  stats: Stats;
  pcb: PcbReport | null;
  diagnosing: boolean;
  onRunDiagnosis(): void;
}

export function Inspector({ part, stats: s, pcb, diagnosing, onRunDiagnosis }: InspectorProps) {
  switch (part) {
    case "soc": {
      const cores = (s.cores?.length ? s.cores : [0, 0, 0, 0, 0, 0]).slice(0, 12);
      return (
        <div className="core-grid">
          {cores.map((v, i) => (
            <Bar key={i} label={`Core ${i + 1}`} value={v} />
          ))}
          <Bar label="Ampere GPU" value={s.gpu} />
        </div>
      );
    }
    case "ram":
      return (
        <Chips
          items={[
            ["Used", pct(s.mem)],
            ["Total", `${(s.mem_total_mb / 1024).toFixed(1)} GB`],
            ["Swap", pct(s.swap)],
          ]}
        />
      );
    case "fan":
      return (
        <Chips
          items={[
            ["Speed", has(s.rpm) ? `${f0(s.rpm)} RPM` : "n/a"],
            ["Duty", pct(s.pwm)],
            ["CPU", deg(s.tcpu)],
            ["GPU", deg(s.tgpu)],
          ]}
        />
      );
    case "ssd":
      return (
        <Chips
          items={[
            ["Used", pct(s.disk)],
            ["Free", has(s.disk_free_gb) ? `${s.disk_free_gb} GB` : "n/a"],
          ]}
        />
      );
    case "psu": {
      const rails = Object.keys(s.rails ?? {}).length ? s.rails : { VDD_IN: s.pwr ?? NaN };
      return (
        <Chips
          items={Object.entries(rails).map(([k, v]) => [k, has(v) ? `${v.toFixed(2)} W` : "n/a"])}
        />
      );
    }
    case "usb":
      return (
        <ul className="usb-grid">
          {(s.usb?.ports ?? []).map((p) => (
            <li key={p.port} className={p.connected ? "is-on" : undefined}>
              <div className="usb-top">
                <span>Port {p.port}</span>
                <span>{p.connected ? "In use" : "Free"}</span>
              </div>
              <div className="usb-dev" title={p.device}>
                {p.device}
              </div>
              <div className="usb-speed mono">{p.speed}</div>
            </li>
          ))}
        </ul>
      );
    case "eth": {
      const e = s.eth;
      return (
        <Chips
          items={[
            ["Interface", e?.iface || "n/a"],
            ["Link", e?.link_up ? `${e.speed ?? 1000} Mbps ${e.duplex || ""}`.trim() : "Down"],
            ["IPv4", e?.ip || "n/a"],
            ["RX / TX errors", `${e?.rx_errors ?? 0} / ${e?.tx_errors ?? 0}`],
            ["Dropped", String((e?.rx_dropped ?? 0) + (e?.tx_dropped ?? 0))],
          ]}
        />
      );
    }
    case "dp": {
      const d = s.dp;
      return (
        <>
          <Chips
            items={[
              ["Connector", d?.connector || "n/a"],
              ["Monitor", d?.monitor || "None"],
              ["Mode", d?.resolution || "Off"],
            ]}
          />
          {d?.modes?.length ? (
            <p className="note">Supported: {d.modes.slice(0, 4).join(", ")}</p>
          ) : null}
        </>
      );
    }
    case "gpio": {
      const pins = s.gpio?.pins ?? [];
      return (
        <>
          <ul className="gpio-legend" aria-label="Pin types">
            {Object.entries(PIN_KIND_LABEL).map(([k, label]) => (
              <li key={k}>
                <i className={`pin-kind-${k}`} aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
          <ol className="gpio-grid">
            {pins.map((p) => (
              <li
                key={p.pin}
                className={`pin-kind-${p.kind}${p.mode === "ACTIVE" ? " is-active" : ""}`}
                title={`Pin ${p.pin}: ${p.name} (${p.tegra}) · ${p.state}`}
              >
                <span className="mono pin-num">{p.pin}</span>
                <span className="pin-name">{p.name}</span>
              </li>
            ))}
          </ol>
        </>
      );
    }
    case "pcb":
      if (!pcb) {
        return (
          <div className="inspector-action">
            <p className="note">The carrier board has not been checked yet.</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onRunDiagnosis}
              disabled={diagnosing}
            >
              {diagnosing ? "Checking…" : "Run diagnosis"}
            </button>
          </div>
        );
      }
      return (
        <ul className="pcb-checks">
          {pcb.checks.map((c, i) => (
            <li key={`${c.id}-${i}`} className={`tone-${LEVEL_TONE[statusLevel(c.status)]}`}>
              <span className="pcb-dot" aria-hidden="true" />
              <span className="pcb-name">{c.name}</span>
              <span className="pcb-detail">{c.detail}</span>
            </li>
          ))}
        </ul>
      );
  }
}
