/**
 * Settings > AI services: connect the assistant's providers. Claude, OpenAI and OpenRouter take
 * an API key (saved on the Jetson, never shown again); Ollama needs none, it only has to run.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import { deleteAiKey, releaseLocalAi, setAiKey } from "../api/client";
import type { AiKeyProviderId, AiProvider, AiProviderId } from "../api/types";
import { ExternalIcon, KeyIcon } from "../components/icons";
import { ProviderLogo } from "../components/ProviderLogo";
import { useToast } from "../app/toast";
import { errorText, useControl } from "../app/token";
import { useIsLive } from "../app/telemetry";
import { gb } from "../assistant/memory";
import { PROVIDERS_KEY, modelsKey, useAiModels, useAiProviders } from "../assistant/store";
import "./aiServices.css";

const BLURB: Record<AiProviderId, string> = {
  anthropic: "Claude answers fastest and follows the dashboard's lookups best.",
  openai: "GPT models through your OpenAI account.",
  openrouter: "One key for many models from different makers.",
  ollama: "Runs models on this Jetson, with no internet and no key. Uses the board's memory.",
};

const SENT_TO: Record<AiKeyProviderId, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  openrouter: "OpenRouter and the model's maker",
};

const CONSOLE: Record<AiKeyProviderId, { name: string; url: string; steps: string[] }> = {
  anthropic: {
    name: "Anthropic Console",
    url: "https://platform.claude.com/settings/keys",
    steps: ["Sign in with your Anthropic account.", "Choose Create key and copy it."],
  },
  openai: {
    name: "OpenAI Platform",
    url: "https://platform.openai.com/api-keys",
    steps: ["Sign in with your OpenAI account.", "Choose Create new secret key and copy it."],
  },
  openrouter: {
    name: "OpenRouter",
    url: "https://openrouter.ai/keys",
    steps: ["Sign in or create an account.", "Choose Create key and copy it."],
  },
};

type Tone = "ok" | "warn" | "off";

function status(p: AiProvider): { tone: Tone; text: string } {
  if (!p.cloud)
    return p.available ? { tone: "ok", text: "Running" } : { tone: "off", text: "Not running" };
  if (!p.configured) return { tone: "off", text: "Not connected" };
  if (!p.available) return { tone: "warn", text: "Connected, but unreachable" };
  return { tone: "ok", text: "Connected" };
}

function KeyForm({ provider, onDone }: { provider: AiProvider; onDone(): void }) {
  const control = useControl();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState<"signin" | "key">("signin");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useId();
  const pid = provider.id as AiKeyProviderId;
  const site = CONSOLE[pid];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    setError("");
    try {
      await control(() => setAiKey({ provider: pid, key: value.trim() }));
      await queryClient.invalidateQueries({ queryKey: PROVIDERS_KEY });
      await queryClient.invalidateQueries({ queryKey: modelsKey(pid) });
      toast(`${provider.label} connected.`);
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ai-connect">
      <div className="ai-tabs" role="tablist" aria-label={`Connect ${provider.label}`}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signin"}
          className="ai-tab"
          onClick={() => setMode("signin")}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "key"}
          className="ai-tab"
          onClick={() => setMode("key")}
        >
          I have an API key
        </button>
      </div>

      <form className="ai-key" onSubmit={submit}>
        {mode === "signin" ? (
          <ol className="ai-steps">
            <li>
              <a
                className="btn btn-secondary"
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Sign in to {site.name}
                <ExternalIcon />
              </a>
              <span className="note">Opens in a new tab.</span>
            </li>
            <li>{site.steps[0]}</li>
            <li>{site.steps[1]}</li>
            <li>Paste it below.</li>
          </ol>
        ) : null}
        <label htmlFor={id}>{provider.label} API key</label>
        <div className="ai-key-row">
          <input
            id={id}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={provider.key_hint ? `Saved key ${provider.key_hint}` : "Paste the key"}
            data-autofocus
          />
          <button type="submit" className="btn btn-primary" disabled={busy || !value.trim()}>
            Save
          </button>
          <button type="button" className="btn btn-secondary" onClick={onDone} disabled={busy}>
            Cancel
          </button>
        </div>
        <p className="note">
          The key is stored on the Jetson, readable only by your user, and never shown again. Your
          account password never reaches the dashboard.
        </p>
        {error ? (
          <p className="text-bad" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );
}

function OllamaDetails({ provider }: { provider: AiProvider }) {
  const control = useControl();
  const queryClient = useQueryClient();
  const toast = useToast();
  const models = useAiModels("ollama", provider.available);
  const loaded = models.data?.loaded ?? [];
  const installed = models.data?.models ?? [];

  const unload = async () => {
    try {
      const r = await control(() => releaseLocalAi());
      toast(r.freed_mb ? `Unloaded: ${gb(r.freed_mb)} freed.` : "No model was loaded.");
      await queryClient.invalidateQueries({ queryKey: modelsKey("ollama") });
    } catch (err) {
      toast(`Unload: ${errorText(err)}`);
    }
  };

  if (!provider.available) {
    return (
      <p className="note">
        {provider.detail ? `${provider.detail}. ` : ""}
        Start it on the Jetson with <code>sudo systemctl start ollama</code>, or install it from
        ollama.com.
      </p>
    );
  }
  return (
    <>
      {installed.length ? (
        <ul className="ai-chips" aria-label="Installed models">
          {installed.map((m) => (
            <li key={m.id} className={loaded.some((l) => l.name === m.id) ? "is-loaded" : ""}>
              {m.id}
              {m.size_mb ? <span>{gb(m.size_mb)}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="note">No models installed yet. Pull one with ollama pull.</p>
      )}
      {loaded.length ? (
        <p className="note">
          In memory: {loaded.map((m) => `${m.name} (${gb(m.size_mb)})`).join(", ")}.{" "}
          <button type="button" className="ai-link" onClick={unload}>
            Unload to free memory
          </button>
        </p>
      ) : null}
    </>
  );
}

function ProviderRow({ provider }: { provider: AiProvider }) {
  const control = useControl();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const st = status(provider);
  const pid = provider.id as AiKeyProviderId;

  const disconnect = async () => {
    setBusy(true);
    try {
      await control(() => deleteAiKey({ provider: pid }));
      await queryClient.invalidateQueries({ queryKey: PROVIDERS_KEY });
      toast(`${provider.label} disconnected.`);
    } catch (err) {
      toast(`Disconnect: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const keyLine = provider.configured
    ? provider.key_source === "env"
      ? "Key from the environment"
      : `Key ${provider.key_hint ?? "saved"}`
    : "";

  return (
    <li className="ai-row" data-provider={provider.id}>
      <div className="ai-row-main">
        <div className="ai-row-text">
          <h3 className="row-title">
            <ProviderLogo provider={provider.id} size={20} />
            {provider.label}
            {provider.id === "anthropic" ? <span className="ai-tag">Recommended</span> : null}
            <span className={`ai-status ai-${st.tone}`}>
              <span className="ai-dot" aria-hidden="true" />
              {st.text}
            </span>
          </h3>
          <p className="sec-desc">{BLURB[provider.id]}</p>
          {provider.cloud ? (
            <p className="note">
              {keyLine ? `${keyLine}. ` : ""}
              Questions and board readings are sent to {SENT_TO[pid]}.
              {provider.configured && !provider.available && provider.detail
                ? ` ${provider.detail}.`
                : ""}
            </p>
          ) : null}
        </div>
        {provider.cloud && !editing ? (
          <div className="ai-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>
              <KeyIcon size={16} />
              {provider.configured ? "Change key" : "Connect"}
            </button>
            {provider.key_source === "saved" ? (
              <button type="button" className="btn-text" onClick={disconnect} disabled={busy}>
                Disconnect
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {editing ? <KeyForm provider={provider} onDone={() => setEditing(false)} /> : null}
      {!provider.cloud ? <OllamaDetails provider={provider} /> : null}
    </li>
  );
}

export function AiServicesSection() {
  const live = useIsLive();
  const providers = useAiProviders(live);
  const { hash } = useLocation();
  const ref = useRef<HTMLElement>(null);

  // Arriving from the assistant's "AI settings" button: bring this section into view.
  useEffect(() => {
    if (hash === "#ai-services") ref.current?.scrollIntoView({ block: "start" });
  }, [hash]);

  const list = providers.data?.providers ?? [];
  return (
    <section className="sec" id="ai-services" ref={ref}>
      <h2 className="sec-title">AI services</h2>
      <p className="sec-desc">
        Choose what powers the assistant. Pick the model for each chat from the box where you type.
      </p>
      {!live ? (
        <p className="empty-note">Connect to the Jetson to manage AI services.</p>
      ) : providers.isPending ? (
        <p className="empty-note">Loading…</p>
      ) : providers.isError ? (
        <p className="empty-note text-warn">Could not load the AI services.</p>
      ) : (
        <ul className="ai-list">
          {list.map((p) => (
            <ProviderRow key={p.id} provider={p} />
          ))}
        </ul>
      )}
    </section>
  );
}
