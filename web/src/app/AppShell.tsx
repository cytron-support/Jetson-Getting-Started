import { useEffect, useRef } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { AssistantPanel, PANEL_ID, TOGGLE_ID } from "../assistant/AssistantPanel";
import { useAssistant } from "../assistant/store";
import { DiagnosisProgress } from "../components/DiagnosisProgress";
import { useDiagnosis } from "./diagnosis";
import {
  BookIcon,
  RobotIcon,
  CytronMark,
  DiagnoseIcon,
  HomeIcon,
  InfoIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  SystemIcon,
} from "../components/icons";
import { clock } from "../lib/format";
import { AlertWatcher } from "./alerts";
import { useStressStatus } from "./devices";
import { useSettings } from "./settings";
import { useTelemetry } from "./telemetry";
import { useToast } from "./toast";

const NAV = [
  { to: "/", label: "Home", Icon: HomeIcon, end: true },
  { to: "/system", label: "System", Icon: SystemIcon, end: false },
  { to: "/diagnose", label: "Diagnose", Icon: DiagnoseIcon, end: false },
  { to: "/docs", label: "Docs", Icon: BookIcon, end: false },
  { to: "/settings", label: "Settings", Icon: SettingsIcon, end: false },
  { to: "/about", label: "About", Icon: InfoIcon, end: false },
] as const;

function ConnectionBadge() {
  const { source, stats } = useTelemetry();
  if (source !== "live") {
    const demo = source === "demo";
    return (
      <span
        className={`status-badge status-${demo ? "demo" : "idle"}`}
        title={demo ? "The Jetson API cannot be reached, so readings are simulated." : undefined}
      >
        <span className="status-dot" aria-hidden="true" />
        <span className="status-label">{demo ? "Simulated demo" : "Connecting…"}</span>
      </span>
    );
  }
  const ip = stats?.info.ip ?? "";
  const host = stats?.info.host || "jetson";
  // Show the board's address; fall back to its name when it has none yet.
  const address = ip && ip !== "n/a" && ip !== "unassigned" ? ip : host;
  return (
    <span className="status-badge status-live" title={`Connected to ${host}`}>
      <span className="status-dot" aria-hidden="true" />
      <span className="status-label">Live</span>
      <span className="status-sep" aria-hidden="true" />
      <span className="status-addr">{address}</span>
    </span>
  );
}

/** Red badge while a stress test runs, plus a notice when it stops by itself. */
function StressBadge() {
  const { data } = useStressStatus();
  const toast = useToast();
  const wasActive = useRef(false);

  useEffect(() => {
    if (!data) return;
    if (wasActive.current && !data.active && data.reason && data.reason !== "stopped by user") {
      toast(`Stress test ended: ${data.reason}`);
    }
    wasActive.current = data.active;
  }, [data, toast]);

  if (!data?.active) return null;
  return (
    <span className="status-badge status-stress" role="status">
      <span className="status-dot" aria-hidden="true" />
      Stress · {clock(data.remaining)}
    </span>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useSettings();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="icon-btn"
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {theme === "dark" ? <SunIcon size={18} /> : <MoonIcon size={18} />}
    </button>
  );
}

function AssistantToggle() {
  const { open, toggle } = useAssistant();
  return (
    <button
      type="button"
      id={TOGGLE_ID}
      className={`as-fab${open ? " is-on" : ""}`}
      onClick={toggle}
      aria-expanded={open}
      aria-controls={PANEL_ID}
      aria-label={open ? "Close the assistant" : "Open the assistant"}
      title="Assistant"
    >
      <RobotIcon size={26} />
      <span className="as-fab-label">Ask the assistant</span>
    </button>
  );
}

export function AppShell() {
  const { running } = useDiagnosis();
  // the progress box belongs to the Diagnose page; Home just runs the scan
  const onDiagnose = useLocation().pathname.startsWith("/diagnose");
  const { tempUnit } = useSettings();
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="titlebar">
        <a
          className="tb-brand"
          href="https://www.cytron.io"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Cytron Technologies website"
        >
          <CytronMark className="tb-mark" />
        </a>
        <span className="tb-app">
          <b>NVIDIA Jetson Orin Nano</b>
          <span className="tb-sep" aria-hidden="true" />
          <span className="tb-sub">Getting Started</span>
        </span>
        <div className="tb-right">
          <StressBadge />
          <ConnectionBadge />
          <ThemeToggle />
        </div>
      </header>

      <nav className="rail" aria-label="Sections">
        {NAV.map(({ to, label, Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="rail-item">
            <Icon />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <main className="workspace" id="main" tabIndex={-1}>
        <Outlet key={tempUnit} />
      </main>
      <AssistantPanel />
      {running && onDiagnose ? <DiagnosisProgress /> : null}
      <AssistantToggle />
      <AlertWatcher />
    </div>
  );
}
