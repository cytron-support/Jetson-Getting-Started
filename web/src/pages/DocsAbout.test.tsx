import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTelemetry } from "../api/telemetry";
import { DOCS, MORE, filterDocs, jetsonLinuxMajor, releaseNote, startHere } from "../lib/docs";
import { fakeApi, renderApp } from "../test/fakeApi";

beforeEach(() => {
  resetTelemetry();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetTelemetry();
});

describe("docs data", () => {
  it("only links to https pages on known hosts, without duplicates", () => {
    const hosts = new Set([
      "developer.nvidia.com",
      "docs.nvidia.com",
      "www.nvidia.com",
      "forums.developer.nvidia.com",
      "www.jetson-ai-lab.com",
      "my.cytron.io",
      "t.me",
      "github.com",
      "www.youtube.com",
    ]);
    const all = [...DOCS, ...MORE];
    for (const d of all) {
      const u = new URL(d.href);
      expect(u.protocol).toBe("https:");
      expect(hosts.has(u.hostname)).toBe(true);
    }
    expect(new Set(all.map((d) => d.href)).size).toBe(all.length);
    // a picture is either on an https site or a file bundled with the app
    for (const d of all) if (d.image) expect(d.image).toMatch(/^(https:\/\/|\/)/);
    // every guide has a picture, so no card is left as a bare text box
    expect(DOCS.filter((d) => !d.image).map((d) => d.title)).toEqual([]);
    // and no picture is used twice
    const pics = DOCS.map((d) => d.image);
    expect(new Set(pics).size).toBe(pics.length);
  });

  it("filters on every word, ignoring case", () => {
    expect(filterDocs(DOCS, "pytorch").map((d) => d.title)).toHaveLength(1);
    expect(filterDocs([...DOCS, ...MORE], "nvidia forum").length).toBe(1);
    expect(filterDocs(DOCS, "")).toHaveLength(DOCS.length);
    expect(filterDocs(DOCS, "zzzz")).toHaveLength(0);
  });
});

describe("release matching", () => {
  it("reads the Jetson Linux release and compares it with a guide", () => {
    expect(jetsonLinuxMajor("# R36 (release), REVISION: 4.3, GCID: 1")).toBe(36);
    expect(jetsonLinuxMajor("R39 (release) REVISION: 2.0")).toBe(39);
    expect(jetsonLinuxMajor("n/a")).toBeNull();
    const jp72 = DOCS.find((d) => d.release === 39);
    expect(jp72).toBeTruthy();
    expect(releaseNote(jp72!, 39)).toEqual({ match: true, text: "Matches your board" });
    expect(releaseNote(jp72!, 36)?.text).toBe("For Jetson Linux 39, yours is 36");
    expect(releaseNote(jp72!, null)?.match).toBe(false);
    expect(releaseNote(DOCS[1]!, 36)).toBeNull(); // a guide with no release says nothing
  });

  it("puts the first steps in order", () => {
    expect(startHere(DOCS).map((d) => d.start)).toEqual([1, 2, 3]);
  });
});

describe("Docs page", () => {
  it("lists NVIDIA and Cytron guides that open safely in a new tab, and can be searched", async () => {
    fakeApi();
    renderApp("/docs");
    expect(await screen.findByRole("heading", { level: 1, name: "Docs" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "NVIDIA" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Cytron" })).toBeInTheDocument();

    const jetpack = screen.getByRole("link", { name: /^JetPack SDK/ });
    expect(jetpack).toHaveAttribute("href", "https://developer.nvidia.com/embedded/jetpack");
    expect(jetpack).toHaveAttribute("target", "_blank");
    expect(jetpack.getAttribute("rel")).toContain("noopener");

    // the first steps are listed once, in their own row
    const start = screen.getByRole("heading", { name: "Start here" }).closest("section");
    expect(within(start as HTMLElement).getAllByRole("link")).toHaveLength(3);
    expect(screen.getAllByRole("link", { name: /Jetson AI Lab/ })).toHaveLength(1);
    // previews are decorative: no alt text to read out, and a broken one falls back to a tile
    const pics = document.querySelectorAll<HTMLImageElement>(".doc-thumb img");
    expect(pics.length).toBeGreaterThan(10);
    fireEvent.error(pics[0]!);
    expect(document.querySelectorAll(".doc-thumb.is-empty").length).toBeGreaterThan(0);
    // no repeated source name or web address on the cards
    expect(screen.queryByText("developer.nvidia.com")).toBeNull();
    expect(screen.queryByText("my.cytron.io")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search guides"), { target: { value: "pytorch" } });
    expect(screen.getByText("1 guide matches.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "NVIDIA" })).toBeNull();
    expect(screen.getByRole("link", { name: /PyTorch with CUDA/ })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search guides"), { target: { value: "zzzz" } });
    expect(await screen.findByText(/No guides match/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByRole("heading", { name: "Start here" })).toBeInTheDocument();
  });
});

describe("About page", () => {
  it("names the product, shows the version and says whether it is connected", async () => {
    fakeApi();
    renderApp("/about");
    expect(await screen.findByRole("heading", { level: 1, name: "About" })).toBeInTheDocument();
    const hero = document.querySelector(".about-hero") as HTMLElement;
    expect(within(hero).getByText("NVIDIA Jetson Orin Nano")).toBeInTheDocument();
    expect(within(hero).getByText("Getting Started")).toBeInTheDocument();
    expect(within(hero).getByText(/^v\d+\.\d+\.\d+/)).toBeInTheDocument();
    // the round mark replaces the old wordmark picture
    expect(hero.querySelector("img")).toBeNull();
    expect(within(hero).getByRole("link", { name: "Cytron Technologies website" })).toHaveAttribute(
      "href",
      "https://www.cytron.io",
    );
  });

  it("does not repeat what the System page shows about the board", async () => {
    fakeApi();
    renderApp("/about");
    await screen.findByRole("heading", { level: 1, name: "About" });
    for (const label of ["Model", "Hostname", "Host name", "Kernel", "OS", "Jetson Linux"])
      expect(screen.queryByText(label)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Your board" })).toBeNull();
    expect(screen.queryByText("orin-test")).toBeNull();
  });

  it("copies support info without the hostname or address", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fakeApi();
    renderApp("/about");
    const button = await screen.findByRole("button", { name: "Copy support info" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = String(writeText.mock.calls[0]?.[0]);
    expect(text).toMatch(/^NVIDIA Jetson Orin Nano Getting Started v\d/);
    expect(text).toContain("Model:");
    expect(text).toContain("Kernel:");
    expect(text).not.toContain("orin-test"); // hostname stays private
    expect(text).not.toMatch(/Host|Address/);
  });

  it("cannot copy support info in the simulated demo", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
    renderApp("/about");
    expect(await screen.findByRole("button", { name: "Copy support info" })).toBeDisabled();
  });

  it("links to Docs and to Cytron's help, and folds the kit reference", async () => {
    fakeApi();
    renderApp("/about");
    const help = (await screen.findByRole("heading", { name: "Help and community" })).closest(
      "section",
    ) as HTMLElement;
    expect(screen.getByRole("link", { name: "Open Docs" })).toHaveAttribute("href", "/docs");
    expect(
      within(help).getByRole("link", { name: /Jetson community on Telegram/ }),
    ).toHaveAttribute("href", "https://t.me/nvidiajetson_cytron");
    // the comparison starts open; the other two start closed and open on click
    const folds = Array.from(document.querySelectorAll("details.about-fold"));
    expect(folds).toHaveLength(3);
    expect(folds.map((d) => (d as HTMLDetailsElement).open)).toEqual([true, false, false]);
    fireEvent.click(screen.getByText("On the carrier board"));
    expect((folds[1] as HTMLDetailsElement).open).toBe(true);
    expect(
      screen.getByRole("columnheader", { name: "NVIDIA Jetson Orin Nano Super Developer Kit" }),
    ).toBeInTheDocument();
    expect(screen.getByText("67 TOPS (sparse)")).toBeInTheDocument();
    expect(screen.getByText("7 W, 15 W, 25 W")).toBeInTheDocument();
  });

  it("describes the carrier board and every Cytron kit, with no prices", async () => {
    fakeApi();
    renderApp("/about");
    await screen.findByRole("heading", { name: "Kit reference" });
    expect(screen.getByText("Camera")).toBeInTheDocument();
    for (const name of [
      "Developer Kit",
      "Production Kit",
      "Deployment Kit",
      "Vision Deployment Kit",
      "Training Kit",
    ])
      expect(screen.getByText(name)).toBeInTheDocument();
    const source = screen.getByRole("link", { name: "Cytron's kit page" });
    expect(source).toHaveAttribute(
      "href",
      "https://my.cytron.io/c-jetson-orin/p-nvidia-jetson-orin-nano-8gb-kits",
    );
    expect(source).toHaveAttribute("target", "_blank");
    expect(screen.queryByText(/RM\s?\d/)).toBeNull();
    expect(screen.getByText(/trademarks of NVIDIA Corporation/)).toBeInTheDocument();
  });

  it("is reachable from the rail and marks itself current", async () => {
    fakeApi();
    renderApp("/");
    const nav = screen.getByRole("navigation", { name: "Sections" });
    fireEvent.click(within(nav).getByRole("link", { name: "About" }));
    expect(await screen.findByRole("heading", { level: 1, name: "About" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "About" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
