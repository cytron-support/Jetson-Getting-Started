"""One assistant answer, as a stream of events for the browser.

Models that can call tools look things up themselves, at most AI_MAX_LOOKUPS times and within
AI_TIME_BUDGET seconds; after that they must answer with what they have. Models that cannot
("guided" mode) get the lookups the server picks from the question, made up front.

Events (dicts, sent to the browser as server-sent events):
  start    {provider, model, mode: "tools" | "guided", cloud}
  check    {label}                  a lookup was made ("Checked: …")
  step     {}                       lookups happened; text after this is a new paragraph
  text     {delta}                  part of the answer
  suggest  {action, label, reason}  offer a dashboard action as a button
  done     {usage: {input, output}, lookups, limited}
"""
import time

from .. import config
from . import prompts, providers, tools
from .context import pick_lookups, summary


def answer(provider, model, history, focus=None, src=None, clock=time.monotonic):
    """Yield the events for one answer. history: [{"role": "user"|"assistant", "content"}],
    ending with the user's question. Raises providers.ProviderError when the provider fails."""
    src = src or tools.LiveSource()
    cloud = providers.PROVIDERS[provider]["cloud"]
    use_tools = providers.supports_tools(provider, model)
    yield {"type": "start", "provider": provider, "model": model,
           "mode": "tools" if use_tools else "guided", "cloud": cloud}

    clip = 4000 if cloud else 2000  # lookup results; a local model has a small context
    live = "# This board now\n\n" + summary(src.snapshot(), src)
    if focus:
        live += f"\n\n# The user is asking about\n\n{focus['label']}" + \
            (f": {focus['detail']}" if focus.get("detail") else "")

    if not use_tools:
        blocks = []
        for name, args in pick_lookups(history[-1]["content"], config.AI_MAX_LOOKUPS):
            label, content, _ = tools.run(src, name, args, clip)
            yield {"type": "check", "label": label}
            blocks.append(f"{label}:\n{content}")
        if blocks:
            live += "\n\n# Looked up for this question\n\n" + "\n\n".join(blocks)

    system = (prompts.instructions(use_tools), live)
    turns = [{"role": m["role"], "content": m["content"]} for m in history]
    deadline = clock() + config.AI_TIME_BUDGET
    usage = {"input": 0, "output": 0}
    lookups, suggested, wrote = 0, set(), False
    final = not use_tools
    limited = False

    for _ in range(config.AI_MAX_LOOKUPS + 3):  # each round is one model call
        if not final and clock() > deadline:
            final, limited = True, True
        calls, text = [], ""
        for kind, val in providers.stream(provider, model, system, turns,
                                          tools.TOOLS if use_tools else None, final):
            if kind == "text":
                text += val
                wrote = wrote or bool(val.strip())
                yield {"type": "text", "delta": val}
            elif kind == "tool":
                calls.append(val)
            elif kind == "usage":
                usage["input"] += val.get("input") or 0
                usage["output"] += val.get("output") or 0
        if not calls or final:
            break
        turns.append({"role": "assistant", "content": text, "calls": calls})
        for call in calls:
            if call["name"] == "suggest_action":
                _, content, sug = tools.run(src, call["name"], call["args"], clip)
                if sug and sug["action"] not in suggested:
                    suggested.add(sug["action"])
                    yield {"type": "suggest", **sug}
            elif lookups >= config.AI_MAX_LOOKUPS:
                content = "Lookup limit reached. Answer now with what you have."
                limited = True
            else:
                lookups += 1
                label, content, _ = tools.run(src, call["name"], call["args"], clip)
                if label:
                    yield {"type": "check", "label": label}
            turns.append({"role": "tool", "id": call["id"], "name": call["name"], "content": content})
        if lookups >= config.AI_MAX_LOOKUPS:
            final = True
        if text.strip():
            yield {"type": "step"}

    if not wrote:
        yield {"type": "text", "delta": "The model did not write an answer. Try again, or pick another model."}
    yield {"type": "done", "usage": usage, "lookups": lookups, "limited": limited}
