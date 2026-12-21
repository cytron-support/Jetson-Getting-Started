import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as icons from "./icons";

const set = Object.entries(icons).filter(([name]) => name.endsWith("Icon"));

describe("icon set", () => {
  it.each(set)("%s is a decorative line icon", (_name, Icon) => {
    const { container } = render(<Icon />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg?.getAttribute("stroke")).toBe("currentColor");
  });

  it("thickens the stroke at small sizes and honours size", () => {
    const small = render(<icons.PlusIcon size={14} />).container.querySelector("svg");
    const big = render(<icons.PlusIcon size={24} />).container.querySelector("svg");
    expect(small?.getAttribute("width")).toBe("14");
    expect(Number(small?.getAttribute("stroke-width"))).toBeGreaterThan(
      Number(big?.getAttribute("stroke-width")),
    );
  });
});
