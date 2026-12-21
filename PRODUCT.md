# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
People new to the NVIDIA Jetson Orin Nano developer kit: learners, makers, students and Cytron
customers setting up or exploring a board, often on a desk or a trusted home, lab or classroom
network, sometimes in demos. Their job: understand what the board is doing, which part is
which, and whether something is wrong, without prior Jetson or Linux expertise.

## Product Purpose
"Jetson Getting Started" is a dashboard that runs on the Jetson itself and opens in any browser.
It combines live readings, an interactive 3D model of the kit that ties each reading to a
physical part, a whole-board diagnosis with a score and plain-language report, guarded board
controls, and an AI assistant grounded in the board's own live data. Success: a newcomer can
read the board's state, fix common problems and change its settings safely on their own.

## Positioning
Everything for a new Orin Nano owner in one place with one install command. A generic system
monitor shows numbers; this dashboard shows them on the part they belong to, checks the carrier
board, explains what is wrong in plain words, and can answer questions about this exact board.

## Operating Context
Runs on the Jetson Orin Nano (JetPack 6) as a systemd service: Flask served by waitress on port
5000, optionally behind nginx on port 80. Viewed from the Jetson's own browser or another
device on the network. Works offline; only the cloud AI providers need the internet. When the
API cannot be reached, the page switches to a clearly labelled simulated demo.

## Capabilities and Constraints
- Interface: React 19 and TypeScript in `web/`, built into `static/app/` (committed, so the
  Jetson needs no Node). three.js, Chart.js and the fonts are bundled; no CDN.
- Pages: Home (3D kit, reading strip, parts panel), System (Performance, Monitoring, My
  Jetson), Diagnose, Docs, Settings (General, Performance, Memory and services, AI assistant,
  Alerts, Access, Maintenance), About.
- 3D model: procedural, from NVIDIA's P3768 carrier and kit drawings. Showcase and Thermal
  modes, exploded view, airflow, camera presets, focus mode, PNG snapshots.
- Controls: power modes, maximum clocks, fan profile, guarded CPU and GPU stress test, Free
  memory, swap file, boot mode, services, host name, restart and shut down. Changes to the
  system go through one root helper with a fixed command list.
- Assistant: Claude (primary), OpenAI, OpenRouter, or a local model through Ollama. Read-only:
  it looks things up and offers buttons for actions; a person always confirms.
- Access: anyone on the network can view; controls need the Jetson's own browser or the
  dashboard token. No HTTPS or user accounts; trusted-network use only.
- Target: Jetson Orin Nano developer kit only. No other platforms.

## Brand Commitments
The look follows the NVIDIA App (flat tiles, NVIDIA green, square corners) and is set in Inter.
Cytron branding is the Cytron mark as app icon, favicon and title-bar logo, plus links on the
About page. NVIDIA's logo appears only where the owner has approved it and is never the app's
logo. The tone is friendly, plain and precise. See DESIGN.md for the visual system.

## Evidence on Hand
Screenshots of the simulated demo in `docs/images/` (Home dark and light, System Performance,
Monitoring, My Jetson, Diagnose, Settings). User and developer documentation in `docs/`. No
testimonials, customers or benchmarks exist, and nothing has yet been verified on a real
Jetson; do not fabricate them.

## Product Principles
- Explain the hardware: every reading connects to a part a learner can see.
- Safe by default: risky actions are guarded, explained and confirmed.
- One command to install, nothing else needed to start.
- Honest about limits: `n/a` for missing readings, a labelled demo, a trusted-network tool.

## Accessibility & Inclusion
Contrast of at least 4.5:1 in both themes, full keyboard use with a visible focus ring, labels
on icon-only buttons, status never by colour alone, reduced motion respected, Celsius or
Fahrenheit, plain language for readers new to the subject.
