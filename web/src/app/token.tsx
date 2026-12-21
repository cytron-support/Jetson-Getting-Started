/* eslint-disable react-refresh/only-export-components -- provider and its hook belong together */
/**
 * Controls from another device need the dashboard token (docs/security.md).
 * `useControl()` runs a request; if the server answers "needs_token", it asks for the
 * token once, saves it and retries. The Jetson's own browser never sees the prompt.
 */
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ApiError, setToken } from "../api/client";
import { Dialog } from "../components/Dialog";

type RunControl = <T>(action: () => Promise<T>) => Promise<T>;

const TokenContext = createContext<RunControl | null>(null);

export function TokenProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [value, setValue] = useState("");
  const answer = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback((retry: boolean) => {
    setWrong(retry);
    setValue("");
    setAsking(true);
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }, []);

  const close = (ok: boolean) => {
    setAsking(false);
    answer.current?.(ok);
    answer.current = null;
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const token = value.trim();
    if (!token) return;
    setToken(token);
    void queryClient.invalidateQueries({ queryKey: ["auth"] });
    close(true);
  };

  const run = useCallback<RunControl>(
    async (action) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await action();
        } catch (err) {
          if (!(err instanceof ApiError && err.needsToken) || attempt >= 2) throw err;
          if (attempt > 0) setToken(null); // the saved token was wrong
          if (!(await ask(attempt > 0))) throw err;
        }
      }
    },
    [ask],
  );

  return (
    <TokenContext.Provider value={run}>
      {children}
      <Dialog
        open={asking}
        title="Dashboard token needed"
        onClose={() => close(false)}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => close(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="token-form"
              className="btn btn-primary"
              disabled={!value.trim()}
            >
              Save and continue
            </button>
          </>
        }
      >
        <form id="token-form" onSubmit={submit} className="dialog-form">
          <p>
            Controls from this device need the token. On the Jetson, run{" "}
            <code>cat ~/.config/jetson-dashboard/token</code>.
          </p>
          {wrong ? <p className="text-bad">That token was not accepted. Try again.</p> : null}
          <label className="field">
            Token
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              data-autofocus
            />
          </label>
          <p className="note">Saved in this browser only.</p>
        </form>
      </Dialog>
    </TokenContext.Provider>
  );
}

export function useControl(): RunControl {
  const ctx = useContext(TokenContext);
  if (!ctx) throw new Error("useControl must be used inside TokenProvider");
  return ctx;
}

/** Message for a failed control request. */
export function errorText(err: unknown): string {
  if (err instanceof ApiError)
    return err.status === 0 ? "the Jetson could not be reached" : err.message;
  return err instanceof Error ? err.message : String(err);
}
