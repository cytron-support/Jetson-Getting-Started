/**
 * The model chooser that sits in the text box, as in other chat apps: a small button showing the
 * current model, opening a list grouped by provider. Providers that are not connected are shown
 * with a way to set them up in Settings.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { AiModel, AiProvider, OllamaModel } from "../api/types";
import { CheckIcon, ChevronDownIcon } from "../components/icons";
import { ProviderLogo } from "../components/ProviderLogo";
import { gb, memoryFit } from "./memory";
import { usable, whyNot } from "./providers";
import { useAiModels, type Selection } from "./store";

/** Ollama models: say at a glance whether each one fits in the free memory. */
function fitText(
  m: AiModel,
  available: number | null | undefined,
  loaded: OllamaModel[] | undefined,
) {
  if (!m.need_mb) return null;
  const { level } = memoryFit(m, available, loaded);
  const text = {
    loaded: "In memory",
    ok: "Fits",
    tight: "Tight",
    "no-fit": "Too big",
    unknown: "",
  }[level];
  if (!text) return null;
  return (
    <span className={`mp-item-meta mp-fit-${level}`}>
      {gb(m.size_mb ?? m.need_mb)} · {text}
    </span>
  );
}

function Group({
  provider,
  selection,
  onPick,
  onSettings,
}: {
  provider: AiProvider;
  selection: Selection;
  onPick(s: Selection): void;
  onSettings(): void;
}) {
  const ok = usable(provider);
  const models = useAiModels(provider.id, ok);
  const current = selection.provider === provider.id ? selection.model : null;
  const rows: AiModel[] = [...(models.data?.models ?? [])];
  if (ok && !rows.length)
    rows.push({ id: provider.default_model, label: provider.default_model, tools: true });
  if (ok && current && !rows.some((m) => m.id === current))
    rows.unshift({ id: current, label: current, tools: true });
  const custom = provider.id === "openrouter";
  const [text, setText] = useState("");
  // OpenRouter lists hundreds of models: show a few and let people type the id
  const shown = custom ? rows.slice(0, 6) : rows;

  return (
    <div className="mp-group" role="group" aria-label={provider.label}>
      <div className="mp-group-head">
        <span className="mp-group-name">
          <ProviderLogo provider={provider.id} size={14} />
          {provider.label}
        </span>
        {!ok ? (
          <button type="button" className="mp-setup" onClick={onSettings}>
            {whyNot(provider)} · Set up
          </button>
        ) : null}
      </div>
      {ok
        ? shown.map((m) => (
            <button
              key={m.id}
              type="button"
              role="menuitemradio"
              aria-checked={current === m.id}
              className="mp-item"
              onClick={() => onPick({ provider: provider.id, model: m.id })}
            >
              <span className="mp-item-name">
                {m.label}
                {m.tools ? "" : <em> · guided</em>}
              </span>
              {fitText(m, models.data?.available_mb, models.data?.loaded) ??
                (m.size_mb ? <span className="mp-item-meta">{gb(m.size_mb)}</span> : null)}
              {current === m.id ? <CheckIcon size={16} className="mp-check" /> : null}
            </button>
          ))
        : null}
      {ok && custom ? (
        <form
          className="mp-custom"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onPick({ provider: provider.id, model: text.trim() });
          }}
        >
          <input
            value={text}
            spellCheck={false}
            placeholder="Other model id, then Enter"
            aria-label="OpenRouter model id"
            onChange={(e) => setText(e.target.value)}
          />
        </form>
      ) : null}
    </div>
  );
}

export function ModelPicker({
  providers,
  selection,
  modelLabel,
  disabled,
  onPick,
  onSettings,
}: {
  providers: AiProvider[];
  selection: Selection;
  modelLabel: string;
  disabled?: boolean;
  onPick(s: Selection): void;
  onSettings(): void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const provider = providers.find((p) => p.id === selection.provider);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape" && open) {
      e.preventDefault(); // keep the sidebar open; only the list closes
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    }
  };

  return (
    <div className="mp" ref={root} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="mp-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Model: ${modelLabel}${provider ? ` (${provider.label})` : ""}`}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <ProviderLogo provider={selection.provider} size={16} />
        <span className="mp-name">{modelLabel}</span>
        <ChevronDownIcon />
      </button>
      {open ? (
        <div className="mp-menu" id={id} role="menu" aria-label="Choose a model">
          {providers.map((p) => (
            <Group
              key={p.id}
              provider={p}
              selection={selection}
              onPick={(s) => {
                onPick(s);
                setOpen(false);
              }}
              onSettings={() => {
                setOpen(false);
                onSettings();
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
