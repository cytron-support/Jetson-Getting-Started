/* eslint-disable react-refresh/only-export-components -- provider and its hook belong together */
/**
 * The assistant's state, shared by the title-bar toggle, the sidebar and the "Ask about this"
 * buttons: whether the sidebar is open, the conversation (kept in localStorage), the chosen
 * provider and model, and the answer being streamed.
 */
import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError, getAiModels, getAiProviders, streamChat } from "../api/client";
import type {
  AiProviderId,
  ChatEvent,
  ChatFocus,
  ChatMessage,
  SuggestedAction,
} from "../api/types";
import { useIsLive } from "../app/telemetry";
import { useControl } from "../app/token";

const CHAT_KEY = "jetson-assistant-chat";
const MODEL_KEY = "jetson-assistant-model";
const KEEP = 40; // messages kept in the browser

export interface UserMsg {
  id: string;
  role: "user";
  text: string;
  focus?: ChatFocus;
}

export interface Suggestion {
  action: SuggestedAction;
  label: string;
  reason: string;
}

export interface BotMsg {
  id: string;
  role: "assistant";
  text: string;
  checks: string[];
  suggestions: Suggestion[];
  provider: AiProviderId;
  model: string;
  mode?: "tools" | "guided";
  status: "streaming" | "done" | "stopped" | "error";
  error?: { message: string; kind: string; cloud: boolean };
  limited?: boolean;
  /** Tokens the provider reported for this answer, and lookups made. Set when it finishes. */
  usage?: { input: number; output: number };
  lookups?: number;
}

export type Msg = UserMsg | BotMsg;

export interface Selection {
  provider: AiProviderId;
  model: string;
}

/** Asked before loading a local model that may not fit. */
export interface MemoryPrompt {
  question: string;
  focus?: ChatFocus;
  needMb: number;
  freeMb: number;
}

interface Assistant {
  open: boolean;
  setOpen(open: boolean): void;
  toggle(): void;
  messages: Msg[];
  busy: boolean;
  /** Attached by "Ask about this"; sent with the next question. */
  focus: ChatFocus | null;
  setFocus(focus: ChatFocus | null): void;
  /** Open the sidebar, optionally attaching a part or finding. */
  ask(focus?: ChatFocus): void;
  send(question: string, opts?: { confirmMemory?: boolean; selection?: Selection }): Promise<void>;
  stop(): void;
  newChat(): void;
  /** Send the last question again with another provider (after a cloud failure). */
  retryWith(selection: Selection): void;
  selection: Selection | null;
  select(selection: Selection): void;
  /** Set when the chosen provider needs an API key first. */
  needsKey: AiProviderId | null;
  clearNeedsKey(): void;
  memoryPrompt: MemoryPrompt | null;
  dismissMemoryPrompt(): void;
  live: boolean;
}

const AssistantContext = createContext<Assistant | null>(null);

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable: the chat lasts until reload */
  }
}

/** Saved chats are loaded as finished; an answer cut off by a reload is marked stopped. */
function loadChat(): Msg[] {
  const msgs = load<Msg[]>(CHAT_KEY, []);
  return Array.isArray(msgs)
    ? msgs.map((m) =>
        m.role === "assistant" && m.status === "streaming" ? { ...m, status: "stopped" } : m,
      )
    : [];
}

let seq = 0;
const newId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** The conversation as the server wants it: answered questions and their answers. */
export function historyFor(messages: readonly Msg[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  messages.forEach((m, i) => {
    if (m.role === "user") {
      const reply = messages[i + 1];
      if (reply?.role === "assistant" && reply.text.trim() && reply.status !== "error")
        out.push({ role: "user", content: m.text });
    } else if (m.text.trim() && m.status !== "error") {
      out.push({ role: "assistant", content: m.text });
    }
  });
  return out;
}

export const PROVIDERS_KEY = ["ai-providers"] as const;
export const modelsKey = (p: AiProviderId) => ["ai-models", p] as const;

export function useAiProviders(enabled: boolean) {
  return useQuery({
    queryKey: PROVIDERS_KEY,
    queryFn: ({ signal }) => getAiProviders({ signal }),
    enabled,
    staleTime: 20000,
    refetchInterval: enabled ? 30000 : false,
  });
}

export function useAiModels(provider: AiProviderId | undefined, enabled: boolean) {
  return useQuery({
    queryKey: modelsKey(provider ?? "ollama"),
    queryFn: ({ signal }) => getAiModels(provider ?? "ollama", { signal }),
    enabled: enabled && !!provider,
    staleTime: 15000,
    // the RAM figures for local models change as the board works
    refetchInterval: enabled && provider === "ollama" ? 10000 : false,
  });
}

export function AssistantProvider({ children }: { children: ReactNode }) {
  const live = useIsLive();
  const control = useControl();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>(loadChat);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState<ChatFocus | null>(null);
  const [stored, setStored] = useState<Selection | null>(() =>
    load<Selection | null>(MODEL_KEY, null),
  );
  const [needsKey, setNeedsKey] = useState<AiProviderId | null>(null);
  const [memoryPrompt, setMemoryPrompt] = useState<MemoryPrompt | null>(null);
  const abort = useRef<AbortController | null>(null);

  const providers = useAiProviders(live && open);
  const selection = useMemo<Selection | null>(() => {
    if (stored) return stored;
    const d = providers.data?.default;
    return d ? { provider: d.provider, model: d.model } : null;
  }, [stored, providers.data]);

  useEffect(() => save(CHAT_KEY, messages.slice(-KEEP)), [messages]);

  const select = useCallback((s: Selection) => {
    setStored(s);
    save(MODEL_KEY, s);
    setNeedsKey(null);
    setMemoryPrompt(null);
  }, []);

  const patchLast = (fn: (m: BotMsg) => BotMsg) =>
    setMessages((all) => {
      const last = all.at(-1);
      if (!last || last.role !== "assistant") return all;
      return [...all.slice(0, -1), fn(last)];
    });

  const apply = (ev: ChatEvent) =>
    patchLast((m) => {
      switch (ev.type) {
        case "start":
          return { ...m, mode: ev.mode, provider: ev.provider, model: ev.model };
        case "check":
          return { ...m, checks: [...m.checks, ev.label] };
        case "step":
          return m.text.trim() ? { ...m, text: m.text.trimEnd() + "\n\n" } : m;
        case "text":
          return { ...m, text: m.text + ev.delta };
        case "suggest":
          return {
            ...m,
            suggestions: [
              ...m.suggestions,
              { action: ev.action, label: ev.label, reason: ev.reason },
            ],
          };
        case "done":
          return {
            ...m,
            status: "done",
            limited: ev.limited,
            usage: ev.usage,
            lookups: ev.lookups,
          };
        case "error":
          return {
            ...m,
            status: "error",
            error: { message: ev.message, kind: ev.kind, cloud: ev.cloud },
          };
        default:
          return m;
      }
    });

  const send = useCallback<Assistant["send"]>(
    async (question, opts = {}) => {
      const sel = opts.selection ?? selection;
      const text = question.trim();
      if (!sel || !text || busy) return;
      const attached = focus ?? undefined;
      const history = [...historyFor(messages), { role: "user" as const, content: text }];
      const user: UserMsg = { id: newId(), role: "user", text, focus: attached };
      const bot: BotMsg = {
        id: newId(),
        role: "assistant",
        text: "",
        checks: [],
        suggestions: [],
        provider: sel.provider,
        model: sel.model,
        status: "streaming",
      };
      setMessages((all) => [...all, user, bot]);
      setFocus(null);
      setNeedsKey(null);
      setMemoryPrompt(null);
      setBusy(true);
      const ctrl = new AbortController();
      abort.current = ctrl;
      try {
        await control(() =>
          streamChat(
            {
              provider: sel.provider,
              model: sel.model,
              messages: history,
              focus: attached,
              confirm_memory: opts.confirmMemory,
            },
            apply,
            ctrl.signal,
          ),
        );
        patchLast((m) =>
          m.status === "streaming" ? { ...m, status: ctrl.signal.aborted ? "stopped" : "done" } : m,
        );
      } catch (err) {
        // Problems found before the answer started: take the question back and say why.
        setMessages((all) => all.filter((m) => m.id !== user.id && m.id !== bot.id));
        if (err instanceof ApiError && err.needsKey) {
          setNeedsKey(err.provider ?? sel.provider);
        } else if (err instanceof ApiError && err.lowMemory) {
          setMemoryPrompt({
            question: text,
            focus: attached,
            needMb: err.body?.need_mb ?? 0,
            freeMb: err.body?.available_mb ?? 0,
          });
          setFocus(attached ?? null);
        } else {
          const message = err instanceof Error ? err.message : "The assistant failed.";
          setMessages((all) => [
            ...all,
            user,
            { ...bot, status: "error", error: { message, kind: "other", cloud: false } },
          ]);
        }
      } finally {
        abort.current = null;
        setBusy(false);
      }
    },
    // apply and patchLast only use setMessages
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selection, busy, focus, messages, control],
  );

  const stop = useCallback(() => {
    abort.current?.abort();
    patchLast((m) => (m.status === "streaming" ? { ...m, status: "stopped" } : m));
  }, []);

  const newChat = useCallback(() => {
    abort.current?.abort();
    setMessages([]);
    setFocus(null);
    setMemoryPrompt(null);
  }, []);

  const retryWith = useCallback(
    (sel: Selection) => {
      const lastUser = [...messages].reverse().find((m): m is UserMsg => m.role === "user");
      if (!lastUser) return;
      const idx = messages.lastIndexOf(lastUser);
      setMessages(messages.slice(0, idx));
      setFocus(lastUser.focus ?? null);
      select(sel);
      // send after the state above is in place
      setTimeout(() => void send(lastUser.text, { selection: sel }), 0);
    },
    [messages, select, send],
  );

  const ask = useCallback((f?: ChatFocus) => {
    setOpen(true);
    if (f) setFocus(f);
  }, []);

  const value = useMemo<Assistant>(
    () => ({
      open,
      setOpen,
      toggle: () => setOpen((v) => !v),
      messages,
      busy,
      focus,
      setFocus,
      ask,
      send,
      stop,
      newChat,
      retryWith,
      selection,
      select,
      needsKey,
      clearNeedsKey: () => setNeedsKey(null),
      memoryPrompt,
      dismissMemoryPrompt: () => setMemoryPrompt(null),
      live,
    }),
    [
      open,
      messages,
      busy,
      focus,
      ask,
      send,
      stop,
      newChat,
      retryWith,
      selection,
      select,
      needsKey,
      memoryPrompt,
      live,
    ],
  );
  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useAssistant(): Assistant {
  const ctx = useContext(AssistantContext);
  if (!ctx) throw new Error("useAssistant must be used inside AssistantProvider");
  return ctx;
}
