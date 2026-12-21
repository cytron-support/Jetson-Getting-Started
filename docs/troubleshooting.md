# Troubleshooting

Start with the dashboard's own tools: **Diagnose** for the hardware, **System > My Jetson >
Services and logs** for the software, and the service log:

```sh
systemctl status jetson-dashboard
journalctl -u jetson-dashboard -n 100 --no-pager
```

When asking for help, attach a **diagnostic bundle** (Settings > Maintenance). It holds
readings, versions and logs, never the token or API keys.

## The page does not open

```mermaid
flowchart TD
    A[Page does not open] --> B{Opens on the Jetson at<br/>http://localhost:5000?}
    B -- No --> C{systemctl status<br/>jetson-dashboard: active?}
    C -- No --> C1[Read journalctl -u jetson-dashboard.<br/>See 'The service does not start']
    C -- Yes --> C2{Installed with --nginx?}
    C2 -- Yes --> C3[Use http://localhost,<br/>no :5000]
    C2 -- No --> C4[Shows 'not built'?<br/>static/app is missing]
    B -- Yes --> D{Opens from the other<br/>computer by IP address?}
    D -- No --> D1[Same network? Firewall?<br/>HOST=127.0.0.1 without nginx?]
    D -- Yes --> E{'Unknown host' error?}
    E -- Yes --> E1[Add the name to ALLOWED_HOSTS]
    E -- No --> E2[.local names do not resolve:<br/>use the IP, or install avahi /<br/>Bonjour on the computer]
```

| Symptom | Fix |
| --- | --- |
| `The dashboard is not built` | `static/app/` is missing or incomplete. Get a fresh copy of the project (it ships built), or build it on a development machine (`cd web && npm ci && npm run build`) and copy `static/app/` over. |
| `Unknown host 'xyz'` | You reached it by a name it does not know. Add it to `ALLOWED_HOSTS` in `/etc/default/jetson-dashboard` and restart the service. |
| `name.local` does not resolve | Windows needs Bonjour (comes with iTunes) or use the IP address. On the Jetson, check `systemctl status avahi-daemon`. |
| Works on the Jetson only | Without nginx, check `HOST=0.0.0.0` in `/etc/default/jetson-dashboard`. Check a firewall: `sudo ufw status`. |
| Port 80 shows nginx's welcome page | The default site is still enabled: `sudo rm /etc/nginx/sites-enabled/default && sudo systemctl reload nginx`. |

## The service does not start

| Log says | Fix |
| --- | --- |
| `Unable to load Jetson assistant skill` | `.github/skills/jetson-hardware-assistant/SKILL.md` is missing or empty. The dashboard needs it; restore it from the project. |
| `Address already in use` | Something else uses port 5000. Find it with `sudo ss -ltnp \| grep :5000`, or set another `PORT`. |
| `No module named flask` | The Python environment is broken: `sudo deploy/install.sh` again. |
| Installer: `this dashboard runs on a Jetson Orin Nano` | It only installs on a Jetson (arm64 with JetPack). |
| Installer: `pip could not install requirements.txt` | The Jetson needs the internet for the install. Check `ping pypi.org`. |
| Installer: `the dashboard did not answer` | The last log lines are shown above the message; find them in this table. |
| Installer: `--power was replaced by --admin` | Run `sudo deploy/install.sh --admin`. |
| `waitress is not installed` (warning) | It runs on Flask's development server instead. `.venv/bin/pip install -r requirements.txt`. |

## It says Simulated demo

The browser cannot reach `/api/stats`. The page keeps trying and switches back to **Live** by
itself.

- The service stopped or is restarting: `systemctl status jetson-dashboard`.
- You opened a copy of the page that is not served by the Jetson (for example the development
  server with no back end running).
- The network dropped between your computer and the Jetson.

## Readings show n/a

A reading is `n/a` when its sensor or tool is not there. On a Jetson Orin Nano with JetPack 6,
everything should be present. Off a Jetson, every hardware reading is `n/a`; that is expected.

| Reading | Comes from |
| --- | --- |
| Power, rails | INA3221 monitor in `/sys/bus/i2c/drivers/ina3221/` |
| Fan speed, duty | `/sys/class/hwmon/hwmon*/fan1_input` and `pwm1`; needs `nvfancontrol` running |
| GPU load | `/sys/devices/platform/17000000.gpu/load` (or a similar path) |
| Over-current events | `soctherm_oc` hwmon counters (`oc*_event_cnt`) |
| Power mode | `nvpmodel -q` |
| Software versions | `dpkg-query` for the `nvidia-jetpack` packages |

## A control does not work

| Message | Fix |
| --- | --- |
| `This action needs the dashboard token` | Enter the token (Settings > Access). Show it on the Jetson with `cat ~/.config/jetson-dashboard/token`. |
| `Cross-origin requests are not allowed` | The request came from another website, or the address you used differs from the one the browser sends. Open the dashboard by one address. |
| `The admin helper is not installed` | `sudo deploy/install.sh --admin` |
| `the sudoers rule is not installed` | Same: `sudo deploy/install.sh --admin`. |
| Power mode: `Stop the stress test before switching` | MAXN modes are refused while a stress test runs. |
| Maximum clocks off: `no saved clocks to restore` | Clocks were set outside the dashboard. Reboot, or change the power mode, to reset them. |
| Swap: `Not enough free disk space` | A swap file needs its size plus 5 GB free. |
| Camera: `has no [Install] section` | Add `WantedBy=default.target` under `[Install]` in the camera's service file. |
| Camera AI does not start at boot | `sudo loginctl enable-linger $USER` once. |

## Stress test

| Message | Meaning |
| --- | --- |
| `The board is resting between runs` | The rest between runs (Settings > Performance) has not passed. |
| `The board is at … Let it cool` | The board must be 5 °C below the limit to start. |
| `The GPU test needs the CUDA compiler` | `nvcc` was not found at `/usr/local/cuda/bin/nvcc`. Install the CUDA toolkit: `sudo apt install nvidia-jetpack`. |
| Stopped: `temperature limit reached` | Working as intended. If this happens fast, check that the fan spins and the heatsink is seated. |
| Stopped: `over-current protection` | The board throttled itself because the power supply could not keep up. Use the kit's own power supply and a good cable. |
| Stopped: `a stress worker exited unexpectedly` | Look at `journalctl -u jetson-dashboard`. The GPU program is rebuilt if you delete `~/.cache/jetson-dashboard-stress/`. |

## AI assistant

| Problem | Fix |
| --- | --- |
| `needs an API key` | Add one in Settings > AI assistant. |
| `No internet connection` next to a cloud provider | The Jetson cannot reach the provider. Check `ping api.anthropic.com` on the Jetson. |
| `Ollama is not running` | `sudo systemctl start ollama` (and `enable` to start at boot). |
| No local models listed | `ollama pull nemotron-3-nano:4b` |
| `Not enough free memory to load this model` | Free memory (System > Performance), add swap, pick a smaller model, or turn off the desktop at boot. |
| Answer arrives all at once behind nginx | The `/api/assistant/` block needs `proxy_buffering off`. Reinstall the site: `sudo deploy/install.sh --nginx`. |
| The model loops or answers badly | Try another model. Models marked *guided* cannot look things up. Compare models with the [eval set](assistant.md#compare-models-eval-set). |
| Authentication or credit errors | The key was revoked or the account has no credit. Check the provider's console. |

## The 3D board is missing or slow

- `needs WebGL`: turn on hardware acceleration in the browser, or use another browser. The
  parts panel still shows every reading.
- Slow while a local AI model runs: **Settings > General > 3D board detail > Low**.

## Useful commands

```sh
sudo systemctl restart jetson-dashboard          # restart the dashboard
journalctl -u jetson-dashboard -f                # follow its log
cat ~/.config/jetson-dashboard/token             # the token
curl -s http://127.0.0.1:5000/api/stats          # raw readings
nvpmodel -q                                      # power mode
sudo jetson_clocks --show                        # clocks
systemctl --failed                               # failed services
journalctl -k -b -p warning                      # kernel warnings this boot
free -h; swapon --show                           # memory and swap
ollama ps                                        # loaded local models
```
