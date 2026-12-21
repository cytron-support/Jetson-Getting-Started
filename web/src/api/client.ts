import type {
  AdminStatus,
  BootStatus,
  ClocksStatus,
  DeviceDetails,
  FanSettings,
  ServiceStatus,
  SwapStatus,
  SystemAction,
  AuthStatus,
  AiKeyDeleteRequest,
  AiKeySetRequest,
  AiModelsResponse,
  AiProviderId,
  AiProvidersResponse,
  AiReleaseLocalResponse,
  ApiErrorBody,
  CameraRequest,
  CameraStatus,
  ChatEvent,
  ChatRequest,
  OkResponse,
  PcbReport,
  PowerRequest,
  PowerStatus,
  RamClearRequest,
  RamClearResult,
  RamStatus,
  SavedSettings,
  SettingsPatch,
  ScanResult,
  Stats,
  StressRequest,
  StressStatus,
} from "./types";

export const TOKEN_STORAGE_KEY = "jetson-dashboard-token";
export const TOKEN_HEADER = "X-Dashboard-Token";

/** Thrown for any non-2xx response (and for network failures, with status 0). */
export class ApiError extends Error {
  readonly status: number;
  readonly body: ApiErrorBody | null;

  constructor(status: number, body: ApiErrorBody | null, message?: string) {
    super(message ?? body?.error ?? `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }

  get needsKey(): boolean {
    return this.body?.needs_key === true;
  }

  get lowMemory(): boolean {
    return this.body?.low_memory === true;
  }

  get needsToken(): boolean {
    return this.body?.needs_token === true;
  }

  get provider(): AiProviderId | undefined {
    return this.body?.provider;
  }
}

export function getToken(): string | null {
  try {
    const value = globalThis.localStorage?.getItem(TOKEN_STORAGE_KEY);
    return value ? value : null;
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) globalThis.localStorage?.setItem(TOKEN_STORAGE_KEY, token);
    else globalThis.localStorage?.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    /* storage unavailable (private mode): ignore */
  }
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Abort after this many milliseconds. */
  timeoutMs?: number;
}

type Method = "GET" | "POST" | "DELETE";

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function toErrorBody(value: unknown, status: number): ApiErrorBody | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const body = value as Partial<ApiErrorBody>;
    return { ...body, error: typeof body.error === "string" ? body.error : `HTTP ${status}` };
  }
  return null;
}

export async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers[TOKEN_HEADER] = token;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort);
  if (options.signal?.aborted) controller.abort();
  const timer =
    options.timeoutMs !== undefined ? setTimeout(onAbort, options.timeoutMs) : undefined;

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network error";
    throw new ApiError(0, null, message);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }

  const parsed = parseJson(await response.text());
  if (!response.ok) {
    throw new ApiError(response.status, toErrorBody(parsed, response.status));
  }
  return parsed as T;
}

const get = <T>(path: string, options?: RequestOptions) =>
  request<T>("GET", path, undefined, options);
const post = <T>(path: string, body: unknown = {}, options?: RequestOptions) =>
  request<T>("POST", path, body, options);
const del = <T>(path: string, body?: unknown, options?: RequestOptions) =>
  request<T>("DELETE", path, body, options);

/* Telemetry and board */
export const getStats = (o?: RequestOptions) => get<Stats>("/api/stats", o);
export const getAuth = (o?: RequestOptions) => get<AuthStatus>("/api/auth", o);
export const getDevice = (o?: RequestOptions) => get<DeviceDetails>("/api/device", o);
export const getScan = (o?: RequestOptions) => get<ScanResult>("/api/scan", o);
export const getPcb = (o?: RequestOptions) => get<PcbReport>("/api/pcb", o);

/* Stress test */
export const getStress = (o?: RequestOptions) => get<StressStatus>("/api/stress", o);
export const postStress = (body: StressRequest, o?: RequestOptions) =>
  post<StressStatus>("/api/stress", body, o);

/* RAM */
export const getRam = (o?: RequestOptions) => get<RamStatus>("/api/ram", o);
export const postRam = (body: RamClearRequest, o?: RequestOptions) =>
  post<RamClearResult>("/api/ram", body, o);

/* Camera */
export const getCamera = (o?: RequestOptions) => get<CameraStatus>("/api/camera", o);
export const postCamera = (body: CameraRequest, o?: RequestOptions) =>
  post<CameraStatus>("/api/camera", body, o);

/* Power mode */
export const getPower = (o?: RequestOptions) => get<PowerStatus>("/api/power", o);
export const postPower = (body: PowerRequest, o?: RequestOptions) =>
  post<PowerStatus>("/api/power", body, o);

/* Saved settings */
export const getSettings = (o?: RequestOptions) => get<SavedSettings>("/api/settings", o);
export const postSettings = (body: SettingsPatch, o?: RequestOptions) =>
  post<SavedSettings>("/api/settings", body, o);
export const resetSettings = (o?: RequestOptions) => del<SavedSettings>("/api/settings", {}, o);

/* Settings that change the Jetson */
export const getAdmin = (o?: RequestOptions) => get<AdminStatus>("/api/admin", o);
export const postClocks = (on: boolean, o?: RequestOptions) =>
  post<ClocksStatus>("/api/admin/clocks", { on }, o);
export const postFan = (profile: string, o?: RequestOptions) =>
  post<FanSettings>("/api/admin/fan", { profile }, o);
export const postSwapfile = (gb: number, o?: RequestOptions) =>
  post<SwapStatus>("/api/admin/swapfile", { gb }, o);
export const postBoot = (mode: "desktop" | "headless", o?: RequestOptions) =>
  post<BootStatus>("/api/admin/boot", { mode }, o);
export const postService = (
  name: ServiceStatus["id"],
  action: "enable" | "disable" | "restart",
  o?: RequestOptions,
) => post<{ services: ServiceStatus[] }>("/api/admin/service", { name, action }, o);
export const postHostname = (name: string, o?: RequestOptions) =>
  post<{ name: string }>("/api/admin/hostname", { name }, o);
export const postSystem = (action: SystemAction, o?: RequestOptions) =>
  post<{ ok: true; action: SystemAction }>("/api/admin/system", { action, confirm: true }, o);
export const postNewToken = (o?: RequestOptions) =>
  post<{ token: string }>("/api/admin/token", {}, o);

/** The diagnostic bundle as a file the browser can save. */
export async function downloadBundle(): Promise<{ blob: Blob; name: string }> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers[TOKEN_HEADER] = token;
  let response: Response;
  try {
    response = await fetch("/api/admin/bundle", { headers, cache: "no-store" });
  } catch (err) {
    throw new ApiError(0, null, err instanceof Error ? err.message : "Network error");
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      toErrorBody(parseJson(await response.text()), response.status),
    );
  }
  const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
  return { blob: await response.blob(), name: match?.[1] ?? "jetson-diagnostics.zip" };
}

/* Assistant: providers, models, keys */
export const getAiProviders = (o?: RequestOptions) =>
  get<AiProvidersResponse>("/api/ai/providers", o);
export const getAiModels = (provider: AiProviderId, o?: RequestOptions) =>
  get<AiModelsResponse>(`/api/ai/models?provider=${encodeURIComponent(provider)}`, o);
export const releaseLocalAi = (o?: RequestOptions) =>
  post<AiReleaseLocalResponse>("/api/ai/release-local", {}, o);
export const setAiKey = (body: AiKeySetRequest, o?: RequestOptions) =>
  post<OkResponse>("/api/ai/key", body, o);
export const deleteAiKey = (body: AiKeyDeleteRequest, o?: RequestOptions) =>
  del<OkResponse>("/api/ai/key", body, o);

/**
 * Ask the assistant. The answer streams as server-sent events, each passed to onEvent as it
 * arrives. Problems found before the answer starts (no key, low memory, no token) throw
 * ApiError like any other request; problems during the answer arrive as an "error" event.
 * Abort the signal to stop the answer.
 */
export async function streamChat(
  body: ChatRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const headers: Record<string, string> = {
    Accept: "text/event-stream",
    "Content-Type": "application/json",
  };
  const token = getToken();
  if (token) headers[TOKEN_HEADER] = token;
  let response: Response;
  try {
    response = await fetch("/api/assistant/chat", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
  } catch (err) {
    if (signal?.aborted) return;
    throw new ApiError(0, null, err instanceof Error ? err.message : "Network error");
  }
  if (!response.ok || !response.body) {
    throw new ApiError(
      response.status,
      toErrorBody(parseJson(await response.text()), response.status),
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const chunk = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const event = parseJson(line.slice(5).trim());
          if (event && typeof event === "object") onEvent(event as ChatEvent);
        }
      }
    }
  } catch (err) {
    if (signal?.aborted) return;
    throw new ApiError(0, null, err instanceof Error ? err.message : "The answer was cut off");
  }
}
