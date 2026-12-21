/* eslint-disable react-refresh/only-export-components -- provider and its hook belong together */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { DemoFault } from "../api/mock";
import { POLL_INTERVAL_MS } from "../api/telemetry";
import { getTempUnit, setTempUnit, type TempUnit } from "../lib/temp";

export type Theme = "dark" | "light";
/** What the person picked: a fixed theme, or whatever the device uses. */
export type ThemePref = Theme | "system";

/** Where the browser-only choices are kept. */
export const THEME_KEY = "jetson-theme";
export const REFRESH_KEY = "jetson-refresh-ms";
export const QUALITY_KEY = "jetson-3d-quality";

/** 3D board detail: Auto lowers it by itself when frames are slow; the others stay fixed. */
export type Quality = "auto" | "high" | "low";

/** How often readings update. The server reuses a reading for 1.5 s, so faster is pointless. */
export const REFRESH_CHOICES = [
  { ms: POLL_INTERVAL_MS, label: "Normal (every 2 s)" },
  { ms: 5000, label: "Relaxed (every 5 s)" },
  { ms: 10000, label: "Slow (every 10 s)" },
] as const;

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the choice lasts until reload */
  }
}

function readThemePref(): ThemePref {
  const v = readStored(THEME_KEY);
  return v === "light" || v === "system" ? v : "dark";
}

function readRefresh(): number {
  const v = Number(readStored(REFRESH_KEY));
  return REFRESH_CHOICES.some((c) => c.ms === v) ? v : POLL_INTERVAL_MS;
}

/** The saved 3D quality, read once when the board scene is made. */
export function readQuality(): Quality {
  const v = readStored(QUALITY_KEY);
  return v === "high" || v === "low" ? v : "auto";
}

const systemQuery = () =>
  typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: light)")
    : null;

const systemTheme = (): Theme => (systemQuery()?.matches ? "light" : "dark");

const resolve = (pref: ThemePref): Theme => (pref === "system" ? systemTheme() : pref);

/** Applied straight away (not in an effect) so components that read CSS colours during render see the new theme. */
function applyTheme(theme: Theme): Theme {
  document.documentElement.dataset.theme = theme;
  return theme;
}

interface Settings {
  /** The theme in use now (a "system" choice is resolved to dark or light). */
  theme: Theme;
  themePref: ThemePref;
  setTheme(pref: ThemePref): void;
  /** Milliseconds between telemetry updates. */
  refreshMs: number;
  setRefreshMs(ms: number): void;
  tempUnit: TempUnit;
  setTempUnit(unit: TempUnit): void;
  quality: Quality;
  setQuality(quality: Quality): void;
  /** Demo mode only: which fault the simulator plays. */
  fault: DemoFault;
  setFault(fault: DemoFault): void;
}

const SettingsContext = createContext<Settings | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [themePref, setPref] = useState<ThemePref>(readThemePref);
  const [theme, setThemeState] = useState<Theme>(() => applyTheme(resolve(readThemePref())));
  const [refreshMs, setRefreshState] = useState<number>(readRefresh);
  const [tempUnit, setTempUnitState] = useState<TempUnit>(getTempUnit);
  const [quality, setQualityState] = useState<Quality>(readQuality);
  const [fault, setFault] = useState<DemoFault>("normal");

  const setTheme = useCallback((pref: ThemePref) => {
    setPref(pref);
    setThemeState(applyTheme(resolve(pref)));
    store(THEME_KEY, pref);
  }, []);

  const setRefreshMs = useCallback((ms: number) => {
    setRefreshState(ms);
    store(REFRESH_KEY, String(ms));
  }, []);

  const changeTempUnit = useCallback((next: TempUnit) => {
    setTempUnit(next); // formatters read it from lib/temp, so set it before the page re-draws
    setTempUnitState(next);
  }, []);

  const setQuality = useCallback((next: Quality) => {
    setQualityState(next);
    store(QUALITY_KEY, next);
  }, []);

  // "Follow system": switch when the device changes between light and dark.
  useEffect(() => {
    const query = systemQuery();
    if (!query || themePref !== "system") return;
    const onChange = () => setThemeState(applyTheme(systemTheme()));
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [themePref]);

  const value = useMemo(
    () => ({
      theme,
      themePref,
      setTheme,
      refreshMs,
      setRefreshMs,
      tempUnit,
      setTempUnit: changeTempUnit,
      quality,
      setQuality,
      fault,
      setFault,
    }),
    [
      theme,
      themePref,
      setTheme,
      refreshMs,
      setRefreshMs,
      tempUnit,
      changeTempUnit,
      quality,
      setQuality,
      fault,
    ],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Settings {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside SettingsProvider");
  return ctx;
}
