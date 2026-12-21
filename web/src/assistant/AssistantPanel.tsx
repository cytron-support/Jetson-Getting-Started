/**
 * The assistant sidebar: slides in from the right over any page, opened from the chat button
 * in the title bar or from "Ask about this". Esc or the button closes it; the chat stays.
 * Providers and API keys live in Settings; the model is chosen in the text box.
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { AiProvider, AiProviderId } from "../api/types";
import { useHealth } from "../app/diagnosis";
import { useTelemetry } from "../app/telemetry";
import {
  ArrowUpIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  InfoIcon,
  PlusIcon,
  RefreshIcon,
  SettingsIcon,
  SparkleIcon,
  StopIcon,
  WarningIcon,
  CheckIcon,
} from "../components/icons";
import { answerCost } from "../lib/format";
import type { Subsystem } from "../lib/health";
import { ProviderLogo } from "../components/ProviderLogo";
import { Markdown } from "./Markdown";
import { ModelPicker } from "./ModelPicker";
import { gb, memoryFit, memoryNote } from "./memory";
import { usable, whyNot } from "./providers";
import {
  useAiModels,
  useAiProviders,
  useAssistant,
  type BotMsg,
  type Msg,
  type Suggestion,
} from "./store";
import { suggestedQuestions } from "./suggestions";
import "./assistant.css";

export const PANEL_ID = "assistant-panel";
export const TOGGLE_ID = "assistant-toggle";

const CLOUD_NAME: Record<AiProviderId, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  openrouter: "OpenRouter and the model's provider",
  ollama: "",
};

/** Where a suggestion button goes: the dashboard's own control, which asks before acting. */
const ACTION_ROUTE: Record<Suggestion["action"], [string, Record<string, unknown>]> = {
  free_memory: ["/system/performance", { open: "free-memory" }],
  power_25w: ["/system/performance", { open: "power-normal" }],
  stop_stress_test: ["/system/performance", { open: "stress" }],
  run_diagnosis: ["/diagnose", { run: true }],
};

const narrow = () => window.matchMedia?.("(max-width: 760px)").matches ?? false;

type Go = (to: string, state?: Record<string, unknown>) => void;

/* ------------------------------------------------------------- messages -- */

function Checks({ msg }: { msg: BotMsg }) {
  const [open, setOpen] = useState(false);
  if (!msg.checks.length) {
    return msg.status === "streaming" && !msg.text ? <p className="as-checks">Thinking…</p> : null;
  }
  const streaming = msg.status === "streaming" && !msg.text;
  const lastCheck = msg.checks.at(-1) ?? "";
  return (
    <div className="as-checks">
      <button
        type="button"
        className="as-checks-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {streaming
          ? `Checking ${lastCheck}…`
          : `Checked ${msg.checks.length} thing${msg.checks.length > 1 ? "s" : ""}`}
        <ChevronDownIcon className={open ? "as-flip" : undefined} />
      </button>
      {open ? (
        <ul>
          {msg.checks.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ErrorBox({ msg, providers }: { msg: BotMsg; providers: AiProvider[] }) {
  const a = useAssistant();
  if (!msg.error) return null;
  const ollama = providers.find((p) => p.id === "ollama");
  const canLocal = msg.error.cloud && ollama?.available;
  return (
    <div className="as-error" role="alert">
      <p className="as-error-text">
        <WarningIcon size={16} />
        <span>{msg.error.message}</span>
      </p>
      <div className="as-error-actions">
        <button
          type="button"
          className="btn btn-secondary as-sm"
          onClick={() => a.retryWith({ provider: msg.provider, model: msg.model })}
        >
          <RefreshIcon size={14} />
          Try again
        </button>
        {canLocal && ollama ? (
          <button
            type="button"
            className="btn btn-secondary as-sm"
            onClick={() => a.retryWith({ provider: "ollama", model: ollama.default_model })}
          >
            Try with Ollama
          </button>
        ) : null}
      </div>
      {canLocal ? <p className="note">Ollama answers on this Jetson, without internet.</p> : null}
    </div>
  );
}

function CopyAnswer({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="as-copy-answer"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      {done ? "Copied" : "Copy answer"}
    </button>
  );
}

function Message({
  msg,
  providers,
  onPart,
  go,
}: {
  msg: Msg;
  providers: AiProvider[];
  onPart(key: Subsystem): void;
  go: Go;
}) {
  if (msg.role === "user") {
    return (
      <div className="as-msg as-user">
        {msg.focus ? <span className="as-chip">About: {msg.focus.label}</span> : null}
        <p>{msg.text}</p>
      </div>
    );
  }
  const streaming = msg.status === "streaming";
  return (
    <div className={`as-msg as-bot${streaming ? " is-streaming" : ""}`} aria-busy={streaming}>
      <Checks msg={msg} />
      {msg.text ? <Markdown text={msg.text} onPart={onPart} /> : null}
      {msg.suggestions.length ? (
        <div className="as-actions">
          {msg.suggestions.map((s) => (
            <button
              key={s.action}
              type="button"
              className="btn btn-secondary as-sm"
              title={s.reason || undefined}
              onClick={() => {
                const [to, state] = ACTION_ROUTE[s.action];
                go(to, state);
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
      {msg.status === "stopped" ? <p className="as-meta">Stopped.</p> : null}
      {msg.limited && msg.status === "done" ? (
        <p className="as-meta">
          Answered within the lookup limit; ask a follow-up for more detail.
        </p>
      ) : null}
      <ErrorBox msg={msg} providers={providers} />
      {msg.status === "done" ? (
        <p className="as-meta as-meta-logo">
          <ProviderLogo provider={msg.provider} size={14} />
          <span>
            {msg.model}
            {msg.mode === "guided" ? " · guided" : ""}
          </span>
          {answerCost(msg.usage, msg.lookups) ? (
            <span
              className="as-cost"
              title="Lookups the assistant made, and tokens the provider counted"
            >
              · {answerCost(msg.usage, msg.lookups)}
            </span>
          ) : null}
        </p>
      ) : null}
      {msg.status === "done" && msg.text ? <CopyAnswer text={msg.text} /> : null}
    </div>
  );
}

/* ---------------------------------------------------------------- panel -- */

const SETTINGS = "/settings/ai#ai-services";

export function AssistantPanel() {
  const a = useAssistant();
  const navigate = useNavigate();
  const { stats } = useTelemetry();
  const health = useHealth();
  const providers: AiProvider[] = useAiProviders(a.open && a.live).data?.providers ?? [];
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const sel = a.selection;
  const provider = providers.find((p) => p.id === sel?.provider);
  const ready = provider ? usable(provider) : true;
  const models = useAiModels(sel?.provider, a.open && a.live && ready);
  const current = models.data?.models.find((m) => m.id === sel?.model);
  const local = sel?.provider === "ollama";
  const fit = local ? memoryFit(current, models.data?.available_mb, models.data?.loaded) : null;
  const memNote = fit ? memoryNote(fit) : null;

  // Leaving for another page: on a small screen the panel covers it, so close it.
  const go: Go = (to, state) => {
    void navigate(to, { state });
    if (narrow()) a.setOpen(false);
  };

  useEffect(() => {
    if (a.open) input.current?.focus();
  }, [a.open, a.focus]);

  // keep the newest text in view unless the user has scrolled up to read
  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [a.messages]);

  // the text box grows with what is typed, up to its CSS limit
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  const close = () => {
    a.setOpen(false);
    document.getElementById(TOGGLE_ID)?.focus();
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!draft.trim() || a.busy || !canSend) return;
    stick.current = true;
    void a.send(draft);
    setDraft("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape" && !e.defaultPrevented) {
      e.stopPropagation();
      close();
    }
  };

  const onPart = (key: Subsystem) => go("/", { part: key });

  const empty = a.messages.length === 0;
  const canSend = a.live && !!sel && ready && !a.memoryPrompt;
  const missingKey = !!provider && provider.needs_key && !provider.configured;

  // One line above the text box about the chosen model: what blocks it, or what to know
  let notice: {
    tone: "bad" | "warn" | "info";
    text: string;
    action?: [string, () => void];
  } | null = null;
  if (a.live && provider && !ready) {
    notice = {
      tone: missingKey ? "warn" : "bad",
      text: missingKey
        ? `${provider.label} is not connected yet.`
        : provider.cloud
          ? `${provider.label}: ${whyNot(provider).toLowerCase()}.`
          : `${provider.detail || `${provider.label} is not available`}.`,
      action: ["Open AI settings", () => go(SETTINGS)],
    };
  } else if (a.needsKey) {
    notice = {
      tone: "warn",
      text: "This model needs an API key.",
      action: ["Open AI settings", () => go(SETTINGS)],
    };
  } else if (local && memNote && fit && fit.level !== "ok" && fit.level !== "loaded") {
    notice = {
      tone: fit.level === "no-fit" ? "bad" : fit.level === "tight" ? "warn" : "info",
      text: memNote,
      action:
        fit.level === "tight" || fit.level === "no-fit"
          ? ["Free memory", () => go("/system/performance", { open: "free-memory" })]
          : undefined,
    };
  } else if (current && !current.tools) {
    notice = {
      tone: "info",
      text: "Guided mode: this model cannot look things up itself, so the dashboard picks the readings for it.",
    };
  }

  const hint = !provider
    ? ""
    : provider.cloud
      ? `Questions and board readings are sent to ${CLOUD_NAME[provider.id]}.`
      : "Runs on this Jetson; nothing leaves the board.";

  return (
    <aside
      id={PANEL_ID}
      className={`as-panel${a.open ? " is-open" : ""}`}
      aria-label="Assistant"
      aria-hidden={!a.open}
      inert={!a.open}
      onKeyDown={onKeyDown}
    >
      <header className="as-head">
        <h2>Assistant</h2>
        <div className="as-head-actions">
          <button
            type="button"
            className="as-new"
            onClick={a.newChat}
            disabled={empty && !a.busy}
            title="Start a new chat"
          >
            <PlusIcon size={14} />
            New chat
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => go(SETTINGS)}
            aria-label="AI settings"
            title="AI settings"
          >
            <SettingsIcon size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={close}
            aria-label="Close the assistant"
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      <div
        className="as-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        aria-live="polite"
      >
        {empty ? (
          <div className="as-empty">
            <span className="as-empty-icon" aria-hidden="true">
              {sel ? <ProviderLogo provider={sel.provider} size={22} /> : <SparkleIcon size={22} />}
            </span>
            <h3>How can I help?</h3>
            <p>
              Ask about this Jetson: its readings, logs, ports and pins, or anything about Jetson,
              Linux and AI.
            </p>
            <div className="as-starters">
              {suggestedQuestions(stats, health).map((q) => (
                <button
                  key={q}
                  type="button"
                  className="as-starter"
                  disabled={!canSend || a.busy}
                  onClick={() => void a.send(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          a.messages.map((m) => (
            <Message key={m.id} msg={m} providers={providers} onPart={onPart} go={go} />
          ))
        )}
      </div>

      {a.memoryPrompt ? (
        <div className="as-mem-prompt" role="alert">
          <p>
            <b>{a.selection?.model}</b> needs about {gb(a.memoryPrompt.needMb)} but only{" "}
            {gb(a.memoryPrompt.freeMb)} is free. Loading it anyway can slow the board down or make
            Linux stop apps.
          </p>
          <div className="as-error-actions">
            <button
              type="button"
              className="btn btn-secondary as-sm"
              onClick={() => go("/system/performance", { open: "free-memory" })}
            >
              Free memory
            </button>
            <button
              type="button"
              className="btn btn-secondary as-sm"
              onClick={() => {
                const p = a.memoryPrompt;
                if (p) void a.send(p.question, { confirmMemory: true });
              }}
            >
              Load anyway
            </button>
            <button type="button" className="btn-text" onClick={a.dismissMemoryPrompt}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <form className="as-compose" onSubmit={submit}>
        {notice ? (
          <div className={`as-notice as-notice-${notice.tone}`} role="status">
            {notice.tone === "info" ? <InfoIcon size={16} /> : <WarningIcon size={16} />}
            <span>{notice.text}</span>
            {notice.action ? (
              <button type="button" className="as-link" onClick={notice.action[1]}>
                {notice.action[0]}
              </button>
            ) : null}
          </div>
        ) : null}
        {!a.live ? (
          <div className="as-notice as-notice-info" role="status">
            The assistant needs the live Jetson. Readings are simulated right now, so it is off.
          </div>
        ) : null}
        <div className={`as-box${canSend ? "" : " is-disabled"}`}>
          {a.focus ? (
            <span className="as-chip">
              About: {a.focus.label}
              <button type="button" aria-label="Remove" onClick={() => a.setFocus(null)}>
                <CloseIcon size={12} />
              </button>
            </span>
          ) : null}
          <label className="visually-hidden" htmlFor="as-input">
            Question
          </label>
          <textarea
            id="as-input"
            ref={input}
            rows={1}
            value={draft}
            placeholder={
              !a.live
                ? "Needs the live Jetson"
                : ready
                  ? "Ask a question"
                  : "Pick a model that is ready"
            }
            disabled={!canSend}
            maxLength={8000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="as-box-foot">
            {sel && providers.length ? (
              <ModelPicker
                providers={providers}
                selection={sel}
                modelLabel={current?.label ?? sel.model}
                disabled={!a.live}
                onPick={a.select}
                onSettings={() => go(SETTINGS)}
              />
            ) : (
              <span />
            )}
            {a.busy ? (
              <button type="button" className="as-send is-stop" onClick={a.stop} aria-label="Stop">
                <StopIcon />
              </button>
            ) : (
              <button
                type="submit"
                className="as-send"
                aria-label="Send"
                disabled={!canSend || !draft.trim()}
              >
                <ArrowUpIcon />
              </button>
            )}
          </div>
        </div>
        {hint && a.live ? <p className="as-hint">{hint}</p> : null}
      </form>
    </aside>
  );
}
