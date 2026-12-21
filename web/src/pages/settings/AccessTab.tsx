/** Settings > Access: who can use the controls, and what this Jetson is called. */
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { getToken, postHostname, postNewToken, setToken } from "../../api/client";
import { useAdminAction } from "../../app/adminAction";
import { AUTH_KEY, useAdminStatus, useAuthStatus } from "../../app/devices";
import { useIsLive, useTelemetry } from "../../app/telemetry";
import { useToast } from "../../app/toast";
import { Dialog } from "../../components/Dialog";
import { Section } from "../../components/Page";
import { HelperBanner } from "./HelperBanner";

function TokenSection() {
  const { source } = useTelemetry();
  const { data } = useAuthStatus();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [saved, setSaved] = useState(() => !!getToken());
  const [value, setValue] = useState("");

  const refresh = () => void queryClient.invalidateQueries({ queryKey: AUTH_KEY });

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    setToken(value.trim());
    setValue("");
    setSaved(true);
    refresh();
    toast("Token saved in this browser");
  };

  const forget = () => {
    setToken(null);
    setSaved(false);
    refresh();
    toast("Token removed from this browser");
  };

  let status: string;
  if (source !== "live") status = "Not connected to the board.";
  else if (!data) status = "Checking…";
  else if (data.local)
    status = "This is the Jetson's own browser, so the controls work without a token.";
  else if (data.authorized) status = "This browser has a valid token and can use the controls.";
  else status = "This browser can view readings. The controls need the dashboard token.";

  return (
    <>
      <Section
        level={3}
        title="Dashboard token"
        description={
          <>
            <p>{status}</p>
            <p className="note">
              Find it on the Jetson with <code>cat ~/.config/jetson-dashboard/token</code>.
            </p>
          </>
        }
        control={
          saved ? (
            <button type="button" className="btn-text" onClick={forget}>
              Forget token
            </button>
          ) : null
        }
      >
        {!saved && !data?.local ? (
          <form className="row-fields" onSubmit={save}>
            <label className="field">
              Token
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-secondary field-btn" disabled={!value.trim()}>
              Save
            </button>
          </form>
        ) : null}
      </Section>
    </>
  );
}

function NewToken() {
  const live = useIsLive();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { busy, run } = useAdminAction();
  const [asking, setAsking] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);

  const make = async () => {
    let token = "";
    const ok = await run("token", "New token", async () => {
      token = (await postNewToken()).token;
    });
    setAsking(false);
    if (!ok) return;
    // This browser keeps working; every other device needs the new one.
    setToken(token);
    void queryClient.invalidateQueries({ queryKey: AUTH_KEY });
    setFresh(token);
  };

  const copy = () => {
    if (!fresh) return;
    navigator.clipboard?.writeText(fresh).then(
      () => toast("Token copied"),
      () => toast("Could not copy. Select the token and copy it by hand."),
    );
  };

  return (
    <Section
      level={3}
      title="Make a new token"
      description={
        <p>
          Use this if the token was shared by mistake. The old one stops working at once, and every
          other browser must enter the new one.
        </p>
      }
      control={
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!live || busy === "token"}
          onClick={() => setAsking(true)}
        >
          New token
        </button>
      }
    >
      <Dialog
        open={asking}
        title="Make a new token?"
        onClose={() => busy !== "token" && setAsking(false)}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setAsking(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void make()}
              disabled={busy === "token"}
            >
              {busy === "token" ? "Making…" : "Make a new token"}
            </button>
          </>
        }
      >
        <p>Other devices using the old token will be asked for the new one.</p>
      </Dialog>
      <Dialog
        open={fresh !== null}
        title="Your new token"
        onClose={() => setFresh(null)}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={copy}>
              Copy
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setFresh(null)}>
              Done
            </button>
          </>
        }
      >
        <p className="token-value mono">{fresh}</p>
        <p className="note">
          Shown once. It is saved in this browser. You can always read it on the Jetson in{" "}
          <code>~/.config/jetson-dashboard/token</code>.
        </p>
      </Dialog>
    </Section>
  );
}

function DeviceName() {
  const { data } = useAdminStatus();
  const { busy, run } = useAdminAction();
  const [draft, setDraft] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  if (!data) return null;

  const current = data.hostname.name;
  const text = draft ?? current;
  const valid = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(text.trim().toLowerCase());
  const changed = text.trim().toLowerCase() !== current;

  const apply = async () => {
    const name = text.trim().toLowerCase();
    const ok = await run(
      "hostname",
      "Device name",
      () => postHostname(name),
      `Device name: ${name}`,
    );
    setAsking(false);
    if (ok) setDraft(null);
  };

  return (
    <Section
      level={3}
      title="Device name"
      description={
        <>
          <p>
            The name this Jetson uses on your network. Other devices reach it at{" "}
            <b>{current}.local</b>.
          </p>
        </>
      }
    >
      <form
        className="row-fields"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && changed) setAsking(true);
        }}
      >
        <label className="field">
          Name
          <input
            value={text}
            spellCheck={false}
            autoCapitalize="none"
            maxLength={32}
            disabled={!data.helper}
            aria-invalid={!valid || undefined}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <button
          type="submit"
          className="btn btn-secondary field-btn"
          disabled={!data.helper || !valid || !changed || busy === "hostname"}
        >
          Rename
        </button>
      </form>
      <p className={`note${valid ? "" : " text-bad"}`}>
        {valid ? "Letters, digits and hyphens." : "Use letters, digits and hyphens only."}
      </p>
      <Dialog
        open={asking}
        title="Rename this Jetson?"
        onClose={() => busy !== "hostname" && setAsking(false)}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setAsking(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void apply()}
              disabled={busy === "hostname"}
            >
              {busy === "hostname" ? "Renaming…" : "Rename"}
            </button>
          </>
        }
      >
        <p>
          It will be called <b>{text.trim().toLowerCase()}</b> from now on.
        </p>
        <p className="note">
          The address <b>{current}.local</b> stops working. Open the dashboard again at{" "}
          <b>{text.trim().toLowerCase()}.local</b> (or its IP address) after a minute.
        </p>
      </Dialog>
    </Section>
  );
}

export function AccessTab() {
  return (
    <div className="tabpanel">
      <HelperBanner />
      <TokenSection />
      <NewToken />
      <DeviceName />
    </div>
  );
}
