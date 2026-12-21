import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { usePowerStatus } from "../../app/devices";
import { useTelemetry } from "../../app/telemetry";
import { Page } from "../../components/Page";
import { CameraControl, PowerControl, RamControl, StressControl } from "./controls";
import { DeviceTab } from "./DeviceTab";
import { StatGrid } from "./StatGrid";

// Chart.js is only needed on this tab, so it loads on first visit.
const MonitoringTab = lazy(() => import("./MonitoringTab"));

const TABS = [
  { to: "/system/performance", label: "Performance" },
  { to: "/system/monitoring", label: "Monitoring" },
  { to: "/system/device", label: "My Jetson" },
] as const;

function PerformanceTab() {
  const { stats, history } = useTelemetry();
  const { data: power } = usePowerStatus();
  return (
    <div className="tabpanel">
      <div className="sec-head">
        <h2 className="sec-title">Statistics</h2>
        <span className="sec-aside">{stats?.info.model || "NVIDIA Jetson Orin Nano"}</span>
      </div>
      <StatGrid
        stats={stats}
        history={history}
        powerMode={power?.available ? power.mode_name : undefined}
      />
      <div className="sec-gap" />
      <PowerControl />
      <StressControl />
      <RamControl />
      <CameraControl />
    </div>
  );
}

export function SystemPage() {
  return (
    <Page title="System" tabs={TABS}>
      <Routes>
        <Route index element={<Navigate to="performance" replace />} />
        <Route path="performance" element={<PerformanceTab />} />
        <Route
          path="monitoring"
          element={
            <Suspense fallback={<p className="empty-note">Loading charts…</p>}>
              <MonitoringTab />
            </Suspense>
          }
        />
        <Route path="device" element={<DeviceTab />} />
        <Route path="*" element={<Navigate to="performance" replace />} />
      </Routes>
    </Page>
  );
}
