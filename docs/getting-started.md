# Getting started

This guide takes you from a boxed Jetson Orin Nano developer kit to a working dashboard, then
walks you through what to look at first. No Jetson experience is needed.

1. [What you need](#1-what-you-need)
2. [Set up the Jetson](#2-set-up-the-jetson)
3. [Install the dashboard](#3-install-the-dashboard)
4. [Open the dashboard](#4-open-the-dashboard)
5. [Your first ten minutes](#5-your-first-ten-minutes)
6. [Add the AI assistant](#6-add-the-ai-assistant)
7. [Where to go next](#7-where-to-go-next)

```mermaid
flowchart LR
    A[Boxed kit] --> B{Boots to an<br/>Ubuntu desktop?}
    B -- No --> C[Flash JetPack 6<br/>to microSD or NVMe]
    C --> D[First boot and<br/>Ubuntu setup]
    D --> E
    B -- Yes --> E[Install the dashboard<br/>install.sh --admin]
    E --> F[Open http://localhost:5000]
    F --> G[Tour: Home, Diagnose,<br/>System, Settings]
    G --> H[Optional: add the<br/>AI assistant]
```

## 1. What you need

- A **Jetson Orin Nano developer kit** (original or Super) with its **power supply**. Use the
  supply that came with the kit: a weaker one causes slowdowns and over-current warnings.
- A **microSD card** (64 GB or more) or an **NVMe SSD** to boot from.
- For the first boot: a **monitor** (DisplayPort, or an adapter), a **USB keyboard and mouse**.
- A **network connection**: Ethernet, or the kit's Wi-Fi.
- Optional: another computer on the same network, to use the dashboard from your desk.

## 2. Set up the Jetson

If your Jetson already boots to an Ubuntu desktop with JetPack 6, skip to step 3.

1. Write the JetPack 6 image to your microSD card (or set up the NVMe SSD) by following
   NVIDIA's *Jetson Orin Nano Developer Kit Getting Started* guide. The **Docs** page in the
   dashboard links to it, and Cytron's tutorials cover the same steps with pictures.
2. Put the card in the slot under the module, connect the monitor, keyboard, mouse and
   network, then connect power. The board turns on by itself.
3. Follow the Ubuntu setup screens: language, keyboard, time zone, and a user name and
   password. Remember the password: the installer needs it.
4. When the desktop appears, open a terminal (**Ctrl+Alt+T**) and bring the system up to date:

   ```sh
   sudo apt update && sudo apt upgrade -y
   ```

5. Check that JetPack is installed:

   ```sh
   cat /etc/nv_tegra_release
   ```

   You should see a line that starts with `# R36`. That is JetPack 6.

## 3. Install the dashboard

In the terminal on the Jetson:

```sh
sudo apt install -y git
git clone https://github.com/cytron-support/Jetson-Getting-Started.git
cd Jetson-Getting-Started
sudo deploy/install.sh --admin
```

What this does:

- `git` downloads the project.
- `install.sh` first checks the board, then installs what it needs (a private Python
  environment, and `stress-ng` for the stress test), and sets the dashboard up as a service
  called `jetson-dashboard` that starts every time the Jetson boots. It runs as your own user,
  not as root.
- `--admin` adds a small, locked-down helper so the Settings page can change the power mode,
  fan, swap, services and so on. Without it, those settings are read-only.

The installer waits until the dashboard answers, then prints the addresses to open and where
the dashboard token is kept. If something is missing, it stops and says what.
For every option, see [Installation](installation.md).

Keep the folder where you cloned the project: the service runs from it.

## 4. Open the dashboard

**On the Jetson**: open the browser and go to <http://localhost:5000>.

**From another computer** on the same network: go to `http://<jetson-name>.local:5000`, where
`<jetson-name>` is the Jetson's host name (run `hostname` on the Jetson to see it). If `.local`
names do not work on your network, use the Jetson's IP address instead (`hostname -I`).

The badge at the top right tells you where the readings come from:

- **Live**: readings come from the Jetson.
- **Simulated demo**: the browser cannot reach the Jetson's dashboard, so it shows made-up
  readings and turns the controls off. See [Troubleshooting](troubleshooting.md) if you
  expected live readings.

### Who can use the controls

Anyone on your network can *look* at the dashboard. By default, anyone who can open it can also
*change* things (start the stress test, switch power mode, free memory), so keep the Jetson on a
network you trust.

To lock the controls to the Jetson's own browser, set `DASHBOARD_REQUIRE_TOKEN=1` (see
[Configuration](configuration.md)). Other devices then have to send the dashboard token:

```mermaid
flowchart TD
    A[You click a control] --> B{Which browser?}
    B -- The Jetson's own --> OK[Action runs]
    B -- Another device --> C{Token saved<br/>in this browser?}
    C -- Yes --> OK
    C -- No --> D[Dashboard asks for the token]
    D --> E[Paste it from<br/>~/.config/jetson-dashboard/token]
    E --> OK
```

Show the token on the Jetson with `cat ~/.config/jetson-dashboard/token`, or copy it from
**Settings > Access** in the Jetson's own browser.

## 5. Your first ten minutes

### Home: meet the board

![Home](images/home.png)

The Home page shows a 3D model of your kit with live readings across the top and a list of
parts on the right.

- Drag to turn the board, scroll to zoom. **Overview**, **Top**, **Underside** and **Ports**
  jump to set views.
- Click a part, on the board or in the **Parts** list, to see what it is and its live
  readings.
- Move the **Exploded** slider to pull the heatsink, module and carrier board apart.
- Switch to **Thermal** to colour the parts by temperature and see the airflow.
- Press **F** to hide the panels and see only the board.

### Run a diagnosis

Click **Run diagnosis** (top right of Home, or the **Diagnose** page). It reads every sensor
and log and gives the board a score out of 100. It changes nothing on the board. Problems
come first, each with a short explanation and what to do. A new, healthy kit scores 100 or
close to it.

![Diagnose](images/diagnose.png)

### Watch the board work

Open **System > Monitoring** for charts of temperature, load, power, memory, network and
disk. Then try **System > Performance > Stress test**: pick **CPU + GPU** for **2 min** and
turn it on. Watch the temperature and fan rise on the Monitoring tab. The test stops by
itself at the time limit, or earlier if the board reaches the temperature limit (80 °C by
default).

### Make it yours

In **Settings > General** choose the theme (NVIDIA Dark or Light), the temperature unit and
how often readings update. In **Settings > Alerts** choose when the dashboard warns you. These
choices are kept per browser.

## 6. Add the AI assistant

Click the green **Ask the assistant** button at the bottom right to open the assistant. It answers questions about this
board ("Why is my fan loud?", "Is my power supply good enough?", "Which pins are I2C?") using
the live readings.

It needs one of these:

- **A cloud provider** (Claude, OpenAI or OpenRouter): get an API key from the provider's
  website and add it in **Settings > AI assistant**. Claude is recommended.
- **A local model through Ollama**: runs on the Jetson with no internet and no key, but is
  slower and uses most of the board's memory.

  ```sh
  curl -fsSL https://ollama.com/install.sh | sh
  ollama pull nemotron-3-nano:4b
  ```

See [AI assistant](assistant.md) for the details, including how much memory local models need.

## 7. Where to go next

- [User guide](user-guide.md): every page and setting explained.
- [Troubleshooting](troubleshooting.md): when something does not look right.
- The **Docs** page in the dashboard: NVIDIA's guides and Cytron's tutorials.
- The **About** page: the board's specifications and where to get help.
