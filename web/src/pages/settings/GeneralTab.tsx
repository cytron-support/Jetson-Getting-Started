/** Settings > General: choices that only affect this browser. */
import { DEMO_FAULTS, type DemoFault } from "../../api/mock";
import { REFRESH_CHOICES, useSettings, type Quality, type ThemePref } from "../../app/settings";
import { useTelemetry } from "../../app/telemetry";
import { useToast } from "../../app/toast";
import { Section } from "../../components/Page";
import type { TempUnit } from "../../lib/temp";

export function GeneralTab() {
  const {
    themePref,
    setTheme,
    refreshMs,
    setRefreshMs,
    tempUnit,
    setTempUnit,
    quality,
    setQuality,
    fault,
    setFault,
  } = useSettings();
  const { source } = useTelemetry();
  const toast = useToast();

  return (
    <div className="tabpanel">
      <p className="tab-note">
        These choices are kept in this browser only. Other devices keep their own.
      </p>
      <Section
        level={3}
        title="Theme"
        description={<p>NVIDIA Dark, NVIDIA Light, or whichever your device is using.</p>}
        control={
          <label className="field">
            <span className="visually-hidden">Theme</span>
            <select value={themePref} onChange={(e) => setTheme(e.target.value as ThemePref)}>
              <option value="dark">NVIDIA Dark</option>
              <option value="light">NVIDIA Light</option>
              <option value="system">Same as device</option>
            </select>
          </label>
        }
      />
      <Section
        level={3}
        title="Update rate"
        description={
          <p>
            How often readings refresh. A slower rate uses less of the Jetson's CPU and network, and
            the charts then cover a longer time. Updates also pause while this tab is in the
            background.
          </p>
        }
        control={
          <label className="field">
            <span className="visually-hidden">Update rate</span>
            <select value={refreshMs} onChange={(e) => setRefreshMs(Number(e.target.value))}>
              {REFRESH_CHOICES.map((c) => (
                <option key={c.ms} value={c.ms}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        }
      />
      <Section
        level={3}
        title="Temperature unit"
        description={<p>Degrees Celsius or Fahrenheit, everywhere readings are shown.</p>}
        control={
          <label className="field">
            <span className="visually-hidden">Temperature unit</span>
            <select value={tempUnit} onChange={(e) => setTempUnit(e.target.value as TempUnit)}>
              <option value="C">Celsius (°C)</option>
              <option value="F">Fahrenheit (°F)</option>
            </select>
          </label>
        }
      />
      <Section
        level={3}
        title="3D board detail"
        description={
          <p>
            Automatic lowers the detail by itself if the board view runs slowly, which helps while
            the AI assistant is using the GPU. Takes effect the next time you open Home.
          </p>
        }
        control={
          <label className="field">
            <span className="visually-hidden">3D board detail</span>
            <select value={quality} onChange={(e) => setQuality(e.target.value as Quality)}>
              <option value="auto">Automatic</option>
              <option value="high">High</option>
              <option value="low">Low</option>
            </select>
          </label>
        }
      />
      {source === "demo" ? (
        <Section
          level={3}
          title="Simulate a fault"
          description={
            <p>Demo mode only: the Jetson cannot be reached, so readings are simulated.</p>
          }
          control={
            <label className="field">
              <span className="visually-hidden">Simulated fault</span>
              <select
                value={fault}
                onChange={(e) => {
                  const f = e.target.value as DemoFault;
                  setFault(f);
                  toast(`Simulating: ${DEMO_FAULTS.find((d) => d.id === f)?.label}`);
                }}
              >
                {DEMO_FAULTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
          }
        />
      ) : null}
    </div>
  );
}
