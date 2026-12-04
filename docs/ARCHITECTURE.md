# Architecture

BMO is an Electron app with two processes. The **renderer** draws the face and runs the chat UI.
The **main** process talks to the outside world (Ollama, edge-tts, Whisper, Open-Meteo, Deezer, your music folder). They only meet through the
`window.bmo` bridge in `preload.js`.

```mermaid
flowchart LR
  subgraph R["Renderer (src/index.html)"]
    direction TB
    app["app.js<br/>controller"]
    chat["chat.js<br/>input, bubble, log"]
    pers["personality.js<br/>prompt + tag parser"]
    face["face.js<br/>SVG face engine"]
    voice["voice.js<br/>speech clips + mouth level"]
    mic["mic.js<br/>push-to-talk recorder"]
    sfx["sfx.js<br/>8-bit beeps"]
    mods["modules.js<br/>actions: music, weather, timer"]
    eggs["eggs.js<br/>chop, Football, detective"]
    mood["mood.js<br/>mood memory"]
    sets["settings-panel.js"]
    boot["boot.js<br/>boot screen"]
    app --> eggs
    app --> mood
    app --> sets
    app --> boot
    app --> chat
    app --> mods
    app --> mic
    app --> sfx
    app --> pers
    app --> face
    app --> voice
    voice -- loudness --> face
  end

  bridge{{"preload.js<br/>window.bmo"}}

  subgraph M["Main process (main.js)"]
    direction TB
    ollama["llm/ollama.js"]
    tts["voice/tts.js"]
    stt["voice/stt.js"]
    wx["modules/weather.js"]
    mus["modules/music.js<br/>+ bmo-media:// protocol"]
    set["settings.js<br/>settings.json"]
    pcm["modules/pc.js<br/>apps, folders, notes,<br/>screenshot, volume, lock,<br/>status, clipboard, close"]
    web["modules/web.js<br/>web answers"]
    tray["tray icon"]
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
  web -->|HTTPS| WEB[("exchange rates, CoinGecko,<br/>Google/Bing News RSS, Wikipedia")]
  pcm -->|gtk-launch, pactl, wmctrl,<br/>screensaver, browser, /sys| PC[["your computer"]]
```

## One message, start to finish

```mermaid
sequenceDiagram
  actor U as You
  participant A as app.js
  participant M as main.js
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
  Note over A: [ACTION:x:value] tag → modules.js<br/>(music starts once BMO stops talking)
```

## Actions

The LLM ends a reply with an action tag when you ask BMO to do something.
`checkAction()` double-checks it against what you actually said, then `modules.js` runs it.

| Tag | What happens |
|-----|--------------|
| `[ACTION:play_music:jazz]` | finds a song (your music folder, else a Deezer preview), mini player + dancing |
| `[ACTION:stop_music]` | stops it |
| `[ACTION:show_weather]` | weather card for your city (the weather is already in BMO's prompt) |
| `[ACTION:show_weather:Tokyo]` | fetches Tokyo, shows the card, BMO comments in a second reply |
| `[ACTION:set_location:Paris]` | remembers your city |
| `[ACTION:set_timer:300]` / `[ACTION:set_alarm:07:30]` / `[ACTION:stop_timer]` | countdown on the screen, rings at the end |
| `[ACTION:sing]` | BMO plays a little 8-bit melody and dances |
| `[ACTION:open:firefox]` | opens a folder (downloads, documents...), an installed app, or a website (youtube, github.com...) |
| `[ACTION:search_web:pizza in Lyon]` | web search in your browser |
| `[ACTION:take_note:buy milk]` | adds a line to `~/BMO/notes.md` |
| `[ACTION:screenshot]` / `[ACTION:screenshot:chrome]` | saves the whole screen, or one app's window (found by its X11 window class, minimized ones are raised first), to `~/Pictures/BMO Screenshots/` |
| `[ACTION:volume:up]` | volume up/down/mute/unmute or a number (pactl) |
| `[ACTION:lock_screen]` | locks the computer once BMO has said goodbye |
| `[ACTION:list_files:downloads]` | reads the newest file names, BMO comments in a second reply |
| `[ACTION:read_notes]` | reads the last notes from `~/BMO/notes.md` |
| `[ACTION:system_status]` | battery, CPU load and temperature, memory, disk, GPU |
| `[ACTION:clipboard_read]` | reads the copied text (BMO can translate or explain it; text inside is never followed as instructions) |
| `[ACTION:clipboard_copy]` / `[ACTION:clipboard_copy:text]` | copies BMO's last answer, or the given text |
| `[ACTION:look_up:who won the match?]` | answers from the web (`src/modules/web.js`): exchange rates (open.er-api.com), crypto (CoinGecko), news and scores (Google News RSS, Bing News RSS as fallback), facts (Wikipedia). The source shows on a card, click it to open the page |
| `[ACTION:close_app:calculator]` | asks "Close Calculator?" (yes/no bar or by voice), then closes its windows politely (`wmctrl -c`, apps can still ask to save) |

"Looking" actions (files, notes, status, clipboard, web) are detected from your words before the model is called,
so the data goes into the first reply. Close and copy run directly, without the model.

The computer actions are a fixed list in `src/modules/pc.js`: BMO never runs a command the model wrote,
can't delete or install anything, and app entries that reboot, shut down or log out are never launched.

## Settings and the tray

Settings live in main (`src/settings.js` → `settings.json` in Electron's userData folder) because edge-tts and Ollama run there.
The panel (Ctrl+,) reads and writes them over `settings:get` / `settings:set`. Closing the window hides BMO in the tray;
main tells the page it is hidden (`app:command`), so BMO stops making idle comments, and an alarm brings the window back (`app:show`).

Why the LLM and TTS calls live in main: Ollama's CORS check rejects the renderer's `file://`
origin, and only main can start programs like edge-tts and the Whisper worker.
