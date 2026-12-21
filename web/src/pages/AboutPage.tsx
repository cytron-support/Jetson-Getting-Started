/**
 * About: what this is, with the main actions (open Docs, copy support info), where to get
 * help, and, folded away, a reference for the Cytron kits. Board details live on System.
 */
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useTelemetry } from "../app/telemetry";
import { useToast } from "../app/toast";
import { BookIcon, ChevronDownIcon, CopyIcon, CytronMark, ExternalIcon } from "../components/icons";
import { Page } from "../components/Page";
import { CARRIER, COMPARE, COMPARE_HEAD, KITS, KIT_PAGE } from "../lib/kit";
import { supportText } from "../lib/support";
import "./about.css";

const HELP = [
  { href: "https://www.cytron.io", title: "Cytron website", text: "Shop and support" },
  { href: "https://my.cytron.io/tutorial", title: "Cytron tutorials", text: "Guides for makers" },
  {
    href: "https://t.me/nvidiajetson_cytron",
    title: "Jetson community on Telegram",
    text: "Ask other Jetson users",
  },
  { href: KIT_PAGE, title: "Orin Nano kits on Cytron", text: "Kits, specs and warranty" },
] as const;

function Fold({
  title,
  hint,
  open,
  children,
}: {
  title: string;
  hint: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="about-fold" open={open}>
      <summary>
        <span className="about-fold-text">
          <span className="about-fold-title">{title}</span>
          <span className="about-fold-hint">{hint}</span>
        </span>
        <ChevronDownIcon />
      </summary>
      <div className="about-fold-body">{children}</div>
    </details>
  );
}

export function AboutPage() {
  const { source, stats } = useTelemetry();
  const toast = useToast();
  const info = source === "live" ? stats?.info : undefined;

  const copy = () => {
    if (!info) return;
    void navigator.clipboard?.writeText(supportText(info, __APP_VERSION__)).then(
      () => toast("Support info copied"),
      () => toast("Could not copy. Select the text and copy it by hand."),
    );
  };

  return (
    <Page title="About">
      <section className="sec sec-first about-hero" aria-labelledby="about-name">
        <a
          className="about-mark"
          href="https://www.cytron.io"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Cytron Technologies website"
        >
          <CytronMark width={72} height={72} />
        </a>
        <div className="about-hero-text">
          <h2 className="about-name" id="about-name">
            <b>NVIDIA Jetson Orin Nano</b>
            <span className="about-sub">
              <span>Getting Started</span>
              <span className="about-version">v{__APP_VERSION__}</span>
            </span>
          </h2>
          <p className="about-lead">
            A dashboard for the Jetson Orin Nano developer kit, made by Cytron Technologies. It runs
            on the Jetson itself, so open it in the Jetson&apos;s browser or from another device on
            the same network.
          </p>
          <div className="about-actions">
            <NavLink to="/docs" className="btn btn-primary">
              <BookIcon size={16} />
              Open Docs
            </NavLink>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={copy}
              disabled={!info}
              aria-describedby="about-copy-hint"
            >
              <CopyIcon size={16} />
              Copy support info
            </button>
          </div>
          <p className="about-copy-hint" id="about-copy-hint">
            Copy support info is for support requests. It leaves out your hostname and address.
          </p>
        </div>
      </section>

      <section className="sec" aria-labelledby="about-help">
        <h2 className="sec-title" id="about-help">
          Help and community
        </h2>
        <ul className="about-help">
          {HELP.map((l) => (
            <li key={l.href}>
              <a className="about-card" href={l.href} target="_blank" rel="noopener noreferrer">
                <span className="about-card-title">
                  {l.title}
                  <ExternalIcon size={14} />
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </span>
                <span className="about-card-text">{l.text}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="sec" aria-labelledby="about-kit">
        <h2 className="sec-title" id="about-kit">
          Kit reference
        </h2>
        <p className="sec-desc">
          Facts about the 8 GB Jetson Orin Nano kits Cytron sells, from{" "}
          <a href={KIT_PAGE} target="_blank" rel="noopener noreferrer">
            Cytron&apos;s kit page
          </a>
          . The Super kit is the same hardware as the original: JetPack 6.2 or later raises the
          clocks and adds a 25 W power mode, so an original kit can get it after an upgrade.
        </p>

        <div className="about-folds">
          <Fold
            open
            title="Orin Nano and Orin Nano Super"
            hint="40 and 67 TOPS (sparse); up to 25 W"
          >
            <div className="about-table-wrap">
              <table className="about-table">
                <caption className="visually-hidden">
                  Orin Nano and Orin Nano Super compared
                </caption>
                <thead>
                  <tr>
                    <td />
                    {COMPARE_HEAD.map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {COMPARE.map((r) => (
                    <tr key={r.label}>
                      <th scope="row">{r.label}</th>
                      {r.values.map((v, i) => (
                        <td key={i}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>

          <Fold title="On the carrier board" hint="Camera, USB, network, display, storage, M.2">
            <dl className="kv about-kv">
              {CARRIER.map((c) => (
                <div key={c.label}>
                  <dt>{c.label}</dt>
                  <dd>{c.value}</dd>
                </div>
              ))}
            </dl>
          </Fold>

          <Fold title="Kits from Cytron" hint="Developer, Production, Deployment, Vision, Training">
            <ul className="about-kits">
              {KITS.map((k) => (
                <li key={k.name}>
                  <span className="about-kit-name">{k.name}</span>
                  <span className="about-kit-text">{k.text}</span>
                </li>
              ))}
            </ul>
            <p className="note about-note">
              First boot of a Super kit can take a few minutes before the display comes up, and the
              fan may stop for a while. That is normal. Kits with a preloaded SSD ship with JetPack
              6.2: do not format that SSD.
            </p>
          </Fold>
        </div>
      </section>

      <footer className="about-legal">
        <p>
          NVIDIA, Jetson, Orin and JetPack are trademarks of NVIDIA Corporation. Cytron and the
          Cytron logo are trademarks of Cytron Technologies. Claude, OpenAI, OpenRouter and Ollama
          and their logos belong to their respective owners.
        </p>
      </footer>
    </Page>
  );
}
