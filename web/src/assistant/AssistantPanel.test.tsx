import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeApi, renderApp, sse, type Handler } from "../test/fakeApi";

const providers = (anthropicKey: boolean) => ({
  body: {
    providers: [
      {
        id: "anthropic",
        label: "Claude",
        cloud: true,
        needs_key: true,
        configured: anthropicKey,
        key_source: anthropicKey ? "saved" : null,
        key_hint: anthropicKey ? "…1234" : null,
        available: true,
        detail: "",
        default_model: "claude-sonnet-5-5",
      },
      {
        id: "openai",
        label: "OpenAI",
        cloud: true,
        needs_key: true,
        configured: false,
        key_source: null,
        key_hint: null,
        available: false,
        detail: "No internet connection",
        default_model: "gpt-4.1-mini",
      },
      {
        id: "openrouter",
        label: "OpenRouter",
        cloud: true,
        needs_key: true,
        configured: false,
        key_source: null,
        key_hint: null,
        available: true,
        detail: "",
        default_model: "openrouter/auto",
      },
      {
        id: "ollama",
        label: "Ollama (local)",
        cloud: false,
        needs_key: false,
        configured: true,
        key_source: null,
        key_hint: null,
        available: true,
        detail: "",
        default_model: "nemotron-3-nano:4b",
      },
    ],
    default: anthropicKey
      ? { provider: "anthropic", model: "claude-sonnet-5-5" }
      : { provider: "ollama", model: "nemotron-3-nano:4b" },
  },
});

const models: Handler = () => ({
  body: {
    provider: "anthropic",
    models: [{ id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", tools: true }],
    warning: null,
  },
});

function openPanel() {
  fireEvent.click(screen.getByRole("button", { name: "Open the assistant" }));
  return screen.getByRole("complementary", { name: "Assistant" });
}

describe("Assistant sidebar", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("opens from the title bar, streams an answer with what it checked, and closes with Esc", async () => {
    let sent: unknown;
    fakeApi({
      "GET /api/ai/providers": () => providers(true),
      "GET /api/ai/models": models,
      "POST /api/assistant/chat": (body) => {
        sent = body;
        return {
          raw: sse(
            {
              type: "start",
              provider: "anthropic",
              model: "claude-sonnet-5-5",
              mode: "tools",
              cloud: true,
            },
            { type: "check", label: "Readings: thermal" },
            {
              type: "text",
              delta: "The **Fan** reads 0 rpm. Run `sudo systemctl restart nvfancontrol`.",
            },
            {
              type: "suggest",
              action: "run_diagnosis",
              label: "Run diagnosis",
              reason: "check the board",
            },
            { type: "done", usage: { input: 10, output: 5 }, lookups: 1, limited: false },
          ),
        };
      },
    });
    renderApp("/settings");
    const panel = openPanel();
    expect(await within(panel).findByText(/sent to Anthropic/)).toBeTruthy();

    const box = within(panel).getByLabelText("Question");
    fireEvent.change(box, { target: { value: "Is my fan OK?" } });
    fireEvent.keyDown(box, { key: "Enter" });

    expect(await within(panel).findByText("Checked 1 thing")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Fan" }).className).toBe("md-part");
    expect(within(panel).getByRole("button", { name: /Copy: sudo systemctl/ })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Run diagnosis" })).toBeTruthy();
    expect(sent).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      messages: [{ role: "user", content: "Is my fan OK?" }],
    });
    // kept for next time
    expect(localStorage.getItem("jetson-assistant-chat")).toContain("Is my fan OK?");

    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(() => expect(panel.className).not.toContain("is-open"));
  });

  it("picks the model in the text box and sends nothing to a provider that is not connected", async () => {
    fakeApi({
      "GET /api/ai/providers": () => providers(false),
      "GET /api/ai/models": models,
    });
    renderApp("/settings");
    const panel = openPanel();
    const picker = await within(panel).findByRole("button", { name: /^Model:/ });
    fireEvent.click(picker);
    const menu = within(panel).getByRole("menu", { name: "Choose a model" });
    // providers that are not connected point to Settings instead of offering models
    expect(within(menu).getAllByRole("button", { name: /Not connected · Set up/ })).toHaveLength(3);
    expect(
      within(menu)
        .getByRole("menuitemradio", { name: /nemotron-3-nano:4b/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
    // Esc closes the list but keeps the sidebar open
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(within(panel).queryByRole("menu")).toBeNull();
    expect(panel.className).toContain("is-open");
  });

  it("explains a provider that needs a key and links to Settings", async () => {
    fakeApi({
      "GET /api/ai/providers": () => providers(false),
      "GET /api/ai/models": models,
      "POST /api/assistant/chat": () => ({
        status: 401,
        body: { error: "openrouter needs an API key.", needs_key: true, provider: "openrouter" },
      }),
    });
    renderApp("/settings");
    const panel = openPanel();
    fireEvent.click(await within(panel).findByRole("button", { name: /^Model:/ }));
    fireEvent.click(within(panel).getByRole("menuitemradio", { name: /nemotron-3-nano:4b/ }));
    const box = within(panel).getByLabelText("Question");
    fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Send" }));
    expect(await within(panel).findByText("This model needs an API key.")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Open AI settings" })).toBeTruthy();
    expect(within(panel).queryByText("hello")).toBeNull(); // the question is taken back
  });

  it("connects a provider from Settings", async () => {
    let saved: unknown;
    fakeApi({
      "GET /api/ai/providers": () => providers(false),
      "GET /api/ai/models": models,
      "POST /api/ai/key": (body) => {
        saved = body;
        return { body: { ok: true } };
      },
    });
    renderApp("/settings/ai");
    const row = (await screen.findByRole("heading", { name: /^Claude/ })).closest(
      "li",
    ) as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Connect" }));
    // two ways in: sign in at the provider's console, or paste a key you already have
    const link = within(row).getByRole("link", { name: /Sign in to Anthropic Console/ });
    expect(link.getAttribute("href")).toBe("https://platform.claude.com/settings/keys");
    fireEvent.click(within(row).getByRole("tab", { name: "I have an API key" }));
    fireEvent.change(within(row).getByLabelText("Claude API key"), {
      target: { value: "sk-test" },
    });
    fireEvent.click(within(row).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toMatchObject({ provider: "anthropic", key: "sk-test" }));
  });

  it("asks before loading a local model that may not fit", async () => {
    const bodies: Record<string, unknown>[] = [];
    fakeApi({
      "GET /api/ai/providers": () => providers(false),
      "GET /api/ai/models": () => ({
        body: {
          provider: "ollama",
          models: [
            {
              id: "nemotron-3-nano:4b",
              label: "nemotron-3-nano:4b",
              tools: true,
              size_mb: 2800,
              need_mb: 3760,
            },
          ],
          warning: null,
          available_mb: 3000,
          loaded: [],
        },
      }),
      "POST /api/assistant/chat": (body) => {
        bodies.push(body as Record<string, unknown>);
        return bodies.length === 1
          ? {
              status: 409,
              body: {
                error: "Not enough free memory",
                low_memory: true,
                need_mb: 3760,
                available_mb: 3000,
              },
            }
          : {
              raw: sse(
                { type: "text", delta: "Hi." },
                { type: "done", usage: { input: 1, output: 1 }, lookups: 0, limited: false },
              ),
            };
      },
    });
    renderApp("/settings");
    const panel = openPanel();
    expect(await within(panel).findByText(/It will not fit/)).toBeTruthy();
    expect(within(panel).getByText(/nothing leaves the board/)).toBeTruthy();

    const box = within(panel).getByLabelText("Question");
    fireEvent.change(box, { target: { value: "hi" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Send" }));
    fireEvent.click(await within(panel).findByRole("button", { name: "Load anyway" }));
    expect(await within(panel).findByText("Hi.")).toBeTruthy();
    expect(bodies[1]).toMatchObject({ confirm_memory: true });
  });

  it("offers Ollama when a cloud answer fails", async () => {
    let calls = 0;
    fakeApi({
      "GET /api/ai/providers": () => providers(true),
      "GET /api/ai/models": models,
      "POST /api/assistant/chat": (body) => {
        calls++;
        return calls === 1
          ? {
              raw: sse({
                type: "error",
                message: "Cannot reach Claude",
                kind: "network",
                provider: "anthropic",
                cloud: true,
              }),
            }
          : {
              raw: sse(
                {
                  type: "start",
                  provider: (body as { provider: string }).provider,
                  model: "nemotron-3-nano:4b",
                  mode: "guided",
                  cloud: false,
                },
                { type: "text", delta: "Local answer." },
                { type: "done", usage: { input: 1, output: 1 }, lookups: 0, limited: false },
              ),
            };
      },
    });
    renderApp("/settings");
    const panel = openPanel();
    await within(panel).findByText(/sent to Anthropic/);
    fireEvent.click(within(panel).getByRole("button", { name: "How is my Jetson doing?" }));
    expect(await within(panel).findByText("Cannot reach Claude")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Try with Ollama" }));
    expect(await within(panel).findByText("Local answer.")).toBeTruthy();
    expect(within(panel).getAllByText("How is my Jetson doing?")).toHaveLength(1);
  });

  it("is off in demo mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
    renderApp("/settings");
    const panel = openPanel();
    expect(await within(panel).findByText(/needs the live Jetson/)).toBeTruthy();
    expect(within(panel).getByLabelText("Question")).toHaveProperty("disabled", true);
  });
});
