import { useDeviceDetails, usePowerStatus, useServiceScan } from "../../app/devices";
import { useIsLive, useTelemetry } from "../../app/telemetry";
import { useToast } from "../../app/toast";
import { clamp, has, num, pct, uptime } from "../../lib/format";
import { l4tVersion, releaseName } from "../../lib/jetpack";

type Row = [label: string, value: string];

export function DeviceTab() {
  const { stats: s } = useTelemetry();
  const { data: power } = usePowerStatus();
  const live = useIsLive();
  const { data: details } = useDeviceDetails();
  const { data: scan } = useServiceScan();
  const toast = useToast();
  if (!s) return <p className="empty-note">Waiting for telemetry…</p>;

  const ip = s.eth?.ip && s.eth.ip !== "unassigned" ? s.eth.ip : s.info.ip || "n/a";
  const liveOnly = live ? "Reading…" : "Needs the live board";
  const isJetson = /jetson|nvidia|orin/i.test(s.info.model ?? "");
  const mode = power?.available ? power.mode_name : "n/a";
  // The installed JetPack package is exact; the table in lib/jetpack.ts is the fallback.
  const jetpack = details?.software.jetpack;
  const l4t = l4tVersion(s.info.l4t);
  const release = jetpack && l4t ? `JetPack ${jetpack} · L4T ${l4t}` : releaseName(s.info.l4t);

  const device: Row[] = [
    ["Model", s.info.model || "n/a"],
    ["Host name", s.info.host || "n/a"],
    ["Serial number", details ? (details.serial ?? "n/a") : liveOnly],
    ["JetPack / L4T", release ?? "n/a"],
    ["Power mode", mode],
    ["OS", s.info.os || "n/a"],
    ["Kernel", s.info.kernel || "n/a"],
    ["Uptime", uptime(s.uptime || 0)],
    ["CPU clock", has(s.freq) ? `${s.freq} MHz` : "n/a"],
    ["Memory", `${(s.mem_total_mb / 1024).toFixed(1)} GB · ${pct(s.mem)} used`],
    ["Swap used", pct(s.swap)],
    [
      "Storage",
      has(s.disk)
        ? `${pct(s.disk)} used${has(s.disk_free_gb) ? ` · ${s.disk_free_gb} GB free` : ""}`
        : "n/a",
    ],
  ];

  const usbDevices = (s.usb?.ports ?? []).filter((p) => p.connected).map((p) => p.device);
  const connections: Row[] = [
    [
      "USB ports",
      `${s.usb?.connected_count ?? 0} of 4 in use${usbDevices.length ? `: ${usbDevices.join(", ")}` : ""}`,
    ],
    [
      "DisplayPort",
      s.dp?.connected ? `${s.dp.monitor || "Display"} · ${s.dp.resolution || "n/a"}` : "No display",
    ],
    ["40-pin header", `${s.gpio?.active_count ?? 0} of ${s.gpio?.signal_pins ?? 28} pins active`],
  ];

  const sw = details?.software;
  const software: Row[] = [
    ["JetPack", sw ? (sw.jetpack ?? "n/a") : liveOnly],
    ["Jetson Linux (L4T)", l4t ?? "n/a"],
    ["CUDA", sw ? (sw.cuda ?? "n/a") : liveOnly],
    ["TensorRT", sw ? (sw.tensorrt ?? "n/a") : liveOnly],
    ["cuDNN", sw ? (sw.cudnn ?? "n/a") : liveOnly],
  ];

  const storage: Row[] = details
    ? details.storage.map((d) => [
        `${d.bus} · ${d.name}`,
        `${d.model ?? "Unknown model"}${d.size_gb ? ` · ${d.size_gb} GB` : ""}`,
      ])
    : [["Storage devices", liveOnly]];
  if (details && !storage.length) storage.push(["Storage devices", "None found"]);

  const network: Row[] = details
    ? details.network.map((n) => [
        `${n.kind} · ${n.name}`,
        [
          n.state === "up" ? "Up" : n.state === "down" ? "No link" : n.state,
          n.ssid ? `${n.ssid}${n.signal !== null ? ` (${n.signal}% signal)` : ""}` : null,
          n.speed ? `${n.speed} Mbps` : null,
          n.ip,
          n.mac,
        ]
          .filter(Boolean)
          .join(" · "),
      ])
    : [["Network", liveOnly]];
  if (details && !network.length) network.push(["Network", "No interfaces found"]);
  if (details) {
    const bt = details.bluetooth;
    network.push(["Bluetooth", !bt.present ? "No controller" : bt.powered ? "On" : "Off"]);
  }

  const cameras: Row[] = details
    ? details.cameras.map((c) => [c.device, c.name])
    : [["Cameras", liveOnly]];
  if (details && !cameras.length) cameras.push(["Cameras", "None detected"]);

  const failedUnits = scan?.failed ?? [];
  const errorLines = scan?.errors ?? [];
  const health: Row[] = scan
    ? [
        ["Failed services", failedUnits.length ? failedUnits.join(", ") : "None"],
        ["Recent errors", errorLines.length ? `${errorLines.length} since boot` : "None"],
      ]
    : [["Services", liveOnly]];

  const procs = (s.procs ?? []).slice(0, 8);

  const copy = async () => {
    const text = [...device, ...software, ...storage, ...network, ...cameras, ...connections]
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast("Device details copied");
    } catch {
      toast("Could not copy. Select the text instead.");
    }
  };

  return (
    <div className="tabpanel">
      <section className="device-hero">
        <div>
          <h2 className="device-name">{isJetson ? s.info.model : "Jetson Orin Nano"}</h2>
          <p className="device-sub">
            {s.info.host || "Unnamed device"} · up {uptime(s.uptime || 0)}
          </p>
        </div>
        <div className="device-chips">
          {[release, mode !== "n/a" ? mode : null, ip !== "n/a" ? ip : null].map((c) =>
            c ? (
              <span className="chip" key={c}>
                {c}
              </span>
            ) : null,
          )}
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
          Copy details
        </button>
      </section>

      <div className="card-grid card-grid-flush">
        <KeyValueCard title="Device information" rows={device} />
        <KeyValueCard title="Software" rows={software} />
        <KeyValueCard title="Storage devices" rows={storage} />
        <KeyValueCard title="Network" rows={network} />
        <KeyValueCard title="Cameras" rows={cameras} />
        <KeyValueCard title="Ports" rows={connections} />
        <section className="card">
          <div className="card-head">
            <h2>Services and logs</h2>
            <span className="card-meta">This boot</span>
          </div>
          <dl className="kv">
            {health.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd
                  className={failedUnits.length && k === "Failed services" ? "is-bad" : undefined}
                >
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          {errorLines.length ? (
            <pre className="log-lines" aria-label="Latest error lines">
              {errorLines.join("\n")}
            </pre>
          ) : null}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Busiest processes</h2>
            <span className="card-meta">CPU · memory</span>
          </div>
          {procs.length ? (
            <ul className="proc-list">
              {procs.map((p, i) => {
                const cpu = clamp(num(p.cpu), 0, 100);
                const tone = cpu >= 70 ? "bad" : cpu >= 35 ? "warn" : "ok";
                return (
                  <li key={`${p.name}-${i}`}>
                    <div className="proc-top">
                      <span className="proc-name">{p.name}</span>
                      <span className="mono">
                        {p.cpu}% CPU · {p.mem}% mem
                      </span>
                    </div>
                    <div className="bar" aria-hidden="true">
                      <span className={`bar-fill tone-${tone}`} style={{ width: `${cpu}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="empty-note">
              The busiest programs appear here when the board reports them.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function KeyValueCard({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
      </div>
      <dl className="kv">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd
              className={
                v === "n/a" || v === "Reading…" || v === "Needs the live board"
                  ? "is-na"
                  : undefined
              }
            >
              {v}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
