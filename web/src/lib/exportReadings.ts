/** The recent readings as a CSV file a person can open in a spreadsheet. */
import type { Sample } from "../app/telemetry";

const COLUMNS: [header: string, key: keyof Sample][] = [
  ["CPU temp (C)", "tcpu"],
  ["GPU temp (C)", "tgpu"],
  ["Fan duty (%)", "pwm"],
  ["Fan speed (RPM)", "rpm"],
  ["CPU load (%)", "cpu"],
  ["GPU load (%)", "gpu"],
  ["GPU clock (MHz)", "gfreq"],
  ["Memory used (%)", "mem"],
  ["Board power (W)", "pwr"],
  ["Network received (bytes)", "rx"],
  ["Network sent (bytes)", "tx"],
  ["Disk read (bytes)", "dr"],
  ["Disk written (bytes)", "dw"],
];

export function readingsToCsv(history: readonly Sample[]): string {
  const rows = history.map((s) =>
    [new Date(s.t).toISOString(), ...COLUMNS.map(([, k]) => s[k] ?? "")].join(","),
  );
  return [["Time (UTC)", ...COLUMNS.map(([h]) => h)].join(","), ...rows].join("\n") + "\n";
}

export function downloadReadings(history: readonly Sample[]): void {
  const url = URL.createObjectURL(new Blob([readingsToCsv(history)], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `jetson-readings-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
