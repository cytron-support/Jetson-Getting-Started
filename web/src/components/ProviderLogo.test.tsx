import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AiProviderId } from "../api/types";
import { ProviderLogo } from "./ProviderLogo";

const ids: AiProviderId[] = ["anthropic", "openai", "openrouter", "ollama"];

describe("ProviderLogo", () => {
  it.each(ids)("draws a decorative mark for %s", (id) => {
    const { container } = render(<ProviderLogo provider={id} size={20} />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("width")).toBe("20");
    expect(container.querySelector("path")?.getAttribute("d")?.length).toBeGreaterThan(40);
  });

  it("follows the theme text colour, including Claude", () => {
    for (const id of ids) {
      const svg = render(<ProviderLogo provider={id} />).container.querySelector("svg");
      expect(svg?.getAttribute("fill")).toBe("currentColor");
    }
  });
});
