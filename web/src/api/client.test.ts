import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  getStats,
  streamChat,
  postStress,
  TOKEN_HEADER,
  TOKEN_STORAGE_KEY,
} from "./client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("api client", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    localStorage.clear();
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  function lastHeaders(): Record<string, string> {
    const init = fetchMock.mock.calls.at(-1)?.[1];
    return (init?.headers ?? {}) as Record<string, string>;
  }

  it("sends the dashboard token header when one is stored", async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, "s3cret");
    fetchMock.mockResolvedValue(jsonResponse({ active: false }));
    await postStress({ action: "stop" });
    expect(lastHeaders()[TOKEN_HEADER]).toBe("s3cret");
  });

  it("omits the token header when none is stored", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ cpu: 1 }));
    await getStats();
    expect(lastHeaders()[TOKEN_HEADER]).toBeUndefined();
  });

  it("posts JSON with a Content-Type header", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ active: true }));
    await postStress({ action: "start", mode: "cpu", seconds: 60 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/stress");
    expect(init?.method).toBe("POST");
    expect(lastHeaders()["Content-Type"]).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({ action: "start", mode: "cpu", seconds: 60 });
  });

  it("throws ApiError with the parsed body on non-2xx", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: "openai needs an API key.", needs_key: true, provider: "openai" }, 401),
    );
    const err = await streamChat({ messages: [{ role: "user", content: "hi" }] }, () => {}).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ApiError);
    const apiErr = err as ApiError;
    expect(apiErr.status).toBe(401);
    expect(apiErr.body?.needs_key).toBe(true);
    expect(apiErr.needsKey).toBe(true);
    expect(apiErr.provider).toBe("openai");
    expect(apiErr.message).toBe("openai needs an API key.");
  });

  it("streams chat events, even when one is split across chunks", async () => {
    const enc = new TextEncoder();
    const parts = [
      'data: {"type":"start","mode":"tools"}\n\ndata: {"type":"te',
      'xt","delta":"Hel"}\n\n: comment\n\n',
      'data: {"type":"text","delta":"lo"}\n\ndata: {"type":"done"}\n\n',
    ];
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        parts.forEach((p) => c.enqueue(enc.encode(p)));
        c.close();
      },
    });
    fetchMock.mockResolvedValue(new Response(body, { status: 200 }));
    const got: string[] = [];
    await streamChat({ messages: [{ role: "user", content: "hi" }] }, (e) =>
      got.push(e.type === "text" ? e.delta : e.type),
    );
    expect(got).toEqual(["start", "Hel", "lo", "done"]);
  });

  it("exposes needs_token on 401", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "Token required", needs_token: true }, 401));
    await expect(postStress({ action: "stop" })).rejects.toMatchObject({
      status: 401,
      needsToken: true,
    });
  });

  it("throws ApiError with status 0 on network failure", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(getStats()).rejects.toMatchObject({ name: "ApiError", status: 0, body: null });
  });

  it("handles a non-JSON error body", async () => {
    fetchMock.mockResolvedValue(new Response("<html>oops</html>", { status: 500 }));
    await expect(getStats()).rejects.toMatchObject({ status: 500, body: null });
  });
});
