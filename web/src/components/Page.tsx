import { useEffect, type ReactNode } from "react";
import { NavLink } from "react-router-dom";

interface PageProps {
  title: string;
  subtitle?: string;
  /** Underline tabs under the header (System). */
  tabs?: readonly { to: string; label: string }[];
  /** Shown at the right of the header. */
  aside?: ReactNode;
  children: ReactNode;
}

/** Page frame: grey header, optional tabs, scrolling body. Also sets the document title. */
export function Page({ title, subtitle, tabs, aside, children }: PageProps) {
  useEffect(() => {
    document.title = title;
  }, [title]);

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-sub">{subtitle}</p> : null}
        {aside ? <div className="page-aside">{aside}</div> : null}
      </div>
      {tabs ? (
        <nav className="tabs" aria-label={`${title} sections`}>
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} className="tab">
              {t.label}
            </NavLink>
          ))}
        </nav>
      ) : null}
      <div className="page-body">{children}</div>
    </div>
  );
}

interface SectionProps {
  title: string;
  /** Use h3 inside a titled group (Settings). */
  level?: 2 | 3;
  description?: ReactNode;
  /** Control at the right of the row. */
  control?: ReactNode;
  children?: ReactNode;
  first?: boolean;
}

/** A settings-style row: title and description on the left, the control on the right. */
export function Section({ title, level = 2, description, control, children, first }: SectionProps) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <section className={`sec${first ? " sec-first" : ""}${level === 3 ? " sec-sub" : ""}`}>
      <div className="row">
        <div className="row-text">
          <H className={level === 2 ? "sec-title" : "row-title"}>{title}</H>
          {description ? <div className="sec-desc">{description}</div> : null}
        </div>
        {control ? <div className="row-control">{control}</div> : null}
      </div>
      {children}
    </section>
  );
}
