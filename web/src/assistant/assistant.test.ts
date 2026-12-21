import { describe, expect, it } from "vitest";
import { initialDemoStats } from "../api/mock";
import { answerCost, tokens } from "../lib/format";
import { parseBlocks } from "./markdownParse";
import { memoryFit, memoryNote } from "./memory";
import { historyFor, type Msg } from "./store";
import { suggestedQuestions } from "./suggestions";

describe("memoryFit", () => {
  const model = { id: "big", label: "big", tools: true, size_mb: 3000, need_mb: 4000 };
  it("is fine with room to spare, tight under 1 GB left, and no-fit beyond free RAM", () => {
    expect(memoryFit(model, 6000).level).toBe("ok");
    expect(memoryFit(model, 4500).level).toBe("tight");
    expect(memoryFit(model, 3000).level).toBe("no-fit");
  });
  it("counts other loaded models as free, and a loaded model as fitting", () => {
    expect(memoryFit(model, 3000, [{ name: "small", size_mb: 2500 }]).level).toBe("ok");
    expect(memoryFit(model, 100, [{ name: "big", size_mb: 3600 }]).level).toBe("loaded");
  });
  it("says nothing when the board cannot report free memory", () => {
    const fit = memoryFit(model, null);
    expect(fit.level).toBe("unknown");
    expect(memoryNote(fit)).toBeNull();
  });
  it("writes the sizes in GB", () => {
    expect(memoryNote(memoryFit(model, 3000))).toBe(
      "Needs about 3.9 GB · 2.9 GB free. It will not fit: the board may slow down or stop apps.",
    );
  });
});

describe("parseBlocks", () => {
  it("reads paragraphs, headings, lists and code", () => {
    const blocks = parseBlocks(
      "The fan is fine.\n\n## Check it\n- **Speed:** 2150 rpm\n- PWM 28%\n1. Run `sudo tegrastats`\n2. Watch\n```\nsudo tegrastats\n```",
    );
    expect(blocks.map((b) => b.kind)).toEqual(["p", "h", "ul", "ol", "code"]);
    expect(blocks[2]).toEqual({ kind: "ul", items: ["**Speed:** 2150 rpm", "PWM 28%"] });
    expect(blocks[4]).toEqual({ kind: "code", text: "sudo tegrastats" });
  });
  it("keeps an unterminated code block (still streaming)", () => {
    expect(parseBlocks("```\nls -l")).toEqual([{ kind: "code", text: "ls -l" }]);
  });
});

describe("historyFor", () => {
  it("drops failed answers and the questions they belong to", () => {
    const bot = (text: string, status: "done" | "error") =>
      ({
        id: text,
        role: "assistant",
        text,
        checks: [],
        suggestions: [],
        provider: "anthropic",
        model: "m",
        status,
      }) as Msg;
    const msgs: Msg[] = [
      { id: "1", role: "user", text: "q1" },
      bot("a1", "done"),
      { id: "2", role: "user", text: "q2" },
      bot("", "error"),
    ];
    expect(historyFor(msgs)).toEqual([
      { role: "user", content: "q1" },
      { role: "assistant", content: "a1" },
    ]);
  });
});

describe("suggestedQuestions", () => {
  it("leads with what is wrong on the board", () => {
    const s = { ...initialDemoStats(), rpm: 0, pwm: 60 };
    expect(suggestedQuestions(s, null)[0]).toBe("Why is the fan stopped?");
  });
  it("falls back to general questions, at most four", () => {
    const q = suggestedQuestions(initialDemoStats(), null);
    expect(q).toHaveLength(4);
    expect(q[0]).toBe("How is my Jetson doing?");
  });
});

describe("answer cost", () => {
  it("writes token counts in a few characters", () => {
    expect(tokens(940)).toBe("940");
    expect(tokens(3140)).toBe("3.1k");
    expect(tokens(12400)).toBe("12k");
  });
  it("lists lookups and tokens, and leaves out what was not reported", () => {
    expect(answerCost({ input: 3140, output: 412 }, 2)).toBe("2 lookups · 3.1k in, 412 out tokens");
    expect(answerCost({ input: 900, output: 80 }, 1)).toBe("1 lookup · 900 in, 80 out tokens");
    expect(answerCost({ input: 0, output: 0 }, 0)).toBe("");
    expect(answerCost(undefined, undefined)).toBe("");
  });
});
