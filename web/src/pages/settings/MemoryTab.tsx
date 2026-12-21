/** Settings > Memory and services: what Free memory picks first, and what starts at boot. */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { postBoot, postCamera, postService, postSettings, postSwapfile } from "../../api/client";
import { useAdminAction } from "../../app/adminAction";
import type { SettingsPatch } from "../../api/types";
import {
  CAMERA_KEY,
  SETTINGS_KEY,
  useAdminStatus,
  useCameraStatus,
  useSavedSettings,
} from "../../app/devices";
import { useIsLive } from "../../app/telemetry";
import { errorText, useControl } from "../../app/token";
import { useToast } from "../../app/toast";
import { Dialog } from "../../components/Dialog";
import { Section } from "../../components/Page";
import { Switch } from "../../components/Switch";
import { HelperBanner } from "./HelperBanner";

function FreeMemoryDefaults() {
  const saved = useSavedSettings();
  const queryClient = useQueryClient();
  const control = useControl();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const data = saved.data;

  if (!data) return <p className="empty-note">{saved.isError ? "Could not load." : "Loading…"}</p>;

  const ticked = new Set(
    data.ram.tasks ?? data.ram_tasks.filter((t) => t.default).map((t) => t.id),
  );

  const save = async (patch: SettingsPatch) => {
    setBusy(true);
    try {
      queryClient.setQueryData(SETTINGS_KEY, await control(() => postSettings(patch)));
      toast("Free memory defaults saved");
    } catch (err) {
      toast(`Free memory defaults: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset className="choice-list" disabled={busy}>
      <legend>Ticked when Free memory opens</legend>
      <label className="choice">
        <input
          type="checkbox"
          checked={data.ram.models}
          onChange={(e) => void save({ ram: { models: e.target.checked } })}
        />
        <span>
          <b>Unload AI models</b>
          <span className="note">
            Frees what Ollama is holding. The next local AI reply is slower while the model loads
            again.
          </span>
        </span>
      </label>
      {data.ram_tasks.map((t) => (
        <label className="choice" key={t.id}>
          <input
            type="checkbox"
            checked={ticked.has(t.id)}
            onChange={(e) => {
              const next = new Set(ticked);
              if (e.target.checked) next.add(t.id);
              else next.delete(t.id);
              void save({ ram: { tasks: [...next] } });
            }}
          />
          <span>
            <b>Stop {t.label}</b>
            <span className="note">{t.note}</span>
          </span>
        </label>
      ))}
      <p className="note">Free memory still shows the list and asks before it stops anything.</p>
    </fieldset>
  );
}

function CameraAtBoot() {
  const live = useIsLive();
  const { data } = useCameraStatus();
  const queryClient = useQueryClient();
  const control = useControl();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const change = async (on: boolean) => {
    setBusy(true);
    try {
      const st = await control(() => postCamera({ action: on ? "enable" : "disable" }));
      queryClient.setQueryData(CAMERA_KEY, st);
      toast(on ? "Camera AI will start at boot" : "Camera AI will not start at boot");
    } catch (err) {
      toast(`Camera AI at boot: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      level={3}
      title="Start camera AI at boot"
      description={
        <>
          <p>
            Starts the camera detection service when you log in to the Jetson. It uses memory, so
            leave it off if you run large local AI models.
          </p>
          <p className="note">
            To start it at power-on without logging in, run{" "}
            <code>sudo loginctl enable-linger $USER</code> once on the Jetson.
          </p>
        </>
      }
      control={
        <Switch
          label="Start camera AI at boot"
          checked={!!data?.enabled}
          disabled={!live || !data}
          busy={busy}
          onChange={(on) => void change(on)}
        />
      }
    />
  );
}

function SwapSection() {
  const { data } = useAdminStatus();
  const { busy, run } = useAdminAction();
  const [want, setWant] = useState<number | null>(null);
  if (!data) return null;
  const { swap, helper } = data;
  const zram = swap.devices.filter((d) => d.kind === "zram");
  const zramMb = zram.reduce((a, d) => a + d.size_mb, 0);
  const total = swap.devices.reduce((a, d) => a + d.size_mb, 0);
  const used = swap.devices.reduce((a, d) => a + d.used_mb, 0);

  const apply = async () => {
    if (want === null) return;
    const gb = want;
    const ok = await run(
      "swap",
      "Swap file",
      () => postSwapfile(gb),
      gb ? `Swap file set to ${gb} GB` : "Swap file removed",
    );
    if (ok) setWant(null);
  };

  return (
    <Section
      level={3}
      title="Swap"
      description={
        <>
          <p>
            When memory runs out the Jetson moves data to swap so programs keep running, only
            slower. Large local AI models are where this matters most. The built-in compressed swap
            (zram{zramMb ? `, ${Math.round(zramMb / 1024)} GB` : ""}) is always used first; a swap
            file on the disk adds more room.
          </p>
          <p className="note">
            Total {Math.round(total / 1024)} GB, {Math.round(used)} MB in use.
            {swap.disk_free_gb !== null ? ` ${swap.disk_free_gb} GB of disk space is free.` : ""}
          </p>
        </>
      }
      control={
        <label className="field">
          <span className="visually-hidden">Swap file size</span>
          <select
            value={swap.swapfile_gb}
            disabled={!helper || busy === "swap"}
            onChange={(e) => setWant(Number(e.target.value))}
          >
            {swap.sizes_gb.map((g) => (
              <option key={g} value={g}>
                {g ? `${g} GB swap file` : "No swap file"}
              </option>
            ))}
          </select>
        </label>
      }
    >
      <Dialog
        open={want !== null}
        title="Change the swap file?"
        onClose={() => busy !== "swap" && setWant(null)}
        actions={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setWant(null)}
              disabled={busy === "swap"}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void apply()}
              disabled={busy === "swap"}
            >
              {busy === "swap" ? "Working…" : want ? `Use ${want} GB` : "Remove the swap file"}
            </button>
          </>
        }
      >
        <p>
          {want
            ? `Set /swapfile to ${want} GB? It takes that much disk space, and at least 5 GB must stay free.`
            : "Remove /swapfile? Data in it moves back to memory first, so make sure memory has room."}
        </p>
        <p className="note">
          A bigger swap file puts more wear on the SSD or SD card. This can take a minute.
        </p>
      </Dialog>
    </Section>
  );
}

function BootSection() {
  const { data } = useAdminStatus();
  const { busy, run } = useAdminAction();
  const [want, setWant] = useState<"desktop" | "headless" | null>(null);
  if (!data) return null;
  const { boot, helper } = data;

  const apply = async () => {
    if (!want) return;
    const mode = want;
    const ok = await run(
      "boot",
      "Boot mode",
      () => postBoot(mode),
      `Next boot: ${mode === "headless" ? "no desktop" : "with desktop"}`,
    );
    if (ok) setWant(null);
  };

  return (
    <Section
      level={3}
      title="Start with the desktop"
      description={
        <>
          <p>
            Turn this off to boot without the desktop (headless). That frees roughly 800 MB of
            memory for AI models, and you then use the Jetson from this dashboard or over SSH. It
            applies from the next restart.
          </p>
          {boot.mode === null ? <p className="note">The boot setting could not be read.</p> : null}
        </>
      }
      control={
        <Switch
          label="Start with the desktop"
          checked={boot.mode === "desktop"}
          disabled={!helper || boot.mode === null}
          busy={busy === "boot"}
          onChange={(on) => setWant(on ? "desktop" : "headless")}
        />
      }
    >
      <Dialog
        open={want !== null}
        title={want === "headless" ? "Boot without the desktop?" : "Boot with the desktop?"}
        onClose={() => busy !== "boot" && setWant(null)}
        actions={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setWant(null)}
              disabled={busy === "boot"}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void apply()}
              disabled={busy === "boot"}
            >
              {busy === "boot" ? "Saving…" : "Yes, change it"}
            </button>
          </>
        }
      >
        {want === "headless" ? (
          <p>
            After the next restart the Jetson will show no desktop on a connected screen. Make sure
            you can reach it from this dashboard or SSH first. Nothing changes until it restarts.
          </p>
        ) : (
          <p>After the next restart the Jetson will show its desktop again.</p>
        )}
      </Dialog>
    </Section>
  );
}

function ServicesSection() {
  const { data } = useAdminStatus();
  const { busy, run } = useAdminAction();
  if (!data) return null;
  return (
    <Section
      level={3}
      title="Services"
      description={
        <>
          <p>Choose what starts by itself when the Jetson boots.</p>
        </>
      }
    >
      <ul className="svc-list">
        {data.services.map((svc) => (
          <li key={svc.id} className="svc">
            <div className="svc-text">
              <b>{svc.label}</b>
              <span className={`svc-state ${svc.active ? "is-on" : ""}`}>
                {!svc.installed ? "Not installed" : svc.active ? "Running" : "Stopped"}
              </span>
              <span className="note">{svc.note}</span>
            </div>
            {svc.restart && svc.installed ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!data.helper || busy !== null}
                onClick={() =>
                  void run(
                    `restart-${svc.id}`,
                    `Restart ${svc.label}`,
                    () => postService(svc.id, "restart"),
                    `${svc.label} restarted`,
                  )
                }
              >
                {busy === `restart-${svc.id}` ? "Restarting…" : "Restart"}
              </button>
            ) : null}
            <Switch
              label={`Start ${svc.label} at boot`}
              checked={svc.enabled}
              disabled={!data.helper || !svc.installed}
              busy={busy === `boot-${svc.id}`}
              onChange={(on) =>
                void run(
                  `boot-${svc.id}`,
                  svc.label,
                  () => postService(svc.id, on ? "enable" : "disable"),
                  `${svc.label} ${on ? "will start" : "will not start"} at boot`,
                )
              }
            />
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function MemoryTab() {
  const live = useIsLive();
  return (
    <div className="tabpanel">
      <HelperBanner />
      <Section
        level={3}
        title="Free memory defaults"
        description={
          <p>
            Choose what Free memory picks for you. You can still change the ticks each time you open
            it.
          </p>
        }
      >
        {live ? (
          <FreeMemoryDefaults />
        ) : (
          <p className="empty-note">Connect to the Jetson to change these defaults.</p>
        )}
      </Section>
      {live ? (
        <>
          <SwapSection />
          <BootSection />
          <ServicesSection />
        </>
      ) : null}
      <CameraAtBoot />
    </div>
  );
}
