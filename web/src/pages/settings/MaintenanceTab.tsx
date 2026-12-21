/** Settings > Maintenance: support bundle, backup of these settings, and the actions that restart the Jetson. */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ChangeEvent } from "react";
import { downloadBundle, postSettings, postSystem, resetSettings } from "../../api/client";
import type { SettingsPatch, SystemAction } from "../../api/types";
import { useAdminAction } from "../../app/adminAction";
import { SETTINGS_KEY, useAdminStatus, useSavedSettings } from "../../app/devices";
import { useIsLive } from "../../app/telemetry";
import { errorText, useControl } from "../../app/token";
import { useToast } from "../../app/toast";
import { Dialog } from "../../components/Dialog";
import { Section } from "../../components/Page";
import { HelperBanner } from "./HelperBanner";

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function Bundle() {
  const live = useIsLive();
  const control = useControl();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const make = async () => {
    setBusy(true);
    try {
      const { blob, name } = await control(downloadBundle);
      save(blob, name);
      toast("Diagnostic bundle saved");
    } catch (err) {
      toast(`Diagnostic bundle: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      level={3}
      title="Diagnostic bundle"
      description={
        <p>
          A zip with the current readings, versions, failed services and recent system logs, for
          when you ask for help. It does not contain the dashboard token or any API key. It can take
          several seconds to make.
        </p>
      }
      control={
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!live || busy}
          onClick={() => void make()}
        >
          {busy ? "Making…" : "Download"}
        </button>
      }
    />
  );
}

function Backup() {
  const live = useIsLive();
  const saved = useSavedSettings();
  const queryClient = useQueryClient();
  const control = useControl();
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const exportNow = () => {
    if (!saved.data) return;
    const { stress, ram } = saved.data;
    save(
      new Blob([JSON.stringify({ stress, ram }, null, 2)], { type: "application/json" }),
      "jetson-dashboard-settings.json",
    );
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as Record<string, unknown>;
      const patch: SettingsPatch = {};
      if (parsed.stress && typeof parsed.stress === "object")
        patch.stress = parsed.stress as SettingsPatch["stress"];
      if (parsed.ram && typeof parsed.ram === "object")
        patch.ram = parsed.ram as SettingsPatch["ram"];
      if (!patch.stress && !patch.ram) throw new Error("this file has no dashboard settings");
      queryClient.setQueryData(SETTINGS_KEY, await control(() => postSettings(patch)));
      toast("Settings imported");
    } catch (err) {
      toast(`Import: ${errorText(err)}`);
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      queryClient.setQueryData(SETTINGS_KEY, await control(() => resetSettings()));
      toast("Settings back to their defaults");
      setAsking(false);
    } catch (err) {
      toast(`Reset: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      level={3}
      title="Back up these settings"
      description={
        <p>
          Save the stress limits and Free memory defaults to a file, load them on another Jetson, or
          put everything back to the defaults. API keys and the token are never included.
        </p>
      }
      control={
        <span className="alert-control">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!saved.data}
            onClick={exportNow}
          >
            Export
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!live}
            onClick={() => file.current?.click()}
          >
            Import
          </button>
          <button
            type="button"
            className="btn-text"
            disabled={!live}
            onClick={() => setAsking(true)}
          >
            Reset
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => void onFile(e)}
          />
        </span>
      }
    >
      <Dialog
        open={asking}
        title="Reset these settings?"
        onClose={() => !busy && setAsking(false)}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setAsking(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void reset()}
              disabled={busy}
            >
              {busy ? "Resetting…" : "Reset"}
            </button>
          </>
        }
      >
        <p>The stress limits and Free memory defaults go back to the installed defaults.</p>
        <p className="note">Browser choices, API keys and the token are not changed.</p>
      </Dialog>
    </Section>
  );
}

const DANGER: {
  action: SystemAction;
  title: string;
  button: string;
  text: string;
  done: string;
}[] = [
  {
    action: "restart-dashboard",
    title: "Restart the dashboard",
    button: "Restart",
    text: "Restarts only this dashboard, not the Jetson. This page reconnects in a few seconds. A running stress test is stopped.",
    done: "Restarting the dashboard…",
  },
  {
    action: "reboot",
    title: "Restart the Jetson",
    button: "Restart Jetson",
    text: "Everything running on the Jetson stops and it starts again. The dashboard is back in about a minute. A running stress test is stopped.",
    done: "The Jetson is restarting…",
  },
  {
    action: "shutdown",
    title: "Shut down the Jetson",
    button: "Shut down",
    text: "The Jetson powers off. To use it again you must press its power button or reconnect its power. This dashboard cannot turn it back on.",
    done: "The Jetson is shutting down…",
  },
];

function DangerZone() {
  const live = useIsLive();
  const { data } = useAdminStatus();
  const { busy, run } = useAdminAction();
  const [want, setWant] = useState<(typeof DANGER)[number] | null>(null);

  const go = async () => {
    if (!want) return;
    const item = want;
    const ok = await run("system", item.title, () => postSystem(item.action), item.done);
    if (ok) setWant(null);
  };

  return (
    <section className="sec danger-zone">
      <h2 className="sec-title">Restart and shut down</h2>
      {DANGER.map((d) => (
        <Section
          key={d.action}
          level={3}
          title={d.title}
          description={<p>{d.text}</p>}
          control={
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!live || !data?.helper || busy !== null}
              onClick={() => setWant(d)}
            >
              {d.button}
            </button>
          }
        />
      ))}
      <Dialog
        open={want !== null}
        title={`${want?.title ?? ""}?`}
        onClose={() => busy === null && setWant(null)}
        actions={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setWant(null)}
              disabled={busy !== null}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void go()}
              disabled={busy !== null}
            >
              {busy ? "Working…" : (want?.button ?? "")}
            </button>
          </>
        }
      >
        <p>{want?.text}</p>
        <p className="note">Save any work on the Jetson first.</p>
      </Dialog>
    </section>
  );
}

export function MaintenanceTab() {
  return (
    <div className="tabpanel">
      <HelperBanner />
      <Bundle />
      <Backup />
      <DangerZone />
    </div>
  );
}
