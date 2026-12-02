# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Learners and makers new to the NVIDIA Jetson Orin Nano developer kit, including Cytron customers using it with Cytron hardware, setting up or exploring a board (often on a trusted LAN, sometimes in demos). Their job: understand what the board is doing, what its parts are, and whether something is wrong.

## Product Purpose
A single-page Flask dashboard ("Jetson Getting Started") that combines live system telemetry, an interactive 3D model of the board, a combined system and carrier-PCB diagnosis, a guarded CPU/GPU stress test, and an AI assistant grounded in the device's own live data. Success: a newcomer can read the board's state and diagnose problems without prior Jetson expertise.

## Positioning
Everything in one page with minimal setup: live telemetry, an interactive 3D model of the actual Orin Nano that ties readings to physical parts (module, heatsink, fan, SSD, carrier), a Run Diagnosis report covering subsystems and the carrier PCB, and an AI assistant grounded in the device's own live data (local by default). A generic system monitor cannot truthfully claim this combination.

## Operating Context
Runs on the Jetson itself (Flask, `python app.py`, port 5000), viewed from a browser on the device or another LAN machine. Falls back to simulated demo telemetry when the API is unreachable. Telemetry covers CPU/GPU, memory, thermals, fan, INA3221 power rails, USB/Ethernet/DisplayPort/GPIO, processes.

## Capabilities and Constraints
- Single static `static/index.html` served by Flask; Three.js and Chart.js load from the jsDelivr CDN.
- 3D modes: Showcase (default) and Thermal, exploded view, airflow, camera presets, NVIDIA Light and Dark themes, PNG snapshots (Save image). Part labels are spaced so they do not overlap.
- Layout: a flat HUD (logo, live badge, title, score), a compact View bar, a Controls panel at the bottom, and a sidebar of cards.
- Controls: stress test (temperature/time/over-current guards), Free memory, camera service toggle, Max performance switch (MAXN_SUPER / 25W).
- AI assistant: local Ollama by default; OpenAI, Claude or Codex CLI selectable.
- No authentication; intended for local or trusted-LAN use (see docs/security.md).

## Brand Commitments
NVIDIA Elements components and an NVIDIA look (NVIDIA green) are the visual base. Cytron branding is limited to the logo and one cyan accent in the header (HUD) and the footer (sidebar). The tone is professional and corporate, with plain-language labels, flat panels and no decorative effects. Everything stays in the single `static/index.html` file. See DESIGN.md for the visual system.

## Evidence on Hand
Screenshots in `docs/images/` (dashboard, Showcase, Thermal, Exploded, Diagnosis, AI assistant, Free memory dialog; hostnames and attached-device names masked). Docs in `docs/`. No testimonials, customers or benchmarks exist; do not fabricate them.

## Product Principles
- Explain the hardware: every reading should connect to a physical part a learner can see.
- Safe by default: risky actions (stress test, power mode, Free memory) are guarded and confirmed.
- Works with little setup: Flask only, graceful fallbacks (demo mode, `n/a`, local AI).
- Honest about limits: trusted-LAN tool, no fabricated data.

## Accessibility & Inclusion
WCAG AA contrast, visible focus states and keyboard-navigable controls are required. Known gap: the Controls panel is scaled to 90%, so its 12px text renders near 10.8px.
