import { afterEach, describe, expect, it } from "vitest";
import { deg } from "./format";
import { setTempUnit, tempNum, tempUnitLabel } from "./temp";

afterEach(() => setTempUnit("C"));

describe("temperature unit", () => {
  it("shows Celsius by default and converts for display only", () => {
    expect(deg(45)).toBe("45 °C");
    setTempUnit("F");
    expect(deg(45)).toBe("113 °F");
    expect(tempNum(100)).toBe(212);
    expect(tempUnitLabel()).toBe("°F");
  });

  it("passes missing readings through", () => {
    setTempUnit("F");
    expect(tempNum(null)).toBeNull();
    expect(tempNum(undefined)).toBeUndefined();
    expect(deg(null)).toBe("n/a");
  });
});
