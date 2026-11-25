# Deployment

## Run the dashboard at boot (systemd)

Create `/etc/systemd/system/jetson-dashboard.service` (adjust `User`, paths and
port to your install):

```ini
[Unit]
Description=Jetson Getting Started dashboard
After=network-online.target ollama.service
Wants=network-online.target

[Service]
User=jetson
WorkingDirectory=/home/jetson/Jetson-Getting-Started
Environment=PORT=5000
ExecStart=/home/jetson/Jetson-Getting-Started/.venv/bin/python app.py
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now jetson-dashboard
journalctl -u jetson-dashboard -f
```

Stopping the service sends SIGTERM; the app stops any running stress test
before exiting. The built-in Flask server is for trusted networks. For anything
exposed more widely, run it behind a reverse proxy that adds authentication and
TLS.

## Ollama

### Install and start at boot

```sh
curl -fsSL https://ollama.com/install.sh | sh
sudo systemctl enable --now ollama
systemctl is-enabled ollama        # -> enabled
```

### Pull the model into the service's store

The systemd service runs as the `ollama` user and keeps models in
`/usr/share/ollama/.ollama/models`. That is **separate** from `~/.ollama`,
which `ollama` commands use when you run your own `ollama serve`. A model
pulled into the wrong store causes HTTP 404 (`model ... not found`) in the chat.
Pull with the service running:

```sh
ollama pull nemotron-3-nano:4b
curl -s http://127.0.0.1:11434/api/tags      # model should be listed
```

### Memory tuning for 8 GB Jetsons

With the model loaded, RAM use is high (roughly 6.5 GB of 7.5 GB in testing
with the desktop running) and there may be no swap. The kernel OOM killer can
then kill Ollama mid-request, which shows up as the chat hanging or "thinking"
for a long time. Check for it:

```sh
journalctl -u ollama --no-pager | grep -i oom
```

Recommended fixes:

1. **Swap.** Keep a swapfile active as a safety net (`swapon --show`). To
   create one:

   ```sh
   sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
   sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

2. **Smaller model footprint.** `sudo systemctl edit ollama`, then add:

   ```ini
   [Service]
   Environment="OLLAMA_CONTEXT_LENGTH=2048"
   Environment="OLLAMA_NUM_PARALLEL=1"
   Environment="OLLAMA_KEEP_ALIVE=30m"
   ```

   and `sudo systemctl restart ollama`. A shorter context and a single slot cut
   memory; `KEEP_ALIVE` avoids reloading the model between questions.

3. **Free desktop memory.** Stop `gnome-software` or switch the device to
   headless mode to reclaim several hundred MB.

Expected speed on an Orin Nano 8 GB: about 2 to 3 s for a short answer once the
model is loaded, and a few seconds more for the first request after a load.

### Verify after a reboot

```sh
systemctl is-enabled ollama && systemctl is-active ollama
swapon --show
curl -s http://127.0.0.1:11434/api/tags
```

Then open the dashboard and ask the assistant a question.
