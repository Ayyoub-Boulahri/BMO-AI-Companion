# Architecture

BMO is an Electron app with two processes. The **renderer** draws the face and runs the chat UI.
The **main** process talks to the outside world (Ollama, edge-tts, Whisper). They only meet through the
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
    app --> chat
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
  end

  R <-->|IPC| bridge <-->|IPC| M
  ollama <-->|HTTP stream| O[("Ollama<br/>llama3.1:8b")]
  tts -->|spawns| E[["edge-tts CLI<br/>(internet)"]]
  stt <-->|stdin/stdout| W[["stt_server.py<br/>faster-whisper small.en"]]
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
  A->>A: face = thinking
  A->>M: llm:chat(system prompt + last 12 messages)
  M->>O: POST /api/chat (stream)
  O-->>M: tokens
  M-->>A: llm:delta
  A->>A: parse [EMOTION:x] → face changes
  A->>M: tts:speak(opening sentences)
  A->>M: tts:speak(rest of reply)
  M->>T: synthesize
  T-->>A: mp3 bytes
  A->>U: voice plays, mouth follows loudness, bubble types along
  Note over A: [ACTION:x] tag → module (Phase 4)
```

Why the LLM and TTS calls live in main: Ollama's CORS check rejects the renderer's `file://`
origin, and only main can start programs like edge-tts and the Whisper worker.
