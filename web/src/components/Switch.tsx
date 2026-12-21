interface SwitchProps {
  checked: boolean;
  onChange(checked: boolean): void;
  label: string;
  disabled?: boolean;
  busy?: boolean;
  /** "danger" turns the track red when on (stress test). */
  tone?: "accent" | "danger";
  /** Optional text shown to the left of the track, such as a countdown. */
  hint?: string;
}

/** On/off switch: a real checkbox with role="switch", drawn as a track and knob. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  busy,
  tone = "accent",
  hint,
}: SwitchProps) {
  return (
    <label className={`switch switch-${tone}${busy ? " is-busy" : ""}`}>
      {hint ? <span className="switch-hint">{hint}</span> : null}
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="switch-track" aria-hidden="true">
        <span className="switch-knob" />
      </span>
    </label>
  );
}
