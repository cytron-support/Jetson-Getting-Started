import { Navigate, Route, Routes } from "react-router-dom";
import { Page } from "../components/Page";
import { AiServicesSection } from "./AiServices";
import { AccessTab } from "./settings/AccessTab";
import { AlertsTab } from "./settings/AlertsTab";
import { GeneralTab } from "./settings/GeneralTab";
import { MaintenanceTab } from "./settings/MaintenanceTab";
import { MemoryTab } from "./settings/MemoryTab";
import { PerformanceTab } from "./settings/PerformanceTab";

const TABS = [
  { to: "/settings/general", label: "General" },
  { to: "/settings/performance", label: "Performance" },
  { to: "/settings/memory", label: "Memory and services" },
  { to: "/settings/ai", label: "AI assistant" },
  { to: "/settings/alerts", label: "Alerts" },
  { to: "/settings/access", label: "Access" },
  { to: "/settings/maintenance", label: "Maintenance" },
] as const;

export function SettingsPage() {
  return (
    <Page title="Settings" tabs={TABS}>
      <Routes>
        <Route index element={<Navigate to="general" replace />} />
        <Route path="general" element={<GeneralTab />} />
        <Route path="performance" element={<PerformanceTab />} />
        <Route path="memory" element={<MemoryTab />} />
        <Route
          path="ai"
          element={
            <div className="tabpanel">
              <AiServicesSection />
            </div>
          }
        />
        <Route path="alerts" element={<AlertsTab />} />
        <Route path="access" element={<AccessTab />} />
        <Route path="maintenance" element={<MaintenanceTab />} />
        <Route path="*" element={<Navigate to="general" replace />} />
      </Routes>
    </Page>
  );
}
