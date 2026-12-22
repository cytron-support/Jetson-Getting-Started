import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN_HEADER, TOKEN_STORAGE_KEY } from "./api/client";
import { resetTelemetry } from "./api/telemetry";
import { fakeApi, renderApp } from "./test/fakeApi";

/** Open a drop-down menu by its name and pick a choice. */
async function choose(field: string | Promise<HTMLElement>, option: string | RegExp) {
  const box =
    typeof field === "string" ? screen.getByRole("combobox", { name: field }) : await field;
  fireEvent.click(box);
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

beforeEach(() => {
  resetTelemetry();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetTelemetry();
});

describe("app shell", () => {
  it("shows the Cytron title bar, the rail and a live badge", async () => {
    fakeApi();
    renderApp("/");
    expect(screen.getByRole("link", { name: "Cytron Technologies website" })).toBeInTheDocument();
    expect(screen.queryByText("Cytron")).not.toBeInTheDocument();
    expect(screen.getByText("NVIDIA Jetson Orin Nano")).toBeInTheDocument();
    expect(screen.getByText("Getting Started")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Sections" });
    for (const name of ["Home", "System", "Diagnose", "Docs", "Settings", "About"]) {
      expect(within(nav).getByRole("link", { name })).toBeInTheDocument();
    }
    expect(within(nav).queryByRole("link", { name: "Assistant" })).not.toBeInTheDocument();
    expect(await screen.findByText("Live")).toBeInTheDocument();
    expect(screen.getByText("192.168.1.42")).toBeInTheDocument();
  });

  it("falls back to simulated data when the API is down", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    renderApp("/system/performance");
    expect(await screen.findByText("Simulated demo")).toBeInTheDocument();
    expect(screen.getByText("CPU utilization")).toBeInTheDocument();
    // controls are off without a real board
    expect(screen.getByRole("switch", { name: "Stress test" })).toBeDisabled();
  });

  it("moves between pages from the rail and marks the current one", async () => {
    fakeApi();
    renderApp("/");
    const nav = screen.getByRole("navigation", { name: "Sections" });
    fireEvent.click(within(nav).getByRole("link", { name: "System" }));
    expect(await screen.findByRole("heading", { level: 1, name: "System" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "System" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // /system opens the Performance tab
    expect(screen.getByRole("link", { name: "Performance" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("toggles the theme from the title bar and remembers it", async () => {
    fakeApi();
    renderApp("/");
    fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("jetson-theme")).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});

describe("System > Performance", () => {
  it("shows the stat tiles from live data", async () => {
    fakeApi({}, undefined);
    renderApp("/system/performance");
    expect(await screen.findByText("Fan speed")).toBeInTheDocument();
    expect(screen.getByText("Max temperature")).toBeInTheDocument();
  });

  it("asks before switching power mode, then posts the choice", async () => {
    const posts: unknown[] = [];
    fakeApi({
      "POST /api/power": (body) => {
        posts.push(body);
        return {
          body: { mode_name: "MAXN_SUPER", maxn: true, normal_name: "25W", available: true },
        };
      },
    });
    renderApp("/system/performance");
    const sw = await screen.findByRole("switch", { name: "Maximum performance mode" });
    await waitFor(() => expect(sw).toBeEnabled());
    fireEvent.click(sw);

    const dialog = await screen.findByRole("dialog", { name: "Change power mode?" });
    expect(posts).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Switch to MAXN_SUPER" }));
    await waitFor(() => expect(posts).toEqual([{ mode: "maxn" }]));
    expect(await screen.findByText("Power mode: MAXN_SUPER")).toBeInTheDocument();
  });

  it("asks for the dashboard token when the server needs one, then retries with it", async () => {
    const seen: (string | null)[] = [];
    fakeApi({
      "POST /api/stress": (_body, init) => {
        const token = new Headers(init.headers).get(TOKEN_HEADER);
        seen.push(token);
        if (token !== "s3cret") {
          return {
            status: 401,
            body: { error: "This control needs the dashboard token.", needs_token: true },
          };
        }
        return {
          body: {
            active: true,
            mode: "both",
            elapsed: 0,
            remaining: 120,
            reason: "",
            tmax: 45,
            max_temp: 80,
            cpu_count: 6,
            gpu_available: true,
            cpu_tool: "stress-ng",
          },
        };
      },
    });
    renderApp("/system/performance");
    const sw = await screen.findByRole("switch", { name: "Stress test" });
    await waitFor(() => expect(sw).toBeEnabled());
    fireEvent.click(sw);

    const dialog = await screen.findByRole("dialog", { name: "Dashboard token needed" });
    fireEvent.change(within(dialog).getByLabelText("Token"), { target: { value: "s3cret" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and continue" }));

    await waitFor(() => expect(seen).toEqual([null, "s3cret"]));
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe("s3cret");
    expect(await screen.findByText(/Stress test on/)).toBeInTheDocument();
  });
});

describe("Diagnose", () => {
  it("runs the board checks and shows a report", async () => {
    fakeApi({
      "GET /api/pcb": () => ({
        body: {
          score: 90,
          status: "warn",
          crit: 0,
          warn: 1,
          checks: [
            { id: "pcie", name: "PCIe link", status: "warn", detail: "Gen2 x1, expected Gen3 x4" },
          ],
          log: ["pcieport: link down"],
          ts: 1,
        },
      }),
      "GET /api/scan": () => ({
        body: { failed: ["nvzramconfig.service"], errors: [], jetpack: "R36.4.3", cuda: true },
      }),
    });
    renderApp("/diagnose");
    expect(screen.getByText("What it checks")).toBeInTheDocument();
    const run = await screen.findByRole("button", { name: "Run diagnosis" });
    await waitFor(() => expect(run).toBeEnabled());
    fireEvent.click(run);

    expect(await screen.findByText("Gen2 x1, expected Gen3 x4")).toBeInTheDocument();
    expect(screen.getByText("nvzramconfig.service")).toBeInTheDocument();
    expect(screen.getByText("R36.4.3")).toBeInTheDocument();
    expect(screen.getByText(/pcieport: link down/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run again" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Needs attention" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy report" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask the assistant" })).toBeInTheDocument();
  });
});

describe("Settings", () => {
  it("offers the fault simulator only in demo mode", async () => {
    fakeApi();
    const { unmount } = renderApp("/settings/access");
    expect(
      await screen.findByText(/own browser, so the controls work without a token/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Simulate a fault")).not.toBeInTheDocument();
    unmount();

    resetTelemetry();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    renderApp("/settings");
    expect(await screen.findByText("Simulate a fault")).toBeInTheDocument();
  });

  it("opens on General and offers a theme that follows the device", async () => {
    fakeApi();
    renderApp("/settings");
    expect(await screen.findByRole("link", { name: "General" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await choose("Theme", "Same as device");
    expect(localStorage.getItem("jetson-theme")).toBe("system");
    await choose("Update rate", /Relaxed/);
    expect(localStorage.getItem("jetson-refresh-ms")).toBe("5000");
  });

  it("saves stress limits on the Jetson and refuses values outside the safe range", async () => {
    const saved = {
      stress: { max_temp: 80, max_seconds: 600, cooldown_seconds: 600, max_oc_events: 25 },
      ram: { models: true, tasks: null },
      bounds: {
        max_temp: { min: 50, max: 95, int: false },
        max_seconds: { min: 30, max: 3600, int: true },
        cooldown_seconds: { min: 0, max: 3600, int: true },
        max_oc_events: { min: 1, max: 100, int: true },
      },
      env_defaults: { max_temp: 80, max_seconds: 600, cooldown_seconds: 600, max_oc_events: 25 },
      ram_tasks: [],
    };
    let sent: unknown;
    fakeApi({
      "GET /api/settings": () => ({ body: saved }),
      "POST /api/settings": (body) => {
        sent = body;
        return { body: { ...saved, stress: { ...saved.stress, max_temp: 75 } } };
      },
    });
    renderApp("/settings/performance");
    const field = await screen.findByLabelText(/Stop at temperature/);
    const save = screen.getByRole("button", { name: "Save limits" });
    expect(save).toBeDisabled();

    fireEvent.change(field, { target: { value: "99" } });
    expect(save).toBeDisabled();
    expect(screen.getByText("Enter 50 to 95.")).toBeInTheDocument();

    fireEvent.change(field, { target: { value: "75" } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(sent).toEqual({ stress: { max_temp: 75 } }));
  });

  const admin = (helper = true) => ({
    helper,
    clocks: { available: true, on: false, cpu_min_mhz: 729, cpu_max_mhz: 1510 },
    fan: { available: true, profiles: ["quiet", "cool"], current: "quiet", service: "active" },
    swap: { devices: [], swapfile_gb: 0, sizes_gb: [0, 2, 4, 8, 16], disk_free_gb: 100 },
    boot: { mode: "desktop", target: "graphical.target", running_desktop: true },
    services: [
      {
        id: "ollama",
        label: "Ollama",
        note: "x",
        restart: true,
        installed: true,
        enabled: true,
        active: true,
      },
    ],
    hostname: { name: "orin" },
  });

  it("lists every power mode and asks before switching", async () => {
    let sent: unknown;
    fakeApi({
      "GET /api/admin": () => ({ body: admin() }),
      "POST /api/power": (body) => {
        sent = body;
        return {
          body: {
            mode_name: "7W",
            mode_id: 3,
            maxn: false,
            normal_name: "25W",
            available: true,
            can_change: true,
            modes: [],
          },
        };
      },
    });
    renderApp("/settings/performance");
    const radio = await screen.findByRole("radio", { name: /7W/ });
    expect(screen.getByRole("radio", { name: /MAXN_SUPER/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /25W/ })).toBeChecked();
    fireEvent.click(radio);
    expect(sent).toBeUndefined(); // nothing happens until it is confirmed
    fireEvent.click(await screen.findByRole("button", { name: "Switch to 7W" }));
    await waitFor(() => expect(sent).toEqual({ mode_id: 3 }));
  });

  it("turns max clocks on, and explains the helper when it is missing", async () => {
    let sent: unknown;
    fakeApi({
      "GET /api/admin": () => ({ body: admin() }),
      "POST /api/admin/clocks": (body) => {
        sent = body;
        return { body: {} };
      },
    });
    const { unmount } = renderApp("/settings/performance");
    fireEvent.click(await screen.findByRole("switch", { name: "Maximum clocks" }));
    await waitFor(() => expect(sent).toEqual({ on: true }));
    unmount();

    fakeApi({ "GET /api/admin": () => ({ body: admin(false) }) });
    renderApp("/settings/performance");
    expect(await screen.findByRole("switch", { name: "Maximum clocks" })).toBeDisabled();
    expect(screen.getAllByText(/install.sh --admin/).length).toBeGreaterThan(0);
  });

  it("needs a confirmation before it restarts the Jetson", async () => {
    let sent: unknown;
    fakeApi({
      "GET /api/admin": () => ({ body: admin() }),
      "POST /api/admin/system": (body) => {
        sent = body;
        return { body: { ok: true } };
      },
    });
    renderApp("/settings/maintenance");
    const button = await screen.findByRole("button", { name: "Restart Jetson" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(sent).toBeUndefined();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Restart Jetson" }));
    await waitFor(() => expect(sent).toEqual({ action: "reboot", confirm: true }));
  });

  it("keeps a new token in this browser and shows it once", async () => {
    fakeApi({
      "GET /api/admin": () => ({ body: admin() }),
      "POST /api/admin/token": () => ({ body: { token: "fresh-token-123" } }),
    });
    renderApp("/settings/access");
    const open = await screen.findByRole("button", { name: "New token" });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    fireEvent.click(await screen.findByRole("button", { name: "Make a new token" }));
    expect(await screen.findByText("fresh-token-123")).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe("fresh-token-123");
  });

  it("changes the temperature unit and the alert limits, and keeps them", async () => {
    fakeApi();
    const { unmount } = renderApp("/settings/general");
    await choose(screen.findByRole("combobox", { name: "Temperature unit" }), /Fahrenheit/);
    expect(localStorage.getItem("jetson-temp-unit")).toBe("F");
    unmount();

    renderApp("/settings/alerts");
    await choose(screen.findByRole("combobox", { name: "Temperature limit" }), /194/);
    expect(JSON.parse(localStorage.getItem("jetson-alerts") ?? "{}").temp.limit).toBe(90);
  });
});
