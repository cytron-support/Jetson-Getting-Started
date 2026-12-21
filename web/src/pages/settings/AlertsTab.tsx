/** Settings > Alerts: when the dashboard should speak up. Kept in this browser. */
import { setAlertPrefs, useAlertPrefs } from "../../app/alerts";
import { useToast } from "../../app/toast";
import { Section } from "../../components/Page";
import { Switch } from "../../components/Switch";
import { deg } from "../../lib/format";
import { LIMIT_CHOICES, type AlertPrefs } from "../../lib/alerts";

type LevelId = "temp" | "mem" | "disk";

const LEVELS: { id: LevelId; title: string; text: string }[] = [
  { id: "temp", title: "Temperature", text: "When the hottest sensor reaches" },
  { id: "mem", title: "Memory", text: "When memory use reaches" },
  { id: "disk", title: "Storage", text: "When the main disk is this full" },
];

export function AlertsTab() {
  const prefs = useAlertPrefs();
  const toast = useToast();

  const turnOnNotifications = (on: boolean) => {
    if (!on) return setAlertPrefs({ ...prefs, notify: false });
    if (typeof Notification === "undefined") {
      toast("This browser cannot show notifications.");
      return;
    }
    void Notification.requestPermission().then((p) => {
      if (p === "granted") setAlertPrefs({ ...prefs, notify: true });
      else toast("Notifications are blocked for this site in the browser's settings.");
    });
  };

  return (
    <div className="tabpanel">
      <p className="tab-note">
        Alerts appear while the dashboard is open and the Jetson is connected. Each one fires once,
        then again only after the reading has dropped back. They are kept in this browser.
      </p>
      {LEVELS.map((l) => {
        const p = prefs[l.id];
        const choices = LIMIT_CHOICES[l.id];
        const label = (v: number) => (l.id === "temp" ? deg(v) : `${v}%`);
        return (
          <Section
            key={l.id}
            level={3}
            title={l.title}
            description={<p>{l.text}:</p>}
            control={
              <span className="alert-control">
                <label className="field">
                  <span className="visually-hidden">{l.title} limit</span>
                  <select
                    value={p.limit}
                    disabled={!p.on}
                    onChange={(e) =>
                      setAlertPrefs({
                        ...prefs,
                        [l.id]: { ...p, limit: Number(e.target.value) },
                      } as AlertPrefs)
                    }
                  >
                    {choices.map((v) => (
                      <option key={v} value={v}>
                        {label(v)}
                      </option>
                    ))}
                  </select>
                </label>
                <Switch
                  label={`${l.title} alert`}
                  checked={p.on}
                  onChange={(on) => setAlertPrefs({ ...prefs, [l.id]: { ...p, on } } as AlertPrefs)}
                />
              </span>
            }
          />
        );
      })}
      <Section
        level={3}
        title="Fan stopped"
        description={<p>When the fan is asked to spin but reports no speed.</p>}
        control={
          <Switch
            label="Fan stopped alert"
            checked={prefs.fan.on}
            onChange={(on) => setAlertPrefs({ ...prefs, fan: { on } })}
          />
        }
      />
      <Section
        level={3}
        title="Over-current"
        description={
          <p>When the board slows itself down because the power supply cannot keep up.</p>
        }
        control={
          <Switch
            label="Over-current alert"
            checked={prefs.oc.on}
            onChange={(on) => setAlertPrefs({ ...prefs, oc: { on } })}
          />
        }
      />
      <Section
        level={3}
        title="Notifications"
        description={
          <p>
            Also show a system notification, so you see an alert when this tab is in the background.
            Your browser asks for permission.
          </p>
        }
        control={
          <Switch
            label="System notifications"
            checked={prefs.notify}
            onChange={turnOnNotifications}
          />
        }
      />
    </div>
  );
}
