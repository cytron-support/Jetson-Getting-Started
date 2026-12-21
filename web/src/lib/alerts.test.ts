import { describe, expect, it } from "vitest";
import type { Stats } from "../api/types";
import { DEFAULT_ALERTS, evaluate, initialAlertState, type AlertPrefs } from "./alerts";

const stats = (over: Partial<Stats> = {}) =>
  ({
    tmax: 50,
    mem: 40,
    disk: 40,
    rpm: 3000,
    pwm: 50,
    oc_events: 0,
    ...over,
  }) as Stats;

describe("alerts", () => {
  it("fires once when a limit is passed and again only after the reading recovers", () => {
    let state = initialAlertState();
    const hot = stats({ tmax: 88 });

    let r = evaluate(hot, DEFAULT_ALERTS, state);
    expect(r.messages).toHaveLength(1);
    state = r.state;

    r = evaluate(hot, DEFAULT_ALERTS, state);
    expect(r.messages).toHaveLength(0); // still hot: no repeat

    r = evaluate(stats({ tmax: 83 }), DEFAULT_ALERTS, r.state);
    expect(r.messages).toHaveLength(0); // dropped, but not by the 5-degree margin
    r = evaluate(hot, DEFAULT_ALERTS, r.state);
    expect(r.messages).toHaveLength(0);

    r = evaluate(stats({ tmax: 70 }), DEFAULT_ALERTS, r.state); // recovered
    r = evaluate(hot, DEFAULT_ALERTS, r.state);
    expect(r.messages).toHaveLength(1);
  });

  it("says nothing for a switched-off alert or a missing reading", () => {
    const off: AlertPrefs = { ...DEFAULT_ALERTS, temp: { on: false, limit: 70 } };
    expect(evaluate(stats({ tmax: 95 }), off, initialAlertState()).messages).toHaveLength(0);
    expect(
      evaluate(stats({ tmax: null, disk: null }), DEFAULT_ALERTS, initialAlertState()).messages,
    ).toHaveLength(0);
  });

  it("notices a fan that is asked to spin but reports no speed", () => {
    const r = evaluate(stats({ rpm: 0, pwm: 60 }), DEFAULT_ALERTS, initialAlertState());
    expect(r.messages[0]).toMatch(/fan/i);
    expect(
      evaluate(stats({ rpm: 0, pwm: 0 }), DEFAULT_ALERTS, initialAlertState()).messages,
    ).toHaveLength(0);
  });

  it("alerts on new over-current events but not on the count it starts with", () => {
    let r = evaluate(stats({ oc_events: 7 }), DEFAULT_ALERTS, initialAlertState());
    expect(r.messages).toHaveLength(0);
    r = evaluate(stats({ oc_events: 8 }), DEFAULT_ALERTS, r.state);
    expect(r.messages[0]).toMatch(/over-current/i);
    r = evaluate(stats({ oc_events: 8 }), DEFAULT_ALERTS, r.state);
    expect(r.messages).toHaveLength(0);
  });
});
