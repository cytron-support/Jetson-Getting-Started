/**
 * Shown while a diagnosis runs, like the "Downloading" box in MakeCode: a centred box over a dimmed
 * page with the assistant robot at work, the current check, and a progress bar.
 */
import { useEffect, useState } from "react";
import { RobotIcon } from "./icons";
import "./diagnosisProgress.css";

const STEPS = [
  "Reading the power rails",
  "Checking thermal zones and the fan",
  "Scanning PCIe, NVMe and the I2C bus",
  "Looking for over-current events",
  "Reading kernel messages",
  "Checking services, JetPack and CUDA",
  "Looking for fixes",
] as const;

/** The bar fills from 0 to 100% in this long; the box stays a moment longer (see MIN_RUN_MS). */
const FILL_MS = 3600;
const STEP_MS = FILL_MS / STEPS.length;

export function DiagnosisProgress() {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const t = setInterval(() => setElapsed(performance.now() - start), 120);
    return () => clearInterval(t);
  }, []);

  const pct = Math.min(100, Math.round((100 * elapsed) / FILL_MS));
  const step = Math.min(STEPS.length - 1, Math.floor(elapsed / STEP_MS));

  return (
    <div className="dp-backdrop">
      <div
        className="dp"
        role="alertdialog"
        aria-modal="true"
        aria-busy="true"
        aria-labelledby="dp-title"
        aria-describedby="dp-step"
      >
        <span className="dp-robot" aria-hidden="true">
          <RobotIcon size={44} />
        </span>
        <h2 className="dp-title" id="dp-title">
          Running diagnosis
        </h2>
        <p className="dp-step" id="dp-step">
          {STEPS[step]}…
        </p>
        <div
          className="dp-bar"
          role="progressbar"
          aria-label="Diagnosis progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="dp-pct mono">{pct}%</p>
      </div>
    </div>
  );
}
