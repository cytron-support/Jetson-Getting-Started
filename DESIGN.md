---
name: Jetson Getting Started
description: A flat, corporate NVIDIA-style dashboard where a 3D board model and live telemetry explain the Jetson Orin Nano to newcomers, with Cytron branding in the header and footer.
colors:
  nv-green: "#76b900"
  nv-green-bright: "#8ed000"
  nv-green-deep: "#4b7800"
  on-nv: "#0b1400"
  focus-blue: "#2f8fe0"
  signal-blue: "#3fb8f5"
  signal-blue-light: "#0a6ebd"
  ok: "#76b900"
  warn: "#f5a524"
  bad: "#f25c5c"
  bad-light: "#c62828"
  ink-light: "#1a1a1a"
  ink-dark: "#f2f2f2"
  mute-light: "#555555"
  mute-dark: "#a8a8a8"
  canvas-light: "#f0f0f0"
  canvas-dark: "#0d0d0d"
  sidebar-light: "#f7f7f7"
  sidebar-dark: "#121212"
  stage-light: "#f2f2f2"
  stage-dark: "#101010"
  card-light: "#ffffff"
  card-dark: "#1a1a1a"
  card-raised-dark: "#242424"
  border-light: "#c4c4c4"
  border-dark: "#3a3a3a"
  cytron-light: "#0a7fb0"
  cytron-dark: "#35b8ec"
  dormant-slate-600: "#475569"
  dormant-slate-500: "#64748b"
  dormant-slate-400: "#94a3b8"
  dormant-slate-200: "#e2e8f0"
  dormant-slate-800: "#1e293b"
  dormant-slate-900: "#0f172a"
  dormant-gray-900: "#111827"
  dormant-sky-600: "#0284c7"
  dormant-sky-400: "#38bdf8"
  dormant-teal-500: "#14b8a6"
  dormant-green-500: "#22c55e"
  dormant-green-700: "#0b875b"
  dormant-lime-600: "#65a30d"
  dormant-lime-500: "#84cc16"
  dormant-violet-600: "#7c3aed"
  dormant-purple-500: "#a855f7"
  dormant-pink-500: "#ec4899"
  dormant-red-500: "#ef4444"
  dormant-orange-600: "#ea580c"
  dormant-amber-600: "#d97706"
  dormant-amber-500: "#f59e0b"
  dormant-emerald-deep: "#12291a"
  dormant-midnight-deep: "#131c33"
  dormant-charcoal-deep: "#212832"
  dormant-charcoal: "#2d3642"
  dormant-glass-mint: "#cdeee3"
  dormant-glass-sky: "#cfe3ff"
  dormant-glass-lilac: "#e6d9ff"
  dormant-stage-edge: "#e6e6e6"
  dormant-on-nv-deep: "#152400"
typography:
  body:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  hud-title:
    fontFamily: "'IBM Plex Sans', system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
  title:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "18px"
    fontWeight: 500
  subhead:
    fontFamily: "'IBM Plex Sans', system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
  chat:
    fontFamily: "'IBM Plex Sans', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
  heading:
    fontFamily: "'IBM Plex Sans', system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
  label:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "12px"
    fontWeight: 500
  data:
    fontFamily: "'IBM Plex Mono', monospace"
    fontSize: "12px"
    fontWeight: 500
    letterSpacing: "0"
  score:
    fontFamily: "'IBM Plex Sans', system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 600
  display:
    fontFamily: "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
    fontSize: "36px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.02em"
  stage-label:
    fontFamily: "'IBM Plex Sans', system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 600
rounded:
  control: "2px"
  panel: "4px"
  bubble: "12px"
  dormant-lg: "16px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
components:
  button-primary:
    backgroundColor: "{colors.nv-green-bright}"
    textColor: "{colors.on-nv}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.nv-green-bright}"
    textColor: "{colors.on-nv}"
  toolbar-button:
    backgroundColor: "{colors.card-dark}"
    textColor: "{colors.mute-dark}"
    rounded: "{rounded.control}"
    padding: "3px 6px"
  card:
    backgroundColor: "{colors.card-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.panel}"
    padding: "16px"
  status-badge:
    backgroundColor: "{colors.card-dark}"
    textColor: "{colors.ink-dark}"
    typography: "{typography.data}"
    rounded: "{rounded.control}"
    padding: "4px 8px"
---

# Design System: Jetson Getting Started

## Overview

**Creative North Star: "The Annotated Specimen"**

A 3D Orin Nano fills the stage, and every label, badge and pin points back at a physical part. Telemetry is the annotation, the board is the subject. The sidebar is the field notebook beside it: stacked cards of readings, a diagnosis report, the AI assistant.

The look is corporate and flat, in the manner of NVIDIA Elements: neutral graphite and white surfaces, 1px borders, 2px and 4px corners, no blur, no gradients, no glow. One accent, NVIDIA green, marks the live state and the two primary actions. Two themes ship, NVIDIA Light and NVIDIA Dark, both driven by the same tokens. Newcomers should read state at a glance in plain language, without learning a vocabulary of chrome.

**Key Characteristics:**
- The 3D stage is the hero; the HUD, View bar and Controls panel float over it as flat bordered panels.
- Monospace for measured values, IBM Plex Sans for everything a person would say aloud.
- Green means live, selected-as-action, or healthy. Amber and red mean warn and fault.
- One level of box only: a panel or card holds buttons and rows, never a second bordered card.
- Plain labels ("Part labels", "Free memory", "Max performance", "Save image").
- Theme-driven: every color is a CSS custom property on `body.theme-*`.

## Colors

A near-neutral graphite and white palette with one electric green, one cool blue for focus, and a cyan reserved for Cytron.

### Primary
- **Jetson Green** (#76b900, bright #8ed000 in dark, deep #4b7800 as text on light): the Run Diagnosis and AI Assistant buttons, live badge dots, the diagnosis report border, slider thumbs. Text on green is always `on-nv` (#0b1400).

### Secondary
- **Focus Blue** (#2f8fe0): the 2px focus ring on every interactive control.
- **Signal Blue** (#3fb8f5 dark / #0a6ebd light): chart accent and informational pills.

### Tertiary (status)
- **Caution Amber** (#f5a524 dark / #b36b00 light): warnings, the DEMO badge dot.
- **Fault Red** (#f25c5c dark / #c62828 light): errors, thermal or power faults.

### Neutral
- **Canvas** (#0d0d0d dark / #f0f0f0 light) and **Stage** (#101010 / #f2f2f2): page and 3D backdrop, flat.
- **Sidebar** (#121212 / #f7f7f7), **Panel** (#1a1a1a / #ffffff), **Panel Raised** (#242424 / #f3f5f6).
- **Hairline** (#3a3a3a / #c4c4c4): borders; a softer 9-10% alpha rule divides content inside a card.
- **Ink** (#f2f2f2 / #1a1a1a) and **Mute** (#a8a8a8 / #555555): primary and secondary text, both above 4.5:1 on their panels.

### Cytron
- **Cytron Cyan** (#0a7fb0 on light, #35b8ec on dark): the logo and the one footer rule. Nothing else.

### Dormant theme colors
The Charcoal, Midnight, Emerald, Liquid Glass and Blueprint themes are no longer selectable. Their styles remain in the file and their literal colors are listed above as `dormant-*` so they are documented, not drift.

### Named Rules
**The Live-Green Rule.** Green marks the live state, the two primary actions, and healthy readings. It is never decoration.

**The Token-Only Rule.** No new hex in component CSS. Every color comes from a `--var` so both themes keep working.

**The Cyan-Stays-Home Rule.** Cytron cyan appears only in the logo and the footer rule.

## Typography

**Sans:** IBM Plex Sans (with system-ui)
**Mono:** IBM Plex Mono (with monospace)

**Character:** A plain industrial sans for explanation, paired with a mono for anything measured. Tabular numerals are on globally so values don't jitter as they update.

### Hierarchy
- **HUD title** (600, 18px): "Jetson Orin Nano Diagnosis".
- **Score** (600, 26px in the HUD, 36px elsewhere): the diagnosis score.
- **Subhead** (600, 16px): dialog titles and the part inspector name.
- **Heading** (600, 14px): sidebar card titles.
- **Body** (400, 13px): summaries, chat, report prose; chat bubbles 15px.
- **Label** (500, 12px): buttons, toggles, row captions.
- **Data** (IBM Plex Mono 500, 12px): readings, badges, ticks. Sentence case, no tracking.

12px is the floor everywhere except the Controls panel, which is scaled to 90% and renders about 10.8px.

### Named Rules
**The Mono-For-Measure Rule.** A sensor number, identifier or path is set in mono. A phrase a person would say is set in the sans.

## Layout

A two-column viewport grid: a fluid 3D stage and a fixed 425px sidebar (collapsible with the Sidebar toggle). The page does not scroll on desktop; the sidebar does. Three flat panels float over the stage: the HUD at top-left (280px wide, 14px from the edges), the View bar at top-right, and the Controls panel at bottom-center (90% scale, open by default, up to 960px wide).

The HUD holds only the Cytron logo, the Live badge, the title and the score with its summary. The View bar holds HUD, Part labels, Controls, Sidebar, the theme toggle and Hide All.

Spacing is a 4px scale (4 / 8 / 12 / 16 / 20), 16px between sidebar cards, 16px card padding, 72px bottom padding so the AI Assistant button never covers content. Below 980px the layout becomes one column (stage 74vh, sidebar beneath); at 600px and below the stage rises to 92vh, the HUD compacts, and the Controls panel is height-capped and scrolls.

### Controls panel
Two view modes only, Showcase and Thermal. Rows (Showcase or Thermal tools, Scene, Camera, Appearance, Stress) are separated by spacing and a small caption, not by boxes.

## Elevation & Depth

Flat. Depth comes from tonal steps (canvas, sidebar, panel, raised) and a single 1px border. Floating panels add one faint shadow only so they read over the 3D scene. There is no backdrop blur and no stacked shadow.

### Shadow Vocabulary
- **Panel lift** (`box-shadow: 0 1px 2px rgba(0,0,0,0.10)`): HUD, View bar, Controls panel, part labels.
- **Dialog scrim** (`rgba(0,0,0,0.5)`): behind confirm dialogs, which sit above the assistant window.

### Named Rules
**The One-Border Rule.** Elevation is declared once: a border, with at most the faint panel lift. Never a border under a wide soft shadow.

## Shapes

Small and square. 2px for buttons, selects, toggles, badges and part labels. 4px for panels, cards and dialogs. 12px only for chat bubbles. 1px borders everywhere; unpressed View toggles use a dashed border to read as "off".

## Components

### Buttons
- **Primary:** Jetson Green fill, near-black text, 12px/500, 8px 16px, 2px corners. Two exist: Run Diagnosis and the floating AI Assistant. Hover brightens slightly and keeps dark text.
- **Secondary:** Panel Raised fill, hairline border, ink text (Free memory, Start Camera).
- **Toolbar and pill toggles:** pressed is an Ink fill with Canvas-colored text; unpressed is outlined and muted (dashed in the View bar).
- **Focus:** 2px Focus Blue outline, 2px offset, on every control.
- **Disabled:** 55% opacity.

### Badges
Mono 12px, 2px corners, ink text on a subtle tint. A small colored dot carries state: green for live, amber for demo.

### Cards
4px corners, Panel fill, 1px border, 16px padding, a title bar with one hairline under it. Items inside a card are flat rows or a single tint, never bordered boxes.

### Inputs
Raised fill, hairline border, 2px corners. The AI input takes the Focus Blue ring.

### 3D callout pins (signature)
Small labels with a swatch dot, 2px corners, 1px border, tethered to parts by dashed lines. Overlapping labels are pushed apart automatically; hovered, focused and selected pins sit on top.

### Cytron lockup
The real Cytron Technologies logo (transparent PNG, embedded) at 26 to 32px high in the HUD header and the sidebar footer, linked to cytron.io, with a 2px cyan rule above the footer.

## Do's and Don'ts

### Do:
- **Do** use theme custom properties and check any change in both NVIDIA Light and NVIDIA Dark.
- **Do** set sensor values, IDs and paths in IBM Plex Mono at 12px with tabular numerals.
- **Do** keep radii at 2px (controls), 4px (panels) and 12px (chat bubbles), and borders at 1px.
- **Do** write labels in plain language a first-time Jetson owner understands.
- **Do** keep status color paired with a text cue (LIVE or DEMO, not color alone).

### Don't:
- **Don't** add blur, glass, gradients, glow, gradient text or pulsing decoration.
- **Don't** nest a bordered card inside a card or a box inside a panel row.
- **Don't** use green for anything other than live, the two primary actions, or healthy state.
- **Don't** use Cytron cyan outside the logo and the footer rule.
- **Don't** uppercase labels, use emoji, or use an em-dash in text.
- **Don't** hard-code a hex in component CSS or fork structure per theme.
