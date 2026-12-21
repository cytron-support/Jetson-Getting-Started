/** The four board controls on System > Performance. Each asks before doing anything risky. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { getRam, postCamera, postPower, postRam, postStress } from "../../api/client";
import type { StressMode } from "../../api/types";
import {
  CAMERA_KEY,
  POWER_KEY,
  STRESS_KEY,
  useCameraStatus,
  usePowerStatus,
  useStressStatus,
} from "../../app/devices";
import { useOpenRequest } from "../../app/openRequest";
import { useIsLive } from "../../app/telemetry";
import { errorText, useControl } from "../../app/token";
import { useToast } from "../../app/toast";
import { Dialog } from "../../components/Dialog";
import { Section } from "../../components/Page";
import { Switch } from "../../components/Switch";
import { clock } from "../../lib/format";

const DEMO_NOTE = "Needs the live board. Readings are simulated right now.";

/* ------------------------------------------------------------------ power -- */

export function PowerControl() {
  const live = useIsLive();
  const { data } = usePowerStatus();
  const queryClient = useQueryClient();
  const control = useControl();
  const toast = useToast();
  const [want, setWant] = useState<"maxn" | "normal" | null>(null);
  const [busy, setBusy] = useState(false);
  useOpenRequest(
    (s) => s.open === "power-normal",
    () => {
      if (data?.maxn) setWant("normal");
      else toast(`The board is already in ${data?.normal_name ?? "25W"} mode.`);
    },
  );

  const confirm = async () => {
    if (!want) return;
    setBusy(true);
    try {
      const st = await control(() => postPower({ mode: want }));
      queryClient.setQueryData(POWER_KEY, st);
      toast(`Power mode: ${st.mode_name}`);
    } catch (err) {
      toast(`Power mode: ${errorText(err)}`);
    } finally {
      setBusy(false);
      setWant(null);
    }
  };

  const available = live && data?.available;
  const description = !live
    ? DEMO_NOTE
    : data && !data.available
      ? "nvpmodel is not available on this system."
      : `Switches between MAXN_SUPER and the default ${data?.normal_name ?? "25W"} mode. Asks before switching. Needs the Settings helper (sudo deploy/install.sh --admin).`;

  return (
    <Section
      title="Max performance"
      description={
        <>
          <p>{description}</p>
          {data?.available ? <p className="note">Current mode: {data.mode_name}</p> : null}
        </>
      }
      control={
        <Switch
          label="Maximum performance mode"
          checked={!!data?.maxn}
          disabled={!available}
          busy={busy}
          onChange={(on) => setWant(on ? "maxn" : "normal")}
        />
      }
    >
      <Dialog
        open={want !== null}
        title="Change power mode?"
        onClose={() => !busy && setWant(null)}
        actions={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setWant(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={confirm} disabled={busy}>
              {busy
                ? "Switching…"
                : want === "maxn"
                  ? "Switch to MAXN_SUPER"
                  : `Switch to ${data?.normal_name ?? "25W"}`}
            </button>
          </>
        }
      >
        {want === "maxn" ? (
          <>
            <p>
              Switch to <b>MAXN_SUPER</b>?
            </p>
            <p className="note">
              This raises CPU and GPU clocks and power draw, and can make over-current throttling
              and heat worse. It is refused while a stress test runs.
            </p>
          </>
        ) : (
          <>
            <p>
              Switch back to the normal <b>{data?.normal_name ?? "25W"}</b> mode?
            </p>
            <p className="note">Lower clocks and power draw. The change applies straight away.</p>
          </>
        )}
      </Dialog>
    </Section>
  );
}

/* ----------------------------------------------------------------- stress -- */

const DURATIONS = [
  { s: 60, label: "1 min" },
  { s: 120, label: "2 min" },
  { s: 300, label: "5 min" },
  { s: 600, label: "10 min" },
];
const MODES: { id: StressMode; label: string }[] = [
  { id: "both", label: "CPU + GPU" },
  { id: "cpu", label: "CPU" },
  { id: "gpu", label: "GPU" },
];

export function StressControl() {
  const live = useIsLive();
  const { data } = useStressStatus();
  const queryClient = useQueryClient();
  const control = useControl();
  const toast = useToast();
  const [mode, setMode] = useState<StressMode>("both");
  const [seconds, setSeconds] = useState(120);
  const [busy, setBusy] = useState(false);
  const [askStop, setAskStop] = useState(false);
  const active = !!data?.active;
  useOpenRequest(
    (s) => s.open === "stress",
    () => {
      if (active) setAskStop(true);
      else toast("No stress test is running.");
    },
  );

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      const st = await control(() =>
        postStress(on ? { action: "start", mode, seconds } : { action: "stop" }),
      );
      queryClient.setQueryData(STRESS_KEY, st);
      const label = MODES.find((m) => m.id === mode)?.label;
      toast(
        on
          ? `Stress test on · ${label} · stops after ${clock(st.remaining)} or at ${st.max_temp} °C`
          : "Stress test off",
      );
    } catch (err) {
      toast(`Stress test: ${errorText(err)}`);
      void queryClient.invalidateQueries({ queryKey: STRESS_KEY });
    } finally {
      setBusy(false);
    }
  };

  const gpuMissing = data && !data.gpu_available;

  return (
    <Section
      title="Stress test"
      description={
        <>
          <p>
            {live
              ? "Loads the CPU, the GPU or both. Stops by itself at the time limit, the temperature cut-off or repeated over-current events, then enforces a cooldown."
              : DEMO_NOTE}
          </p>
          {live ? (
            <p className="note">
              <Link to="/settings/performance">Change the limits in Settings</Link>
            </p>
          ) : null}
          {gpuMissing ? (
            <p className="note">GPU load needs the CUDA toolkit (nvcc), which was not found.</p>
          ) : null}
        </>
      }
      control={
        <Switch
          label="Stress test"
          tone="danger"
          checked={active}
          disabled={!live}
          busy={busy}
          hint={active && data ? clock(data.remaining) : undefined}
          onChange={toggle}
        />
      }
    >
      <div className="row-fields">
        <label className="field">
          Load
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as StressMode)}
            disabled={active || !live}
          >
            {MODES.map((m) => (
              <option key={m.id} value={m.id} disabled={m.id !== "cpu" && !!gpuMissing}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Duration
          <select
            value={seconds}
            onChange={(e) => setSeconds(Number(e.target.value))}
            disabled={active || !live}
          >
            {DURATIONS.map((d) => (
              <option key={d.s} value={d.s}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Dialog
        open={askStop}
        title="Stop the stress test?"
        onClose={() => setAskStop(false)}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setAskStop(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setAskStop(false);
                void toggle(false);
              }}
            >
              Stop it
            </button>
          </>
        }
      >
        <p>The CPU and GPU load stops at once and the cooldown starts.</p>
      </Dialog>
    </Section>
  );
}

/* ------------------------------------------------------------------- RAM -- */

function RamDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const control = useControl();
  const toast = useToast();
  const { data, error, isPending } = useQuery({
    queryKey: ["ram"],
    queryFn: ({ signal }) => getRam({ signal }),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
  });
  // null means "use the defaults from the server" until the user changes something
  const [models, setModels] = useState<boolean | null>(null);
  const [tasks, setTasks] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setModels(null);
    setTasks(null);
    onClose();
  };

  const wantModels = models ?? (!!data?.models.length && data.models_default);
  const wantTasks = tasks ?? new Set((data?.tasks ?? []).filter((t) => t.default).map((t) => t.id));
  const nothing = !!data && !data.models.length && !data.tasks.length;
  const anySelected = (wantModels && !!data?.models.length) || wantTasks.size > 0;

  const confirm = async () => {
    setBusy(true);
    try {
      const r = await control(() =>
        postRam({ action: "clear", models: wantModels, tasks: [...wantTasks] }),
      );
      toast(
        `Memory ${r.before_pct}% to ${r.after_pct}%${r.errors.length ? ` · ${r.errors[0]}` : ""}`,
      );
      close();
    } catch (err) {
      toast(`Free memory: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const modelMb = data?.models.reduce((a, m) => a + m.size_mb, 0) ?? 0;

  return (
    <Dialog
      open={open}
      title="Free memory?"
      onClose={() => !busy && close()}
      actions={
        <>
          <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>
            Cancel
          </button>
          {data && !nothing ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={confirm}
              disabled={busy || !anySelected}
            >
              {busy ? "Freeing…" : "Free selected"}
            </button>
          ) : null}
        </>
      }
    >
      {isPending ? <p>Checking memory…</p> : null}
      {error ? <p className="text-bad">Could not read memory status: {errorText(error)}</p> : null}
      {data ? (
        <>
          <p>
            Memory used: <b>{data.used_pct}%</b> of {data.total_mb} MB · swap {data.swap_pct}%
          </p>
          {nothing ? (
            <>
              <p>No AI models or optional tasks are using memory. Nothing to free.</p>
              {!data.ollama_reachable ? <p className="note">Ollama is not reachable.</p> : null}
            </>
          ) : (
            <fieldset className="choice-list">
              <legend>Choose what to free</legend>
              {data.models.length ? (
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={wantModels}
                    onChange={(e) => setModels(e.target.checked)}
                  />
                  <span>
                    <b>Unload AI models</b> <span className="mono">~{modelMb} MB</span>
                    <span className="note">
                      {data.models.map((m) => m.name).join(", ")}. The next AI reply is slower while
                      the model reloads.
                    </span>
                  </span>
                </label>
              ) : null}
              {data.tasks.map((t) => (
                <label className="choice" key={t.id}>
                  <input
                    type="checkbox"
                    checked={wantTasks.has(t.id)}
                    onChange={(e) => {
                      const next = new Set(wantTasks);
                      if (e.target.checked) next.add(t.id);
                      else next.delete(t.id);
                      setTasks(next);
                    }}
                  />
                  <span>
                    <b>Stop {t.label}</b> <span className="mono">~{t.rss_mb} MB</span>
                    <span className="note">{t.note}</span>
                  </span>
                </label>
              ))}
              <p className="note">
                Only these items can be stopped. System services, this dashboard, the desktop and
                your editor are never touched.
              </p>
            </fieldset>
          )}
        </>
      ) : null}
    </Dialog>
  );
}

export function RamControl() {
  const live = useIsLive();
  const [open, setOpen] = useState(false);
  useOpenRequest(
    (s) => s.open === "free-memory",
    () => live && setOpen(true),
  );
  return (
    <Section
      title="Free memory"
      description={
        <p>
          {live
            ? "Unloads AI models held by Ollama and stops optional tasks you choose, such as camera AI detection. Asks before stopping anything."
            : DEMO_NOTE}{" "}
          {live ? <Link to="/settings/memory">Choose the defaults in Settings</Link> : null}
        </p>
      }
      control={
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setOpen(true)}
          disabled={!live}
        >
          Free memory
        </button>
      }
    >
      {open ? <RamDialog open onClose={() => setOpen(false)} /> : null}
    </Section>
  );
}

/* ---------------------------------------------------------------- camera -- */

export function CameraControl() {
  const live = useIsLive();
  const { data } = useCameraStatus();
  const queryClient = useQueryClient();
  const control = useControl();
  const toast = useToast();
  const [busy, setBusy] = useState<"start" | "stop" | null>(null);
  const running = !!data?.running;

  const click = async () => {
    const action = running ? "stop" : "start";
    setBusy(action);
    try {
      const st = await control(() => postCamera({ action }));
      queryClient.setQueryData(CAMERA_KEY, st);
      toast(action === "stop" ? "Camera AI stopped" : "Camera AI started (port 5001)");
    } catch (err) {
      toast(`Camera ${action}: ${errorText(err)}`);
    } finally {
      setBusy(null);
      void queryClient.invalidateQueries({ queryKey: CAMERA_KEY });
    }
  };

  const label = busy
    ? busy === "stop"
      ? "Stopping…"
      : "Starting…"
    : data?.state === "activating"
      ? "Starting… (stop)"
      : running
        ? "Stop camera"
        : "Start camera";

  return (
    <Section
      title="Camera AI"
      description={
        <>
          <p>
            {live
              ? "Starts or stops live camera object detection (ai_camera.service, port 5001)."
              : DEMO_NOTE}
          </p>
          {live && data ? (
            <p className="note">
              Service state: {data.state}.{" "}
              <Link to="/settings/memory">Start at boot: {data.enabled ? "on" : "off"}</Link>
            </p>
          ) : null}
        </>
      }
      control={
        <button
          type="button"
          className="btn btn-secondary"
          onClick={click}
          disabled={!live || !data || !!busy}
        >
          {label}
        </button>
      }
    />
  );
}
