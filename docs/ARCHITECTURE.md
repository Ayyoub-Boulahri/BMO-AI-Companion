# Architecture

BMO is an Electron app with two processes. The **renderer** draws the face and runs the chat UI.
The **main** process talks to the outside world (Ollama, edge-tts, Whisper, Open-Meteo, Deezer, the web, your computer).
They only meet through the `window.bmo` bridge in `src/preload/index.js`.

## Folder layout

The code is split by process first, then by feature: each feature keeps its code (and its IPC
channels) in one folder, so adding or changing a feature touches one place.

```
src/
  main/                  Electron main process (Node)
    index.js             app lifecycle: single instance, bmo-media:// protocol, permissions, alerts, quit
    window.js            the window and the tray icon
    ipc.js               the IPC bridge: settings + app channels, then each feature's ipc.js
    settings.js          settings.json (name, model, voice, speed, tray)
    features/
      brain/             ollama.js (model pick, streaming chat) + ipc.js (llm:*)
      voice/             tts.js (edge-tts), stt.js + stt_server.py (faster-whisper) + ipc.js (tts:*, stt:*)
      weather/           Open-Meteo + ipc.js (weather:*)
      music/             local folder + Deezer + ipc.js (music:*, the bmo-media:// handler)
      pc/                computer actions, one file per topic (apps, open, files, notes, windows,
                         screenshot, system, clipboard), index.js = the public API, ipc.js (pc:*)
      web/               web answers: http, money, news, wikipedia, pages, search (hidden window),
                         index.js = routing + lookUp, ipc.js (web:*)
      monitoring/        telemetry.js (OpenTelemetry), events.js (recent failures), health.js (30 s samples),
                         alerts.js (Alertmanager polling) or local-alerts.js (built-in rules), ipc.js
  preload/index.js       window.bmo: the only API the page can use
  renderer/              the page (ES modules, no Node)
    index.html, app.js   markup and the controller (ask() flow, voice, idle, boot)
    ui/                  face, chat, boot screen, settings panel, action card, yes/no bar, styles/
    voice/               voice playback + mouth level, push-to-talk mic (+ worklet), 8-bit sounds
    features/
      actions.js         routes the model's [ACTION:...] tags, context() for the prompt, look actions
      music/ weather/ timer/ files/ pc/ web/   one module per action group
      alerts/ eggs/ mood/                      monitoring alerts, easter eggs, mood memory
  shared/                pure code, no window, files or network (runs in the page, testable with node)
    brain/               actions.js (emotions + action list), prompt.js (system prompt), parser.js (tags)
    intents/             what the friend's words ask for: checkAction(), pcFromText(), whereFrom()...
infra/
  docker/                install.sh / bmo.sh (+ Windows .ps1), docker-compose.yml, gpu.yml, Dockerfile (voice)
  monitoring/            Prometheus, Alertmanager + alert rules, Loki, OpenTelemetry Collector, Grafana
assets/                  icons
docs/                    this file
```

Rules that keep it tidy:
- A feature folder never imports another feature. `actions.js` (renderer) and `ipc.js` (main) wire them
  together and pass what a feature needs (like `onRing: stop the music`).
- `src/shared` stays pure: no DOM, no `fs`, no `fetch`. That is why the prompt and the intent rules can be
  tested from node.
- Each main feature registers its own IPC channels in its `ipc.js`. A new channel also needs a line in `src/preload/index.js`.

## Processes and modules

```mermaid
flowchart LR
  subgraph R["Renderer (src/renderer)"]
    direction TB
    app["app.js<br/>controller"]
    ui["ui/<br/>face, chat, boot,<br/>settings panel, cards"]
    voice["voice/<br/>speech clips + mouth level,<br/>mic, 8-bit beeps"]
    acts["features/actions.js<br/>music, weather, timer,<br/>files, pc, web"]
    extra["features/<br/>eggs, mood, alerts"]
    shared["shared/<br/>prompt, tag parser,<br/>intent rules"]
    app --> ui
    app --> voice
    app --> acts
    app --> extra
    app --> shared
    voice -- loudness --> ui
  end

  bridge{{"src/preload<br/>window.bmo"}}

  subgraph M["Main process (src/main)"]
    direction TB
    ipc["ipc.js<br/>+ features/*/ipc.js"]
    ollama["brain/ollama.js"]
    tts["voice/tts.js"]
    stt["voice/stt.js"]
    wx["weather/"]
    mus["music/<br/>+ bmo-media:// protocol"]
    set["settings.js<br/>settings.json"]
    pcm["pc/<br/>apps, folders, files, notes,<br/>screenshot, volume, lock,<br/>status, clipboard, close"]
    web["web/<br/>web answers +<br/>hidden search window"]
    mon["monitoring/<br/>telemetry, health,<br/>alerts (built-in or Alertmanager)"]
    win["window.js<br/>window + tray"]
    ipc --> ollama & tts & stt & wx & mus & pcm & web
    set --> tts
    set --> ollama
  end

  R <-->|IPC| bridge <-->|IPC| M
  ollama <-->|HTTP stream| O[("Ollama<br/>llama3.1:8b")]
  tts -->|spawns| E[["edge-tts CLI<br/>(internet)"]]
  stt <-->|stdin/stdout| W[["stt_server.py<br/>faster-whisper small.en"]]
  wx -->|HTTPS| OM[("Open-Meteo")]
  mus -->|HTTPS| DZ[("Deezer previews")]
  mus -->|reads| MF[("~/Music")]
  web -->|HTTPS| WEB[("DuckDuckGo + result pages,<br/>exchange rates, CoinGecko,<br/>Google/Bing News RSS, Wikipedia")]
  pcm -->|gtk-launch, pactl, wmctrl,<br/>screensaver, browser, /sys| PC[["your computer"]]
  mon -->|OTLP / HTTP| MS[("infra/monitoring<br/>stack (optional)")]
```

## One message, start to finish

```mermaid
sequenceDiagram
  actor U as You
  participant A as app.js
  participant M as main process
  participant O as Ollama
  participant W as Whisper
  participant T as edge-tts

  alt talks (holds Space)
    U->>A: voice, recorded by mic.js
    A->>M: stt:transcribe(16 kHz audio)
    M->>W: PCM
    W-->>A: text, put in the input box
  else types
    U->>A: types a message
  end
  A->>A: mood.notice(), name? → settings
  alt easter egg (BMO chop, Football, detective mode)
    A->>U: scripted animation + line (no LLM)
  end
  A->>A: face = thinking
  A->>M: llm:chat(system prompt + context: weather, music, timer, mood, detective + last 12 messages)
  M->>O: POST /api/chat (stream)
  O-->>M: tokens
  M-->>A: llm:delta
  A->>A: parse [EMOTION:x] → face changes
  A->>M: tts:speak(opening sentences)
  A->>M: tts:speak(rest of reply)
  M->>T: synthesize
  T-->>A: mp3 bytes
  A->>U: voice plays, mouth follows loudness, bubble types along
  Note over A: [ACTION:x:value] tag → features/actions.js<br/>(music starts once BMO stops talking)
```

## Tool calling (chains of actions)

With a model that is good at tool calling (`qwen3:14b`, `qwen2.5:14b`, `qwen3:8b`...: picked first when installed),
BMO does not write `[ACTION:...]` tags. It uses Ollama's **tools** API in a loop, so one request can chain several actions:

```mermaid
sequenceDiagram
  actor U as You
  participant A as app.js askTools()
  participant O as Ollama (qwen3:14b)
  participant T as features/actions.js runTool()
  U->>A: "find my CV, copy it to a new folder called Applications and open it"
  A->>O: messages + 27 tool definitions (src/shared/brain/tools.js)
  O-->>A: tool_calls: find_file(cv)
  A->>T: find_file → { ok, matches: [{ path: ~/Documents/jobs/cv.pdf }] }
  A->>O: + tool result
  O-->>A: tool_calls: create_folder(Applications)
  A->>T: → { ok, path: ~/Desktop/Applications }
  O-->>A: tool_calls: copy_file(cv.pdf path, Applications path)
  A->>T: → { ok, path: ~/Desktop/Applications/cv.pdf }
  O-->>A: tool_calls: open(copy path)
  A->>T: → { ok }
  O-->>A: "[EMOTION:proud] Done! BMO copied your CV into Applications and opened it."
  A->>U: face, bubble, voice
```

- **Tools** (`src/shared/brain/tools.js`): the same actions as the tags plus `copy_file`, as JSON-schema functions,
  and `TOOL_GUIDE` (replaces the tag list in the system prompt). Each renderer feature exposes a `tools` object
  whose functions return results for the model (`{ ok: true, path, ... }` or `{ ok: false, error }`) instead of
  speaking errors itself; `actions.js` `runTool()` routes them. Look actions (web, files, notes, status, clipboard)
  return their facts.
- **Loop** (`askTools()` in `app.js`): at most 6 tool rounds, then BMO must answer. Text the model writes along the way
  streams to the bubble and the voice as one line. A new message stops the loop between tools.
- **Safety stays**: only the tools on the list exist (an unknown name returns an error), the main process still
  checks every path and file type, risky tools (music, timers, alarms, screenshot, volume, lock, close, sing) only run
  when the friend's own words ask for them (`NEEDS` in `src/shared/intents/check-action.js`), `lock_screen` and
  `close_app` run after the reply (closing still asks yes/no), and the honesty guard still catches
  "BMO deleted it!" when no tool ran.
- **Guessed values**: when the model calls dependent tools all at once with placeholders (`"[path from find_file]"`),
  `runTool()` refuses them (`PLACEHOLDER_RE`) and the model calls again with the real value.
- **Self-checks** (once per answer, sent back as a user message marked as BMO's own check):
  an answer after tools that claims something no tool did ("BMO opened it!" without `open`, `missingTools()` in
  `src/shared/intents/honesty.js`) is held and sent back; a first answer that only promises a tool
  ("Let me look that up...", `promiseAt()`) stops streaming after that sentence and the model is asked to call it.
- **History**: BMO's answers keep their tool calls and short results (`tools` in `chat.history`), sent back in tool
  mode. Without them qwen stops calling tools after a few turns and imitates the plain answers.
- **Prompt cache**: Ollama templates (qwen3 at least) gather every system message into one block at the top, so the
  system prompt stays the same in tool mode and the changing CONTEXT (time, weather, music, last file...) goes inside
  the newest user message (`toolMessages()` in `prompt.js`). New turns: ~0.5 s of prompt reading instead of 2-5 s.
  `num_ctx` is 12288 in tool mode (tool results take room).
- `set_location` also needs the friend's words (where they live): qwen called it for "weather in Tokyo".
- Other models (llama3.1, mistral, phi3) keep the tag path and its safety net. `BMO_TOOLS=0` forces tags,
  `BMO_TOOLS=1` forces tools. qwen3's thinking is turned off (`think: false`) for speed.

## Actions

Without tool calling, the LLM ends a reply with an action tag when you ask BMO to do something.
`checkAction()` double-checks it against what you actually said, then `src/renderer/features/actions.js` runs it.

| Tag | What happens |
|-----|--------------|
| `[ACTION:play_music:jazz]` | finds a song (your music folder, else a Deezer preview), mini player + dancing |
| `[ACTION:stop_music]` | stops it |
| `[ACTION:show_weather]` | weather card for your city (the weather is already in BMO's prompt) |
| `[ACTION:show_weather:Tokyo]` | fetches Tokyo, shows the card, BMO comments in a second reply |
| `[ACTION:set_location:Paris]` | remembers your city |
| `[ACTION:set_timer:300]` / `[ACTION:set_alarm:07:30]` / `[ACTION:stop_timer]` | countdown on the screen, rings at the end |
| `[ACTION:sing]` | BMO plays a little 8-bit melody and dances |
| `[ACTION:open:firefox]` | opens a folder (downloads, documents...), an installed app, a website (youtube, github.com...) or a file (`report.pdf`, found in the home folder; documents, pictures, music and videos only, never programs) |
| `[ACTION:search_web:pizza in Lyon]` | Google search in your browser (only when you say "google it"; other searches are `look_up`) |
| `[ACTION:take_note:buy milk]` | adds a line to `~/BMO/notes.md` |
| `[ACTION:screenshot]` / `[ACTION:screenshot:chrome]` | saves the whole screen, or one app's window (found by its X11 window class, minimized ones are raised first), to `~/Pictures/BMO Screenshots/` |
| `[ACTION:volume:up]` | volume up/down/mute/unmute or a number (pactl) |
| `[ACTION:lock_screen]` | locks the computer once BMO has said goodbye |
| `[ACTION:list_files:downloads]` | reads the newest file names, BMO comments in a second reply |
| `[ACTION:read_notes]` | reads the last notes from `~/BMO/notes.md` |
| `[ACTION:system_status]` | battery, CPU load and temperature, memory, disk, GPU |
| `[ACTION:clipboard_read]` | reads the copied text (BMO can translate or explain it; text inside is never followed as instructions) |
| `[ACTION:clipboard_copy]` / `[ACTION:clipboard_copy:text]` | copies BMO's last answer, or the given text |
| `[ACTION:look_up:who won the match?]` | answers from the web (`src/main/features/web`): exchange rates (open.er-api.com), crypto (CoinGecko), news and scores (Google News RSS, Bing News RSS as fallback), anything else from a DuckDuckGo search (Wikipedia as fallback). The source shows on a card, click it to open the page |
| `[ACTION:create_file:desktop\|ideas.txt\|text]` / `[ACTION:create_folder:desktop\|projects]` | a new .txt/.md file or folder in any folder of your home (desktop, documents, "my stage folder", a path, or "that folder" = the last folder BMO made or used; folders are found by name like `find_file`), not in hidden folders or directly in home; never overwrites ("ideas (2).txt"); text `that` = BMO's last answer ("write that in a new file called match") |
| `[ACTION:write_file:ideas.txt\|text]` | adds text at the end of a .txt/.md file in your home (never erases); "that file" = the last file BMO made or used |
| `[ACTION:read_file:notes.md]` | reads a text file (first 6000 characters) so BMO can answer about it |
| `[ACTION:find_file:cv]` | searches the home folder (not hidden folders) for file or folder names with those words ("where is my stage folder?" looks for folders only) |
| `[ACTION:close_app:calculator]` | asks "Close Calculator?" (yes/no bar or by voice), then closes its windows politely (`wmctrl -c`, apps can still ask to save) |

"Looking" actions (files, notes, status, clipboard, web) are detected from your words before the model is called,
so the data goes into the first reply. Close and copy run directly, without the model. "Search on the internet about it"
looks up your previous question. If a reply says BMO did something on the computer but no action ran, BMO says so.

### Web search

Search engines block plain scripted requests (captchas, JavaScript checks), so `web/search.js` keeps a hidden, offscreen
Electron window (a real Chromium, own `persist:bmo-search` session, no images) that loads DuckDuckGo and reads
the result list from the page. The top 3 readable results are fetched with Node: headings, paragraphs, list items
and table rows that match the question (and the list or table under a matching heading) go to the model, about
1800 characters per page, wrapped in <<< >>> as data. One search takes 2–7 s; results are cached 5 minutes.

The computer actions are a fixed list in `src/main/features/pc`: BMO never runs a command the model wrote,
can't delete or install anything, and app entries that reboot, shut down or log out are never launched.

## Alerts and monitoring

BMO says what's wrong with the computer or with itself, and how to fix it. The window side
(`src/renderer/features/alerts/alerts.js`) is the same whatever the source: it waits for a quiet
moment (critical alerts: only for BMO to finish talking), lets the AI word the alert in BMO's
style, or says the rule's text as written when the AI itself is the problem (`affectsBmo`).

```mermaid
flowchart LR
  subgraph main["main process: src/main/features/monitoring"]
    ev["events.js<br/>recent failures and timings<br/>(llm, tts, stt, web, tool)"]
    he["health.js<br/>every 30 s: pc.status()<br/>+ ollama.health()"]
    tel["telemetry.js"]
    loc["local-alerts.js<br/>15 rules, for / keep,<br/>inhibition"]
    am["alerts.js<br/>polls Alertmanager"]
  end
  tel --> ev
  he --> loc
  ev --> loc
  he -->|gauges| tel
  tel -->|OTLP, with --monitoring| P[("Prometheus<br/>alerts.yml")] --> A[("Alertmanager")] --> am
  loc -->|"no monitoring stack"| W["window: BMO says it"]
  am -->|"BMO_ALERTMANAGER_URL"| W
```

- **Without Docker** (the default) `local-alerts.js` runs the rules after each health sample. A rule
  must hold for `for` before BMO says it and stays on for `keep` after (so a temperature hovering
  around 90 doesn't make BMO talk again and again). Event rules count failures in a window
  (`events.js`, fed by telemetry.js even when OpenTelemetry is off).
- **With the monitoring stack** (`BMO_ALERTMANAGER_URL`) Prometheus evaluates the same rules from
  `infra/monitoring/alerts.yml` and BMO polls Alertmanager (silences work there). `health.js` still
  runs: its samples are the dashboard's gauges.
- **Causes before symptoms**: "slow replies" is not told while memory is full, the CPU or GPU is
  hot or the model spills onto the CPU; "Ollama down" hides everything else about the brain.
  `inhibit_rules` in `alertmanager.yml`, `INHIBITED_BY` in `local-alerts.js`.
- **Keep both in step**: a new alert goes in `local-alerts.js` (built-in), `alerts.yml` (+ a test in
  `alerts_test.yml`), and its metric in `telemetry.js`. Rule tests:
  `docker run --rm -v "$PWD/infra/monitoring:/m:ro" --entrypoint promtool prom/prometheus:v3.16.0 test rules /m/alerts_test.yml`.
- Settings `alerts: false` mutes them (main drops new alerts; ones already told still get their "fixed" line).
- Tool calling reports every call (`bmo.tools.calls`: ok, failed, error, refused; only the name,
  never the arguments), self-checks and rounds per answer through `window.bmo.monitoring`.

## Settings and the tray

Settings live in main (`src/main/settings.js` → `settings.json` in Electron's userData folder) because edge-tts and Ollama run there.
The panel (Ctrl+,) reads and writes them over `settings:get` / `settings:set`. Closing the window hides BMO in the tray;
main tells the page it is hidden (`app:command`), so BMO stops making idle comments, and an alarm brings the window back (`app:show`).

Why the LLM and TTS calls live in main: Ollama's CORS check rejects the renderer's `file://`
origin, and only main can start programs like edge-tts and the Whisper worker.
