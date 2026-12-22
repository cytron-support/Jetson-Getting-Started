/** Settings > General: choices that only affect this browser. */
import { DEMO_FAULTS, type DemoFault } from "../../api/mock";
import { REFRESH_CHOICES, useSettings, type Quality, type ThemePref } from "../../app/settings";
import { useTelemetry } from "../../app/telemetry";
import { useToast } from "../../app/toast";
import { Section } from "../../components/Page";
import type { TempUnit } from "../../lib/temp";
import { Select } from "../../components/Select";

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
      <Section
        level={3}
        title="Theme"
        control={
          <label className="field">
            <span className="visually-hidden">Theme</span>
            <Select<ThemePref>
              label="Theme"
              value={themePref}
              onChange={setTheme}
              options={[
                { value: "dark", label: "NVIDIA Dark" },
                { value: "light", label: "NVIDIA Light" },
                { value: "system", label: "Same as device" },
              ]}
            />
          </label>
        }
      />
      <Section
        level={3}
        title="Update rate"
        description={<p>A slower rate uses less CPU and network.</p>}
        control={
          <label className="field">
            <span className="visually-hidden">Update rate</span>
            <Select
              label="Update rate"
              value={refreshMs}
              onChange={setRefreshMs}
              options={REFRESH_CHOICES.map((c) => ({ value: c.ms, label: c.label }))}
            />
          </label>
        }
      />
      <Section
        level={3}
        title="Temperature unit"
        control={
          <label className="field">
            <span className="visually-hidden">Temperature unit</span>
            <Select<TempUnit>
              label="Temperature unit"
              value={tempUnit}
              onChange={setTempUnit}
              options={[
                { value: "C", label: "Celsius (°C)" },
                { value: "F", label: "Fahrenheit (°F)" },
              ]}
            />
          </label>
        }
      />
      <Section
        level={3}
        title="3D board detail"
        description={<p>Takes effect the next time you open Home.</p>}
        control={
          <label className="field">
            <span className="visually-hidden">3D board detail</span>
            <Select<Quality>
              label="3D board detail"
              value={quality}
              onChange={setQuality}
              options={[
                { value: "auto", label: "Automatic" },
                { value: "high", label: "High" },
                { value: "low", label: "Low" },
              ]}
            />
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
              <Select<DemoFault>
                label="Simulated fault"
                value={fault}
                onChange={(f) => {
                  setFault(f);
                  toast(`Simulating: ${DEMO_FAULTS.find((d) => d.id === f)?.label}`);
                }}
                options={DEMO_FAULTS.map((f) => ({ value: f.id, label: f.label }))}
              />
            </label>
          }
        />
      ) : null}
    </div>
  );
}
