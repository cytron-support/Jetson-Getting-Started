/**
 * The small Markdown subset the assistant is asked to write: paragraphs, "## " headings,
 * "- " and "1. " lists, **bold**, `code` and ``` blocks. Commands get a copy button, and the
 * first mention of each part ("Fan", "NVMe SSD", ...) links to it on the 3D board.
 * Text is rendered as React text, never as HTML.
 */
import { useState, type ReactNode } from "react";
import type { Subsystem } from "../lib/health";
import { parseBlocks } from "./markdownParse";

const PART_NAMES: [Subsystem, RegExp][] = [
  ["soc", /\b(?:Orin )?SoC\b/],
  ["ram", /\bMemory\b/],
  ["fan", /\bFan\b/],
  ["ssd", /\bNVMe SSD\b/],
  ["psu", /\bPower\b(?! mode)/],
  ["usb", /\bUSB ports\b/],
  ["eth", /\bEthernet\b/],
  ["dp", /\bDisplayPort\b/],
  ["gpio", /\b40-pin (?:GPIO|header)\b/],
  ["pcb", /\bCarrier (?:PCB|board)\b/],
];

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(
      () => {
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      },
      () => undefined,
    );
  };
  return (
    <button type="button" className="md-copy" onClick={copy} aria-label={`${label}: ${text}`}>
      {done ? "Copied" : label}
    </button>
  );
}

interface InlineCtx {
  linked: Set<Subsystem>;
  onPart?: (key: Subsystem) => void;
}

function linkParts(text: string, ctx: InlineCtx, keyBase: string): ReactNode[] {
  if (!ctx.onPart) return [text];
  let best: { key: Subsystem; index: number; match: string } | null = null;
  for (const [key, re] of PART_NAMES) {
    if (ctx.linked.has(key)) continue;
    const m = re.exec(text);
    if (m && (!best || m.index < best.index)) best = { key, index: m.index, match: m[0] };
  }
  if (!best) return [text];
  const { key, index, match } = best;
  ctx.linked.add(key);
  const onPart = ctx.onPart;
  return [
    text.slice(0, index),
    <button
      key={`${keyBase}-p`}
      type="button"
      className="md-part"
      onClick={() => onPart(key)}
      title="Show on the 3D board"
    >
      {match}
    </button>,
    ...linkParts(text.slice(index + match.length), ctx, `${keyBase}-n`),
  ];
}

function inline(text: string, ctx: InlineCtx, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(...linkParts(text.slice(last, m.index), ctx, `${keyBase}-${n++}`));
    if (m[1] !== undefined) {
      const code = m[1];
      out.push(
        <span key={`${keyBase}-c${n++}`} className="md-inline-code">
          <code>{code}</code>
          {/\s/.test(code.trim()) || code.startsWith("sudo") ? (
            <CopyButton text={code} label="Copy" />
          ) : null}
        </span>,
      );
    } else {
      out.push(
        <strong key={`${keyBase}-b${n++}`}>
          {linkParts(m[2] ?? "", ctx, `${keyBase}-bb${n}`)}
        </strong>,
      );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(...linkParts(text.slice(last), ctx, `${keyBase}-${n}`));
  return out;
}

export function Markdown({ text, onPart }: { text: string; onPart?: (key: Subsystem) => void }) {
  const ctx: InlineCtx = { linked: new Set(), onPart };
  return (
    <div className="md">
      {parseBlocks(text).map((b, i) => {
        const k = `b${i}`;
        if (b.kind === "h") return <h4 key={k}>{inline(b.text, ctx, k)}</h4>;
        if (b.kind === "p") return <p key={k}>{inline(b.text, ctx, k)}</p>;
        if (b.kind === "code")
          return (
            <div key={k} className="md-code">
              <pre>
                <code>{b.text}</code>
              </pre>
              <CopyButton text={b.text} />
            </div>
          );
        const List = b.kind;
        return (
          <List key={k}>
            {b.items.map((item, j) => (
              <li key={j}>{inline(item, ctx, `${k}-${j}`)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
