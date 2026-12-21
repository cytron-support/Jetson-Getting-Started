/** Settings > Performance: how hard the Jetson may be pushed, and when it must stop. */
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { postClocks, postFan, postPower, postSettings } from "../../api/client";
import type { PowerMode, SavedSettings, StressLimitKey } from "../../api/types";
import { useAdminAction } from "../../app/adminAction";
import {
  POWER_KEY,
  SETTINGS_KEY,
  STRESS_KEY,
  useAdminStatus,
  usePowerStatus,
  useSavedSettings,
} from "../../app/devices";
import { useIsLive, useTelemetry } from "../../app/telemetry";
import { errorText, useControl } from "../../app/token";
import { useToast } from "../../app/toast";
import { Dialog } from "../../components/Dialog";
import { Section } from "../../components/Page";
import { Switch } from "../../components/Switch";
import { HelperBanner } from "./HelperBanner";

const LIMITS: { key: StressLimitKey; label: string; unit: string; hint: string }[] = [
  {
    key: "max_temp",
    label: "Stop at temperature",
    unit: "°C",
    hint: "The test stops, and a new one will not start, at this temperature.",
  },
  {
    key: "max_seconds",
    label: "Longest run",
    unit: "seconds",
    hint: "The most time one test may ask for.",
  },
  {
    key: "cooldown_seconds",
    label: "Rest between runs",
    unit: "seconds",
    hint: "How long to wait before the next test can start.",
  },
  {
    key: "max_oc_events",
    label: "Stop after over-current events",
    unit: "events",
    hint: "Over-current means the power supply is too weak. The test stops after this many new events.",
  },
];

function parse(text: string, b: SavedSettings["bounds"][StressLimitKey]): number | null {
  if (!text.trim()) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < b.min || n > b.max) return null;
  if (b.int && !Number.isInteger(n)) return null;
  return n;
}

function StressLimits({ saved }: { saved: SavedSettings }) {
  const queryClient = useQueryClient();
  const control = useControl();
  const toast = useToast();
  // Only what the person has typed; everything else shows the saved value.
  const [draft, setDraft] = useState<Partial<Record<StressLimitKey, string>>>({});
  const [busy, setBusy] = useState(false);

  const text = (k: StressLimitKey) => draft[k] ?? String(saved.stress[k]);
  const changed = LIMITS.filter(
    (l) => draft[l.key] !== undefined && draft[l.key] !== String(saved.stress[l.key]),
  );
  const invalid = LIMITS.filter((l) => parse(text(l.key), saved.bounds[l.key]) === null);
  const atDefaults = LIMITS.every((l) => saved.stress[l.key] === saved.env_defaults[l.key]);

  const apply = async (patch: Partial<Record<StressLimitKey, number | null>>, done: string) => {
    setBusy(true);
    try {
      const next = await control(() => postSettings({ stress: patch }));
      queryClient.setQueryData(SETTINGS_KEY, next);
      void queryClient.invalidateQueries({ queryKey: STRESS_KEY });
      setDraft({});
      toast(done);
    } catch (err) {
      toast(`Stress limits: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const patch: Partial<Record<StressLimitKey, number | null>> = {};
    for (const l of changed) patch[l.key] = parse(text(l.key), saved.bounds[l.key]);
    void apply(patch, "Stress limits saved");
  };

  const reset = () =>
    void apply(
      { max_temp: null, max_seconds: null, cooldown_seconds: null, max_oc_events: null },
      "Stress limits back to their defaults",
    );

  const hot = (parse(text("max_temp"), saved.bounds.max_temp) ?? 0) > 85;

  return (
    <form onSubmit={save}>
      <div className="limit-grid">
        {LIMITS.map((l) => {
          const b = saved.bounds[l.key];
          const bad = invalid.includes(l);
          return (
            <label className="field" key={l.key}>
              {l.label}
              <span className="field-unit">
                <input
                  type="number"
                  inputMode={b.int ? "numeric" : "decimal"}
                  min={b.min}
                  max={b.max}
                  step={b.int ? 1 : 0.5}
                  value={text(l.key)}
                  aria-invalid={bad || undefined}
                  disabled={busy}
                  onChange={(e) => setDraft({ ...draft, [l.key]: e.target.value })}
                />
                <span>{l.unit}</span>
              </span>
              <span className={`note${bad ? " text-bad" : ""}`}>
                {bad ? `Enter ${b.min} to ${b.max}.` : l.hint}
              </span>
            </label>
          );
        })}
      </div>
      {hot ? (
        <p className="note text-warn">
          The Orin Nano slows itself down well before 85 °C. A limit this high leaves little margin.
        </p>
      ) : null}
      <div className="form-actions">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || !changed.length || !!invalid.length}
        >
          {busy ? "Saving…" : "Save limits"}
        </button>
        <button type="button" className="btn-text" onClick={reset} disabled={busy || atDefaults}>
          Back to defaults
        </button>
      </div>
    </form>
  );
}

const MODE_NOTE: Record<string, string> = {
  "7W": "Lowest power. Fewer CPU cores. For small supplies and light work.",
  "15W": "Balanced. Runs cooler and quieter.",
  "25W": "The default. Full speed for most jobs.",
  MAXN_SUPER: "Highest clocks. Needs a strong power supply and good cooling.",
};

function PowerModes() {
  const live = useIsLive();
  const { data } = usePowerStatus();
  const queryClient = useQueryClient();
  const { busy, run } = useAdminAction();
  const [want, setWant] = useState<PowerMode | null>(null);

  if (!live) return <p className="empty-note">Connect to the Jetson to change the power mode.</p>;
  if (!data) return <p className="empty-note">Loading…</p>;
  if (!data.available || !data.modes.length)
    return <p className="empty-note">nvpmodel is not available on this system.</p>;

  const confirm = async () => {
    if (!want) return;
    const mode = want;
    const ok = await run(
      "power",
      "Power mode",
      async () => queryClient.setQueryData(POWER_KEY, await postPower({ mode_id: mode.id })),
      `Power mode: ${mode.name}`,
    );
    if (ok) setWant(null);
  };

  return (
    <>
      <fieldset className="choice-list mode-list" disabled={!data.can_change || busy === "power"}>
        <legend className="visually-hidden">Power mode</legend>
        {data.modes.map((m) => (
          <label className="choice" key={m.id}>
            <input
              type="radio"
              name="power-mode"
              checked={m.id === data.mode_id}
              onChange={() => setWant(m)}
            />
            <span>
              <b>{m.name}</b>
              {m.id === data.mode_id ? <span className="mono"> · in use</span> : null}
              <span className="note">{MODE_NOTE[m.name] ?? ""}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {!data.can_change ? (
        <p className="note">
          To switch modes from here, run <code>sudo deploy/install.sh --admin</code> once on the
          Jetson.
        </p>
      ) : null}
      <Dialog
        open={want !== null}
        title="Change power mode?"
        onClose={() => busy !== "power" && setWant(null)}
        actions={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setWant(null)}
              disabled={busy === "power"}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void confirm()}
              disabled={busy === "power"}
            >
              {busy === "power" ? "Switching…" : `Switch to ${want?.name ?? ""}`}
            </button>
          </>
        }
      >
        <p>
          Switch to <b>{want?.name}</b>?
        </p>
        <p className="note">
          {want?.name.startsWith("MAXN")
            ? "This raises CPU and GPU clocks and power draw, and can make over-current throttling and heat worse. It is refused while a stress test runs."
            : "The CPU and GPU limits change straight away. A running job may slow down."}
        </p>
      </Dialog>
    </>
  );
}

function ClocksAndFan() {
  const live = useIsLive();
  const { data } = useAdminStatus();
  const { stats } = useTelemetry();
  const { busy, run } = useAdminAction();

  if (!live || !data) return null;
  const { clocks, fan } = data;
  const canChange = data.helper;

  return (
    <>
      <Section
        level={3}
        title="Maximum clocks"
        description={
          <>
            <p>
              Holds the CPU and GPU at their highest clock for the current power mode (the same as{" "}
              <code>jetson_clocks</code>). Faster response, more heat and power. Turning it off puts
              the clocks back as they were. It does not survive a reboot.
            </p>
            {clocks.cpu_max_mhz ? (
              <p className="note">
                CPU range now: {clocks.cpu_min_mhz} to {clocks.cpu_max_mhz} MHz
              </p>
            ) : null}
          </>
        }
        control={
          <Switch
            label="Maximum clocks"
            checked={clocks.on}
            disabled={!clocks.available || !canChange}
            busy={busy === "clocks"}
            onChange={(on) =>
              void run(
                "clocks",
                "Maximum clocks",
                () => postClocks(on),
                on ? "Maximum clocks on" : "Clocks restored",
              )
            }
          />
        }
      />
      <Section
        level={3}
        title="Fan profile"
        description={
          <>
            <p>
              Quiet lets the board run warmer before the fan speeds up. Cool spins up sooner to keep
              temperatures down.
              {stats && stats.rpm !== null
                ? ` Now: ${stats.rpm} rpm${stats.pwm !== null ? ` at ${Math.round(stats.pwm)}%` : ""}.`
                : ""}
            </p>
            {!fan.available ? (
              <p className="note">No fan profiles were found on this board.</p>
            ) : null}
            {fan.available && fan.service !== "active" ? (
              <p className="note text-warn">The fan service (nvfancontrol) is {fan.service}.</p>
            ) : null}
          </>
        }
        control={
          fan.available ? (
            <label className="field">
              <span className="visually-hidden">Fan profile</span>
              <select
                value={fan.current ?? ""}
                disabled={!canChange || busy === "fan"}
                onChange={(e) =>
                  void run(
                    "fan",
                    "Fan profile",
                    () => postFan(e.target.value),
                    `Fan profile: ${e.target.value}`,
                  )
                }
              >
                {fan.profiles.map((p) => (
                  <option key={p} value={p}>
                    {p.charAt(0).toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          ) : null
        }
      />
    </>
  );
}

export function PerformanceTab() {
  const live = useIsLive();
  const saved = useSavedSettings();

  return (
    <div className="tabpanel">
      <HelperBanner />
      <Section
        level={3}
        title="Power mode"
        description={
          <p>
            How much power the whole board may use. Higher modes are faster and hotter. The quick
            switch on the System page uses the same setting.
          </p>
        }
      >
        <PowerModes />
      </Section>
      <ClocksAndFan />
      <Section
        level={3}
        title="Stress test limits"
        description={
          <p>
            The test always stops by itself. These limits decide when. They apply to every browser
            that uses this Jetson, and survive a restart.
          </p>
        }
      >
        {!live ? (
          <p className="empty-note">Connect to the Jetson to change these limits.</p>
        ) : saved.isPending ? (
          <p className="empty-note">Loading…</p>
        ) : saved.isError ? (
          <p className="empty-note text-warn">Could not load the saved limits.</p>
        ) : (
          <StressLimits saved={saved.data} />
        )}
      </Section>
    </div>
  );
}
