/**
 * Temperature unit. Readings and limits are always kept in °C (the Jetson reports °C, and the
 * stress limit is saved in °C); only what is shown changes. The unit lives here, not in React
 * state, so every formatter can read it; SettingsProvider sets it and re-draws the page.
 */
export type TempUnit = "C" | "F";

export const TEMP_UNIT_KEY = "jetson-temp-unit";

let unit: TempUnit = (() => {
  try {
    return localStorage.getItem(TEMP_UNIT_KEY) === "F" ? "F" : "C";
  } catch {
    return "C";
  }
})();

export const getTempUnit = (): TempUnit => unit;

export function setTempUnit(next: TempUnit) {
  unit = next;
  try {
    localStorage.setItem(TEMP_UNIT_KEY, next);
  } catch {
    /* storage unavailable: the choice lasts until reload */
  }
}

/** A °C reading in the chosen unit. null and undefined pass through. */
export function tempNum<T extends number | null | undefined>(celsius: T): T {
  if (typeof celsius !== "number") return celsius;
  return (unit === "F" ? (celsius * 9) / 5 + 32 : celsius) as T;
}

/** "°C" or "°F". */
export const tempUnitLabel = (): string => `°${unit}`;
