/** Test helpers: a fake Flask API on top of fetch, and a renderer for the whole app. */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { initialDemoStats } from "../api/mock";
import type { Stats } from "../api/types";
import { AppProviders, AppRoutes } from "../App";

/** body is sent as JSON; raw (for streamed answers) is sent as is. */
export type Handler = (
  body: unknown,
  init: RequestInit,
) => { status?: number; body?: unknown; raw?: string };

/** Server-sent events, as /api/assistant/chat streams them. */
export const sse = (...events: object[]) =>
  events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");

export function liveStats(overrides: Partial<Stats> = {}): Stats {
  return {
    ...initialDemoStats(),
    info: { ...initialDemoStats().info, host: "orin-test" },
    ...overrides,
  };
}

/**
 * Routes "METHOD /path" to a handler. Unlisted GETs of the status endpoints get sensible
 * defaults; anything else is a 404. Returns the mock so tests can inspect calls.
 */
export function fakeApi(routes: Record<string, Handler> = {}, stats: Stats = liveStats()) {
  const defaults: Record<string, Handler> = {
    "GET /api/stats": () => ({ body: stats }),
    "GET /api/auth": () => ({ body: { authorized: true, local: true } }),
    "GET /api/stress": () => ({
      body: {
        active: false,
        mode: null,
        elapsed: 0,
        remaining: 0,
        reason: "",
        tmax: 45,
        max_temp: 80,
        cpu_count: 6,
        gpu_available: true,
        cpu_tool: "stress-ng",
      },
    }),
    "GET /api/power": () => ({
      body: {
        mode_name: "25W",
        mode_id: 1,
        maxn: false,
        normal_name: "25W",
        available: true,
        can_change: true,
        modes: [
          { id: 0, name: "15W" },
          { id: 1, name: "25W" },
          { id: 2, name: "MAXN_SUPER" },
          { id: 3, name: "7W" },
        ],
      },
    }),
    "GET /api/camera": () => ({ body: { state: "inactive", running: false, enabled: false } }),
  };
  const table = { ...defaults, ...routes };
  const mock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const key = `${init.method ?? "GET"} ${new URL(url, "http://jetson.local").pathname}`;
    const handler = table[key];
    const parsed = init.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    const result = handler ? handler(parsed, init) : { status: 404, body: { error: "not found" } };
    if (result.raw !== undefined)
      return new Response(result.raw, {
        status: result.status ?? 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

export function renderApp(path = "/") {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}
