import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeApi, renderApp } from "../../test/fakeApi";

beforeEach(() => {
  localStorage.clear();
  fakeApi();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Home", () => {
  it("shows live statistics, the parts and a WebGL fallback in jsdom", async () => {
    renderApp("/");
    expect(await screen.findByText(/needs WebGL/)).toBeInTheDocument();
    const stats = await screen.findByRole("group", { name: "Live statistics" });
    expect(within(stats).getByText("Health")).toBeInTheDocument();
    expect(within(stats).getByText("Power")).toBeInTheDocument();
    const parts = screen.getByRole("complementary", { name: "Hardware parts" });
    expect(within(parts).getAllByRole("button", { expanded: false }).length).toBeGreaterThanOrEqual(
      10,
    );
  });

  it("opens a part's live detail in place", async () => {
    renderApp("/");
    const parts = await screen.findByRole("complementary", { name: "Hardware parts" });
    const usb = await within(parts).findByRole("button", { name: /^USB/ });
    fireEvent.click(usb);
    expect(usb).toHaveAttribute("aria-expanded", "true");
    expect(within(parts).getByText("Port 1")).toBeInTheDocument();
    fireEvent.click(usb);
    expect(usb).toHaveAttribute("aria-expanded", "false");
  });

  it("collapses the parts panel to a tab", async () => {
    renderApp("/");
    fireEvent.click(await screen.findByRole("button", { name: "Hide the parts panel" }));
    expect(document.getElementById("parts-list")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the parts panel" }));
    expect(document.getElementById("parts-list")).not.toBeNull();
  });

  it("shows Thermal tools and the scale only in Thermal mode", async () => {
    renderApp("/");
    const bar = await screen.findByRole("toolbar", { name: "3D view controls" });
    expect(within(bar).queryByRole("button", { name: "Hottest" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thermal" }));
    expect(within(bar).getByRole("button", { name: "Hottest" })).toBeInTheDocument();
    expect(screen.getByLabelText("Temperature scale")).toBeInTheDocument();
  });

  it("hides the panels in focus mode with F and brings them back with Escape", async () => {
    renderApp("/");
    await screen.findByRole("toolbar", { name: "3D view controls" });
    act(() => {
      fireEvent.keyDown(document, { key: "f" });
    });
    expect(screen.queryByRole("toolbar", { name: "3D view controls" })).toBeNull();
    expect(screen.getByRole("button", { name: /Exit focus/ })).toBeInTheDocument();
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(screen.getByRole("toolbar", { name: "3D view controls" })).toBeInTheDocument();
  });

  it("opens view options and closes them with Escape", async () => {
    renderApp("/");
    fireEvent.click(await screen.findByRole("button", { name: "View options" }));
    expect(screen.getByRole("switch", { name: "Part labels" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(screen.getByRole("switch", { name: "Part labels" }));
    expect(screen.getByRole("switch", { name: "Part labels" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("switch", { name: "Part labels" })).toBeNull();
    // Escape in the popover must not also leave anything else
    expect(screen.getByRole("toolbar", { name: "3D view controls" })).toBeInTheDocument();
  });
});
