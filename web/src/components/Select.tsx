/**
 * Drop-down menu in the NVIDIA App style, used instead of the browser's own <select>:
 * a flat field with a chevron, and a square-cornered list with the current choice marked in green.
 * Keyboard: Enter, Space, or the arrow keys open it; arrows, Home and End move; Enter or Space
 * picks; Escape or Tab closes. A letter jumps to the next choice that starts with it.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDownIcon } from "./icons";
import "./select.css";

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SelectProps<T extends string | number> {
  value: T;
  options: readonly SelectOption<T>[];
  onChange(value: T): void;
  /** Accessible name of the field. */
  label: string;
  disabled?: boolean;
}

interface Place {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  disabled,
}: SelectProps<T>) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);

  const selected = options.findIndex((o) => o.value === value);
  const current = options[selected];

  const openMenu = () => {
    if (disabled) return;
    setActive(Math.max(0, selected));
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
  };
  const step = (from: number, dir: 1 | -1) => {
    for (let n = 1; n <= options.length; n++) {
      const i = (from + dir * n + options.length * n) % options.length;
      if (!options[i]?.disabled) return i;
    }
    return from;
  };

  // Put the list under the field, or above it when there is no room below.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const place_ = () => {
      const r = button.current?.getBoundingClientRect();
      if (!r) return;
      const room = { below: window.innerHeight - r.bottom - 12, above: r.top - 12 };
      const want = Math.min(options.length * 40 + 8, 320);
      const up = room.below < want && room.above > room.below;
      setPlace({
        left: r.left,
        width: Math.max(r.width, 160),
        maxHeight: Math.max(120, Math.min(want, up ? room.above : room.below)),
        ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      });
    };
    place_();
    window.addEventListener("resize", place_);
    window.addEventListener("scroll", place_, true);
    return () => {
      window.removeEventListener("resize", place_);
      window.removeEventListener("scroll", place_, true);
    };
  }, [open, options.length]);

  // Close on a click elsewhere; keep the chosen row in view.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const row = list.current?.querySelector<HTMLElement>('[data-active="true"]');
    row?.scrollIntoView?.({ block: "nearest" });
  }, [open, active, place]);
  useEffect(() => {
    if (open) list.current?.focus({ preventScroll: true });
  }, [open, place]);

  const onKeyList = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        setActive((a) => step(a, 1));
        break;
      case "ArrowUp":
        setActive((a) => step(a, -1));
        break;
      case "Home":
        setActive(step(-1, 1));
        break;
      case "End":
        setActive(step(options.length, -1));
        break;
      case "Enter":
      case " ":
        pick(active);
        break;
      case "Escape":
        e.stopPropagation(); // do not also close a dialog this field sits in
        close();
        break;
      case "Tab":
        close(false);
        return;
      default: {
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const k = e.key.toLowerCase();
          const hit = options.findIndex(
            (o, i) => i > active && !o.disabled && o.label.toLowerCase().startsWith(k),
          );
          const first = options.findIndex(
            (o) => !o.disabled && o.label.toLowerCase().startsWith(k),
          );
          if (hit >= 0 || first >= 0) setActive(hit >= 0 ? hit : first);
        }
        return;
      }
    }
    e.preventDefault();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className="nv-select"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        <span className="nv-select-value">{current?.label ?? ""}</span>
        <ChevronDownIcon size={16} />
      </button>
      {open && place
        ? createPortal(
            <ul
              ref={list}
              id={id}
              className="nv-select-list"
              role="listbox"
              aria-label={label}
              tabIndex={-1}
              aria-activedescendant={`${id}-${active}`}
              style={place}
              onKeyDown={onKeyList}
            >
              {options.map((o, i) => (
                <li
                  key={String(o.value)}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === selected}
                  aria-disabled={o.disabled || undefined}
                  data-active={i === active}
                  className="nv-select-option"
                  onPointerEnter={() => !o.disabled && setActive(i)}
                  onClick={() => pick(i)}
                >
                  <span>{o.label}</span>
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </>
  );
}
