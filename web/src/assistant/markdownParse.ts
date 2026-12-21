/** Splits an answer into the blocks Markdown.tsx renders. */
export type Block =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "code"; text: string };

export function parseBlocks(src: string): Block[] {
  const blocks: Block[] = [];
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const t = line.trim();
    if (t.startsWith("```")) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !(lines[i] ?? "").trim().startsWith("```"); i++)
        code.push(lines[i] ?? "");
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    const heading = /^#{1,4}\s+(.*)$/.exec(t);
    const bullet = /^[-*•]\s+(.*)$/.exec(t);
    const number = /^\d+[.)]\s+(.*)$/.exec(t);
    if (!t) flush();
    else if (heading) {
      flush();
      blocks.push({ kind: "h", text: heading[1] ?? "" });
    } else if (bullet || number) {
      flush();
      const kind = bullet ? "ul" : "ol";
      const text = (bullet ?? number)?.[1] ?? "";
      const last = blocks.at(-1);
      if (last && last.kind === kind) last.items.push(text);
      else blocks.push({ kind, items: [text] });
    } else para.push(t);
  }
  flush();
  return blocks;
}
