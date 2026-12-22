# AI assistant

The assistant is a sidebar that answers questions about your Jetson using its live readings.
Open it with the green **Ask the assistant** button at the bottom right; the button hides while
the sidebar is open. An empty chat shows three starter questions. Provider and model are chosen
in the sidebar header; API keys are in **Settings > AI assistant**.

- It can **look things up**: readings, system logs, failed services, kernel messages, the
  carrier-board check and the 40-pin header.
- It **cannot change anything**. When an action would help, it offers a button (free memory,
  switch to 25W, run the diagnosis, stop the stress test) that opens the dashboard's usual
  confirm dialog.
- It follows a guide written for this board (`.github/skills/jetson-hardware-assistant/SKILL.md`):
  facts about the Orin Nano, the carrier board, the 40-pin header, and safety rules.

## Providers

| Provider | Runs | Needs | Default model | Notes |
| --- | --- | --- | --- | --- |
| **Claude** (Anthropic) | Cloud | API key, internet | `claude-sonnet-5-5` | Recommended: fastest, and best at using the lookups. |
| **OpenAI** | Cloud | API key, internet | `gpt-4.1-mini` | |
| **OpenRouter** | Cloud | API key, internet | `openrouter/auto` | One key for models from many makers. |
| **Ollama** | On the Jetson | Ollama and a model | `nemotron-3-nano:4b` | No internet or key. Slower, and uses most of the board's memory. |

Which provider is used when you have not picked one:

```mermaid
flowchart TD
    A{AI_PROVIDER set in<br/>/etc/default/jetson-dashboard?} -- Yes --> P[That provider]
    A -- No --> B{Claude has an API key?}
    B -- Yes --> C[Claude]
    B -- No --> O[Ollama, local]
```

You can change the provider and model for each chat in the model picker, in the box where you
type. Default models can be changed with environment variables (see
[Configuration](configuration.md#ai-assistant)).

## Add an API key

1. Open **Settings > AI assistant**.
2. Choose the provider and follow the steps shown: sign in to the provider's console
   (Anthropic Console, OpenAI Platform or OpenRouter), create a key, copy it.
3. Paste it in and save.

The key is saved on the Jetson in `~/.config/jetson-dashboard/ai_keys.json`, readable only by
the dashboard's user (mode 0600). It is never sent back to any browser; the page only shows its
last four characters. A key can also come from the environment (`ANTHROPIC_API_KEY`,
`OPENAI_API_KEY`, `OPENROUTER_API_KEY` in `/etc/default/jetson-dashboard`); a key saved in the
page wins over the environment.

Cloud providers charge by token. Each answer shows the tokens it used, and your provider's
console has the totals.

## Use a local model (Ollama)

```sh
curl -fsSL https://ollama.com/install.sh | sh
sudo systemctl enable --now ollama
ollama pull nemotron-3-nano:4b
```

Pull other models the same way; they appear in the model picker and in **Settings > AI
assistant** with the memory each needs.

### Memory

The Orin Nano has 8 GB shared by the CPU, the GPU and everything else, so the dashboard manages
local models carefully:

- **Before loading** a model it checks it will fit: the model's size plus about 20 % plus
  400 MB. If not, it says so and lets you free memory first, or load it anyway.
- **Only one local model at a time**: other loaded models are unloaded first.
- **Cloud questions free memory**: when you ask a cloud provider, idle local models are
  unloaded.
- **Unload** in Settings, or **Free memory** on the System page, gives the memory back at once.

To make room, add a swap file (**Settings > Memory and services > Swap**, 8 GB is a good
choice) and consider booting without the desktop (**Start with the desktop** off).

## How an answer is made

```mermaid
sequenceDiagram
    participant U as Browser
    participant D as Dashboard (Flask)
    participant M as Model (cloud or Ollama)
    U->>D: POST /api/assistant/chat (question, recent messages)
    D->>D: Checks: key present? Ollama running? memory fits?
    alt problem found
        D-->>U: JSON error (401 no key, 503 Ollama down, 409 low memory)
    else ready
        D-->>U: start
        D->>M: instructions + guide + board summary + conversation
        loop up to 4 lookups, within 90 s
            M->>D: lookup request (e.g. get_readings thermal)
            D-->>U: check "Checked: thermal readings"
            D->>M: lookup result
        end
        M-->>D: answer text
        D-->>U: text pieces as they arrive
        opt an action would help
            D-->>U: suggest (button)
        end
        D-->>U: done (tokens used, lookups)
    end
```

- Every question includes a short summary of the board right now (about 15 lines: CPU, GPU,
  temperatures, fan, memory, storage, power, ports, power mode, a running stress test).
- Models that can use tools make up to **4 lookups** per answer (`AI_MAX_LOOKUPS`) within
  **90 seconds** (`AI_TIME_BUDGET`). After that they must answer with what they have.
- **Guided mode**: models that cannot use tools get the lookups the dashboard picks from the
  words in the question (for example "hot" or "fan" adds the thermal readings). The model
  picker marks these models *guided*.
- Cloud models see up to the last 20 messages; local models the last 6, so they stay quick.

The lookups the model can make:

| Lookup | Returns |
| --- | --- |
| `get_readings` | Live readings for one area: overview, CPU, GPU, memory, storage, thermal, power, USB, Ethernet, DisplayPort, processes, device |
| `get_logs` | Recent system log lines, optionally for one service and level |
| `list_failed_services` | systemd services that failed this boot |
| `get_kernel_messages` | Recent kernel messages, optionally containing a word |
| `run_board_check` | The carrier-board checks from the Diagnose page |
| `get_gpio_pins` | Every pin of the 40-pin header and its state |
| `suggest_action` | Offers a button: free memory, 25W mode, run diagnosis, stop the stress test |

## Privacy

- With **Ollama**, nothing leaves the Jetson.
- With a **cloud provider**, the question, the recent conversation, the board summary and
  the results of lookups (which can include log lines, host name and IP addresses) are sent to
  that provider. With OpenRouter, they go to OpenRouter and the model's maker.
- The conversation is kept in your browser only. **Start a new chat** clears it.
- API keys stay on the Jetson and are never included in the diagnostic bundle.

## Compare models (eval set)

`server/ai/eval_cases.json` holds 20 test questions with fixed board data and the facts a good
answer must contain. Run it on the Jetson to choose a model:

```sh
.venv/bin/python -m server.ai.eval --provider anthropic
.venv/bin/python -m server.ai.eval --provider ollama --model nemotron-3-nano:4b
.venv/bin/python -m server.ai.eval --provider openrouter --model openrouter/auto --case fan-stopped
```

Options: `--model`, `--case <id>` (repeatable), `--json` for full results. It needs the
provider's key, or Ollama running.

## When it does not work

See [Troubleshooting](troubleshooting.md#ai-assistant).
