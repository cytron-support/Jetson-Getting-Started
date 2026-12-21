---
name: Jetson Getting Started
description: A flat dashboard in the style of the NVIDIA App, where a 3D model of the Jetson Orin Nano kit and its live readings explain the board to newcomers. Cytron mark in the title bar.
colors:
  nv-green: "#76b900"
  nv-green-bright: "#8ed000"
  nv-green-deep: "#4b7800"
  on-nv: "#0b1400"
  ok: "#76b900"
  warn-dark: "#f5a524"
  warn-light: "#b36b00"
  bad-dark: "#f25c5c"
  bad-light: "#c62828"
  signal-dark: "#3fb8f5"
  signal-light: "#0a6ebd"
  cytron-dark: "#35b8ec"
  cytron-light: "#0a7fb0"
  ink-dark: "#f2f2f2"
  ink-light: "#1a1a1a"
  mute-dark: "#a8a8a8"
  mute-light: "#555555"
  frame-dark: "#121212"
  frame-light: "#f7f7f7"
  body-dark: "#1b1b1b"
  body-light: "#f2f2f2"
  head-dark: "#262626"
  head-light: "#ebebeb"
  tile-dark: "#262626"
  tile-light: "#ffffff"
  field-dark: "#303030"
  field-light: "#eeeeee"
  dialog-dark: "#333333"
  dialog-light: "#ffffff"
  line-dark: "#333333"
  line-light: "#d4d4d4"
  border-dark: "#3a3a3a"
  border-light: "#c4c4c4"
  canvas-dark: "#0d0d0d"
  canvas-light: "#f0f0f0"
  stage-dark: "#101010"
  stage-light: "#f2f2f2"
  series-memory-dark: "#b48cff"
  series-memory-light: "#7a4fd0"
typography:
  body:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
  heading:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
  chat:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
  subhead:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
  title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
  name:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 500
  reading:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 500
  score:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 600
  feature:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 600
  stat:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 400
  display:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "36px"
    fontWeight: 600
    lineHeight: 1
  code:
    fontFamily: "'IBM Plex Mono', ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 400
rounded:
  control: "2px"
  panel: "4px"
  bubble: "12px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
components:
  button-primary:
    backgroundColor: "{colors.nv-green}"
    textColor: "{colors.on-nv}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.nv-green-bright}"
    textColor: "{colors.on-nv}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink-dark}"
    borderColor: "{colors.border-dark}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "40px"
  tile:
    backgroundColor: "{colors.tile-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.panel}"
    padding: "16px"
  field:
    backgroundColor: "{colors.field-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.control}"
    height: "40px"
  status-badge:
    backgroundColor: "{colors.tile-dark}"
    textColor: "{colors.ink-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "4px 8px"
---

# Design System: Jetson Getting Started

The values above mirror `web/src/styles/tokens.css`, which is the source of truth. Component
CSS uses only its custom properties, so both themes keep working.

![NVIDIA Light theme](docs/images/home-light.png)

## Overview

**North star: "The annotated board."** A 3D Jetson Orin Nano kit is the subject; every reading,
label and status dot points back at a physical part a newcomer can see. The shell around it
follows the NVIDIA App for Windows: a dark title bar, a left icon rail, a header band per page,
green-underlined tabs and flat tiles.

**Key characteristics**

- The 3D stage is the hero on Home; the reading strip, parts panel and view bar float over it
  as flat panels, and the board is framed into the space they leave free.
- One accent, NVIDIA green, for live state, selection, health and the main action.
- Inter for everything a person reads, readings included. Mono only for real code.
- One level of box: a tile holds rows and buttons, never another bordered card.
- Plain labels a first-time Jetson owner understands.

## Principles

- **Explain the hardware.** Every reading connects to a part on the 3D board.
- **Safe by default.** Anything that changes the board asks first and says what will happen.
- **Plain language.** Sentence case, short labels, no jargon without an explanation, no emoji,
  no em dashes.
- **Honest.** Missing readings say `n/a`; simulated data says so in the title bar.
- **Flat.** No gradients, blur, glow or decorative shadows.

## Themes

**NVIDIA Dark** (default) and **NVIDIA Light**, set with `data-theme` on `<html>`. "Same as
device" follows the system. Both are driven by the same tokens; check every change in both.

## Colors

| Role | Token | Dark | Light | Use |
| --- | --- | --- | --- | --- |
| Accent | `--accent` | `#8ed000` | `#4b7800` | Live state, selected tab, focus ring, links |
| NVIDIA green | `--nv-green` | `#76b900` | `#76b900` | Primary button fill (hover `--nv-green-bright`) |
| Text on green | `--on-nv` | `#0b1400` | `#0b1400` | Labels on green |
| Healthy | `--ok` | `#76b900` | `#76b900` | Status dots, good scores |
| Warning | `--warn` | `#f5a524` | `#b36b00` | Warnings, the demo badge |
| Critical | `--bad` | `#f25c5c` | `#c62828` | Faults, danger switches |
| Signal | `--signal` | `#3fb8f5` | `#0a6ebd` | Information, GPU series |
| Cytron | `--cytron` | `#35b8ec` | `#0a7fb0` | The Cytron mark only |
| Text | `--ink`, `--mute` | `#f2f2f2`, `#a8a8a8` | `#1a1a1a`, `#555555` | Primary, secondary text |

**Shell surfaces** (dark / light): `--frame` title bar and rail `#121212` / `#f7f7f7`;
`--body` page `#1b1b1b` / `#f2f2f2`; `--head` header band `#262626` / `#ebebeb`; `--tile`
`#262626` / `#ffffff`; `--field` inputs `#303030` / `#eeeeee`; `--dialog` `#333333` /
`#ffffff`. Lines: `--line`, `--border`, `--rule`. 3D backdrop: `--stage`.

**Chart series**: `--series-1` green (CPU, power), `--series-2` blue (GPU), `--series-3` purple
(memory), `--series-4` amber (temperature), `--series-5` red (second temperature). The thermal
ramp on the 3D board is data colour and sits outside this palette.

**Named rules**

- **The Live-Green Rule.** Green means live, selected, healthy, or the main action. Never
  decoration.
- **The Token-Only Rule.** No literal colour, size or radius in component CSS; add a token.
- **The Cyan-Stays-Home Rule.** Cytron cyan appears only in the Cytron mark.

## Typography

- **Inter** for all interface text and readings. NVIDIA Sans is not licensed for this project;
  Inter is the closest free match (similar width, single-storey g, plain 1). Its tall x-height
  is why body text is 13 px: larger made the pages feel oversized.
- **IBM Plex Mono** only for real code: commands, file paths, the token.
- Fonts are bundled through `@fontsource`; nothing loads from the internet.
- **Tabular digits** only on live readings that change in place (Inter widens hyphens with
  them).

| Token | Size | Use |
| --- | --- | --- |
| `--fs-caption`, `--fs-label`, `--fs-data` | 12 px | Captions, labels, small readings. Nothing is smaller. |
| `--fs-body` | 13 px | Body text, line height 1.45 |
| `--fs-heading`, `--fs-chat` | 14 px | Section headings, assistant messages |
| `--fs-subhead` | 15 px | Sub-headings |
| `--fs-title` | 18 px | Titles in tiles |
| `--fs-name` | 22 px | The board's name on My Jetson |
| `--fs-reading` | 24 px | Readings in the Home strip |
| `--fs-score` | 26 px | Scores |
| `--fs-feature` | 28 px | Home health score, Docs source titles |
| `--fs-stat` | 34 px | System statistics tiles, Diagnose score ring |
| `--fs-display` | 36 px | Largest display number |

Weights 400, 500, 600 only.

## Layout

- **Title bar** (40 px, `--titlebar-h`): Cytron mark, app name, status badge, assistant
  toggle, theme toggle.
- **Rail** (96 px, `--rail-w`): Home, System, Diagnose, Docs, Settings, About, each an icon over
  a label; the current page has a green bar.
- **Page**: header band with the title and main actions, green-underlined tabs where the page
  has sections, then tiles on the page body.
- **Assistant**: a sidebar on the right, opened from the title bar.
- Spacing on a 4 px scale: `--space-xs` 4, `sm` 8, `md` 12, `lg` 16, `xl` 20.
- Breakpoints: 1100 px (statistics tiles go to two columns), 820 px and 760 px (narrow layouts).

## Elevation and shape

- Flat. Elevation is a 1 px border and at most `--shadow-lift` (`0 1px 2px` at 10 %). The
  assistant's pop-up menus are the one exception, with a deeper shadow so they read above the
  chat.
- Corners: `--radius-control` 2 px (buttons, inputs), `--radius-panel` 4 px (tiles, dialogs),
  `--radius-bubble` 12 px (chat bubbles), 999 px for pills and tags, 50 % for dots.
- Borders 1 px (`--border-width`); focus ring 2 px in the accent (`--focus-width`).
- Motion: 0.15 to 0.22 s ease on colour and transform; none when the system asks for reduced
  motion.

## Components

| Component | Rules |
| --- | --- |
| Primary button | `--nv-green` fill, `--on-nv` text, 40 px high, semibold. One per view. |
| Secondary button | 1 px `--border` outline, `--ink` text, `--hover` fill on hover. |
| Dialog buttons | Uppercase with 0.04 em tracking, as in the NVIDIA App; the only uppercase text. |
| Switch | Bright knob on a darker track; red track and knob for dangerous switches. |
| Select, input | `--field` fill, 2 px corners. |
| Tile | `--tile` on `--body`, 4 px corners, no shadow. |
| Tabs | Text in `--tab-ink`; the selected tab in `--ink` with a green underline. |
| Status dot | Green, amber or red, always next to a text label. |
| Dialog | Title as a question ("Change power mode?"), what will happen, then Cancel and the action as a verb. |
| Toast | Short result of an action, top right, with a 3 px green edge. |
| 3D labels | Icon and part name; they avoid each other and the panels. |

## Do and don't

**Do**

- Use the tokens, and check NVIDIA Dark and NVIDIA Light.
- Write labels in plain language and sentence case.
- Name parts as the dashboard does: SoC, Memory, Fan, NVMe SSD, Power, USB ports, Ethernet,
  DisplayPort, 40-pin GPIO, Carrier PCB.
- Pair every status colour with text.
- Keep corners at 2, 4 and 12 px.

**Don't**

- Add blur, glass, gradients, glow or pulsing decoration.
- Nest a bordered card inside a card.
- Use green for anything but live, selected, healthy or the main action.
- Use Cytron cyan outside the Cytron mark, or NVIDIA's logo as the app's logo.
- Use emoji, em dashes, or uppercase outside dialog buttons.
- Hard-code a colour, size or radius in component CSS.

## Accessibility

- Text contrast at least 4.5:1 on its surface in both themes.
- Every control reachable by keyboard, with the visible focus ring.
- Icon-only buttons carry labels for screen readers.
- Status never shown by colour alone.
- Reduced motion respected.
