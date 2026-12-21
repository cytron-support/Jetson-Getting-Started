/** Status queries for the board's controls. They only poll when talking to a real board. */
import { useQuery } from "@tanstack/react-query";
import {
  getAdmin,
  getAuth,
  getCamera,
  getDevice,
  getPower,
  getScan,
  getSettings,
  getStress,
} from "../api/client";
import { useIsLive } from "./telemetry";

export const STRESS_KEY = ["stress"] as const;
export const POWER_KEY = ["power"] as const;
export const CAMERA_KEY = ["camera"] as const;
export const AUTH_KEY = ["auth"] as const;
export const ADMIN_KEY = ["admin"] as const;
export const SETTINGS_KEY = ["saved-settings"] as const;

/** Every second while a run is active, otherwise every 6 s (as in the current dashboard). */
export function useStressStatus() {
  const live = useIsLive();
  return useQuery({
    queryKey: STRESS_KEY,
    queryFn: ({ signal }) => getStress({ signal }),
    enabled: live,
    refetchInterval: (q) => (q.state.data?.active ? 1000 : 6000),
  });
}

export function usePowerStatus() {
  const live = useIsLive();
  return useQuery({
    queryKey: POWER_KEY,
    queryFn: ({ signal }) => getPower({ signal }),
    enabled: live,
    refetchInterval: 15000,
  });
}

/** Serial, software versions, disks and network. Slow-changing, so it is read once a minute. */
export function useDeviceDetails() {
  const live = useIsLive();
  return useQuery({
    queryKey: ["device"] as const,
    queryFn: ({ signal }) => getDevice({ signal }),
    enabled: live,
    staleTime: 60000,
  });
}

/** Failed services and recent error lines from the system journal. */
export function useServiceScan() {
  const live = useIsLive();
  return useQuery({
    queryKey: ["scan"] as const,
    queryFn: ({ signal }) => getScan({ signal }),
    enabled: live,
    staleTime: 30000,
  });
}

export function useCameraStatus() {
  const live = useIsLive();
  return useQuery({
    queryKey: CAMERA_KEY,
    queryFn: ({ signal }) => getCamera({ signal }),
    enabled: live,
    refetchInterval: 8000,
  });
}

export function useAuthStatus() {
  const live = useIsLive();
  return useQuery({
    queryKey: AUTH_KEY,
    queryFn: ({ signal }) => getAuth({ signal }),
    enabled: live,
    staleTime: 60000,
  });
}

/** Limits and defaults saved on the Jetson (Settings). */
export function useSavedSettings() {
  const live = useIsLive();
  return useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: ({ signal }) => getSettings({ signal }),
    enabled: live,
    staleTime: 30000,
  });
}

/** Clocks, fan, swap, boot mode, services and name: what the Settings page can change on the board. */
export function useAdminStatus() {
  const live = useIsLive();
  return useQuery({
    queryKey: ADMIN_KEY,
    queryFn: ({ signal }) => getAdmin({ signal }),
    enabled: live,
    staleTime: 15000,
  });
}
