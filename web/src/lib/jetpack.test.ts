import { describe, expect, it } from "vitest";
import { releaseName } from "./jetpack";

describe("releaseName", () => {
  it("names JetPack and L4T for a known release", () => {
    expect(releaseName("# R36 (release), REVISION: 4.3, GCID: 38968081, BOARD: generic")).toBe(
      "JetPack 6.2 · L4T 36.4.3",
    );
  });

  it("treats a bare x.y revision as x.y.0", () => {
    expect(releaseName("# R36 (release), REVISION: 4.0")).toBe("JetPack 6.1 · L4T 36.4.0");
  });

  it("shows only L4T for a release it does not know", () => {
    expect(releaseName("# R35 (release), REVISION: 6.1")).toBe("L4T 35.6.1");
  });

  it("returns null when there is no release line", () => {
    expect(releaseName("n/a")).toBeNull();
    expect(releaseName("")).toBeNull();
    expect(releaseName(undefined)).toBeNull();
  });
});
