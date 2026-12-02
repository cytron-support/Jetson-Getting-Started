# Troubleshooting

## AI chat

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Cannot reach LLM endpoint ... Connection refused` | Ollama is not running. | `sudo systemctl enable --now ollama`. |
| `HTTP 404 ... model 'nemotron-3-nano:4b' not found` | The model is not in the **service's** store (the `ollama` user, not `~/.ollama`). | With the service running: `ollama pull nemotron-3-nano:4b`. See [deployment.md](deployment.md). |
| Chat "thinks" very long, then times out | Out of memory; the OOM killer restarted Ollama, or the model is reloading. | Add swap, lower the context, free GUI memory. Confirm with `journalctl -u ollama \| grep -i oom`. |
| `LLM endpoint returned an empty response` | The model returned only reasoning text. | Retry; try another model or `OPENAI_MODEL`. |
| Replies say "Out of scope" | The question was judged unrelated to Jetson or electronics. | Rephrase around the device, or edit the skill in `.github/skills/`. |
| `OPENAI_API_KEY is not set` | Non-local endpoint without a key. | Export `OPENAI_API_KEY`, or use the local default. |

| `<provider> needs an API key` | A cloud provider is selected but no key is saved. | Click **Set key** in the AI panel (or export `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`). |
| `HTTP 401` from OpenAI or Anthropic | The saved key is wrong or revoked. | **Change key** in the AI panel. |
| Codex shows "Run `codex login`" | The Codex CLI is installed but not signed in. | Run `codex login` on the Jetson as the user running the dashboard. |

The request timeout to the model is 120 s.

## Dashboard

| Symptom | Fix |
| --- | --- |
| Blank page and "Unable to load Three.js or Chart.js" | The browser needs internet access to the jsDelivr CDN. Check connectivity and refresh. |
| Badge says "Simulated Demo" | The page cannot reach `/api/stats`. Confirm `python app.py` is running and the URL and port are right. |
| `Port 5000 is in use` | Another program is on the port. Stop it or set `PORT=5001`. |
| Values show `n/a` | The data source is not present on this system (for example not a Jetson, or missing permissions). |
| Colours look washed out or too dark | Use the **Brightness** slider and the Theme menu in the Controls panel. |
| 3D view is slow | Lower the browser window size, turn off Airflow, or use a desktop browser instead of the Jetson itself. |

## Stress test

| Message | Meaning |
| --- | --- |
| `Cooling down - wait m:ss` | Cooldown after the previous run (`STRESS_COOLDOWN_SECONDS`). |
| `Board is already at N°C` | Let it cool below `STRESS_MAX_TEMP - 5`. |
| `GPU stress unavailable (CUDA toolkit / nvcc not found)` | Install the CUDA toolkit (JetPack) or use CPU mode. |
| Run ended early | See the `reason` in the status: time limit, temperature cut-off or over-current events. |

## Useful commands

```sh
systemctl status ollama jetson-dashboard
journalctl -u ollama -n 50 --no-pager
free -m; swapon --show
curl -s http://127.0.0.1:5000/api/stats | head -c 400
```
