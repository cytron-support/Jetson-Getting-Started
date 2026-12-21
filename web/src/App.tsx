import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./app/AppShell";
import { AssistantProvider } from "./assistant/store";
import { DiagnosisProvider } from "./app/diagnosis";
import { SettingsProvider } from "./app/settings";
import { TelemetryProvider } from "./app/telemetry";
import { ToastProvider } from "./app/toast";
import { TokenProvider } from "./app/token";
import { AboutPage } from "./pages/AboutPage";
import { DiagnosePage } from "./pages/DiagnosePage";
import { DocsPage } from "./pages/DocsPage";
import { HomePage } from "./pages/home/HomePage";
import { SettingsPage } from "./pages/SettingsPage";
import { SystemPage } from "./pages/system/SystemPage";
import "./styles/shell.css";
import "./styles/components.css";
import "./styles/pages.css";

/** The router base, from Vite's `base` ("/"). */
const BASENAME = import.meta.env.BASE_URL.replace(/\/$/, "") || "/";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="system/*" element={<SystemPage />} />
        <Route path="diagnose" element={<DiagnosePage />} />
        <Route path="docs" element={<DocsPage />} />
        <Route path="settings/*" element={<SettingsPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

/** Everything except the router, so tests can supply a MemoryRouter. */
export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <ToastProvider>
          <TokenProvider>
            <TelemetryProvider>
              <DiagnosisProvider>
                <AssistantProvider>{children}</AssistantProvider>
              </DiagnosisProvider>
            </TelemetryProvider>
          </TokenProvider>
        </ToastProvider>
      </SettingsProvider>
    </QueryClientProvider>
  );
}

export default function App() {
  return (
    <AppProviders>
      <BrowserRouter basename={BASENAME}>
        <AppRoutes />
      </BrowserRouter>
    </AppProviders>
  );
}
