/** Docs: official NVIDIA guides and Cytron tutorials for the Jetson Orin Nano, all external. */
import { useId, useState } from "react";
import { useTelemetry } from "../app/telemetry";
import { CloseIcon, ExternalIcon } from "../components/icons";
import { Page } from "../components/Page";
import { SourceLogo } from "../components/SourceLogo";
import {
  DOCS,
  MORE,
  SOURCES,
  SOURCE_LABEL,
  SOURCE_NOTE,
  filterDocs,
  jetsonLinuxMajor,
  releaseNote,
  startHere,
  type DocLink,
} from "../lib/docs";
import "./docs.css";

/** The guide's picture; a plain tile with the source name when it has none or cannot load. */
function DocPreview({ doc }: { doc: DocLink }) {
  const [failed, setFailed] = useState(false);
  const show = doc.image && !failed;
  return (
    <span className={`doc-thumb${show ? "" : " is-empty"}`} aria-hidden="true">
      {show ? (
        <img
          src={doc.image}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{SOURCE_LABEL[doc.source]}</span>
      )}
    </span>
  );
}

function DocCard({
  doc,
  board,
  step,
  thumb = true,
}: {
  doc: DocLink;
  board: number | null;
  step?: number;
  thumb?: boolean;
}) {
  const note = releaseNote(doc, board);
  return (
    <li>
      <a
        className={`doc-card${step ? " is-start" : ""}`}
        href={doc.href}
        target="_blank"
        rel="noopener noreferrer"
      >
        {thumb ? <DocPreview doc={doc} /> : null}
        <span className="doc-head">
          {doc.logo ? (
            <span className="doc-logo" aria-hidden="true">
              <SourceLogo logo={doc.logo} size={26} />
            </span>
          ) : null}
          {step ? (
            <span className="doc-step" aria-hidden="true">
              {step}
            </span>
          ) : null}
          <span className="doc-title">{doc.title}</span>
          <ExternalIcon size={14} className="doc-ext" />
          <span className="visually-hidden"> (opens in a new tab)</span>
        </span>
        {doc.description ? <span className="doc-desc">{doc.description}</span> : null}
        {note ? (
          <span className={`doc-tag${note.match ? " is-match" : ""}`}>{note.text}</span>
        ) : null}
      </a>
    </li>
  );
}

export function DocsPage() {
  const [query, setQuery] = useState("");
  const id = useId();
  const { source, stats } = useTelemetry();
  const board = source === "live" ? jetsonLinuxMajor(stats?.info.l4t) : null;

  const searching = query.trim() !== "";
  const shown = filterDocs(DOCS, query);
  const more = filterDocs(MORE, query);
  // Without a search, the first steps get their own row and are not repeated below
  const start = searching ? [] : startHere(DOCS);
  const rest = shown.filter((d) => !start.includes(d));
  const total = shown.length + more.length;

  const search = (
    <div className="docs-search">
      <label htmlFor={id} className="visually-hidden">
        Search guides
      </label>
      <div className="docs-field">
        <input
          id={id}
          type="search"
          value={query}
          placeholder="Search guides"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) setQuery("");
          }}
        />
        {query ? (
          <button
            type="button"
            className="icon-btn docs-clear"
            aria-label="Clear search"
            onClick={() => setQuery("")}
          >
            <CloseIcon size={16} />
          </button>
        ) : null}
      </div>
      <p className="visually-hidden" role="status">
        {searching ? `${total} ${total === 1 ? "guide matches" : "guides match"}.` : ""}
      </p>
    </div>
  );

  return (
    <Page title="Docs" aside={search} subtitle="Guides from NVIDIA and tutorials from Cytron">
      {start.length ? (
        <section className="sec docs-sec" aria-labelledby={`${id}-start`}>
          <h2 className="sec-title" id={`${id}-start`}>
            Start here
          </h2>
          <ol className="doc-grid doc-start">
            {start.map((d) => (
              <DocCard key={d.href} doc={d} board={board} step={d.start} />
            ))}
          </ol>
        </section>
      ) : null}

      {SOURCES.map((src) => {
        const items = [...rest, ...more].filter((d) => d.source === src);
        if (!items.length) return null;
        const groups = [...new Set(items.map((d) => d.group))];
        return (
          <section className="docs-source" key={src} aria-labelledby={`${id}-${src}`}>
            <header className="docs-source-head">
              <h2 className="docs-source-title" id={`${id}-${src}`}>
                {SOURCE_LABEL[src]}
              </h2>
              <p className="docs-source-note">{SOURCE_NOTE[src]}</p>
            </header>
            {groups.map((g) => (
              <section className="sec docs-sec" key={g} aria-label={`${SOURCE_LABEL[src]}: ${g}`}>
                <h3 className="sec-title">{g}</h3>
                <ul className="doc-grid">
                  {items
                    .filter((d) => d.group === g)
                    .map((d) => (
                      <DocCard key={d.href} doc={d} board={board} thumb={!more.includes(d)} />
                    ))}
                </ul>
              </section>
            ))}
          </section>
        );
      })}

      {!total ? (
        <p className="empty-note" role="status">
          No guides match &ldquo;{query}&rdquo;. Try a shorter search.
        </p>
      ) : null}
    </Page>
  );
}
