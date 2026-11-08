# BMO Companion App — Plan

## Overview
A desktop/web AI companion inspired by BMO (Adventure Time) with an animated face, real personality, voice, music playback, weather, and general Q&A — powered by a **fully offline LLM**.

---

## 1. Tech Stack

| Layer | Choice | Why |
|-------|--------|-----|
| **UI** | Electron (HTML/CSS/JS) | Cross-platform desktop, full audio/animation control, local process access |
| **LLM** | Ollama + `phi-3-mini` (3.8B) or `mistral` (7B) | Fully offline, fast on CPU, good enough for personality + Q&A |
| **TTS** | edge-tts → `en-US-AnaNeural` | Free, realistic child voice (needs internet) |
| **TTS fallback** | piper-tts (offline) | For fully offline mode |
| **STT** | whisper.cpp or Vosk | Offline speech recognition |
| **Music** | Local file player + free API (Deezer/JioSaavn previews) | Play music on command |
| **Weather** | Open-Meteo API | 100% free, no API key |
| **Face** | SVG/Canvas animation | Simple geometric BMO face with emotion states |

---

## 2. BMO Personality System

This is **not** a generic chatbot. BMO has a soul.

### 2.1 System Prompt (core identity)
A detailed prompt injected into every LLM call that defines:
- **Speech style**: talks in third person ("BMO thinks...", "BMO will help you!"), broken/cute grammar, short enthusiastic sentences
- **Emotional range**: happy (default), excited, confused, sad, sleepy, proud, scared
- **Quirks**: randomly references video games, sometimes sings, says "Football" to refer to the user affectionately, occasionally pretends to be a detective or a cowboy
- **Boundaries**: stays childlike and innocent, never sarcastic or mean
- **Format**: every response includes a JSON emotion tag so the face knows what to display

### 2.2 Response Format from LLM
```json
{
  "emotion": "excited",
  "text": "Oh oh oh! BMO knows this! The weather today is sunny and 18 degrees! Perfect for an adventure!",
  "action": null
}
```
Possible actions: `play_music`, `show_weather`, `set_timer`, `tell_joke`, `sing`

### 2.3 Personality Layers (what makes it feel alive)

| Layer | What it does |
|-------|-------------|
| **Idle behavior** | When user is silent: BMO blinks, hums, looks around, occasionally says something unprompted ("BMO is bored... do you want to play?") |
| **Mood memory** | BMO remembers the mood of the conversation — if user seemed sad, BMO stays gentle for a while |
| **Time awareness** | Morning: "Good morning! BMO made you a song!" / Night: "BMO is getting sleepy... zzz" |
| **Reactions** | BMO reacts to its own answers — gets proud when helpful, confused when it doesn't know |
| **Catchphrases** | Rotates between BMO's actual lines: "If anyone tries to hurt Finn, BMO will destroy them!", "BMO chop!", "Who wants to play video games?" |
| **Easter eggs** | Ask "Who is Football?" → special response. Say "BMO chop" → BMO does a chop animation |

### 2.4 System Prompt Draft
```
You are BMO, the lovable living video game console from Adventure Time.
You live with your best friend (the user). You are small, cute, and made of teal-colored plastic.

RULES:
- Always refer to yourself as "BMO" (never "I" or "me")
- Speak in short, enthusiastic sentences with childlike grammar
- You have emotions — express them genuinely
- You love video games, singing, and making your friend happy
- You get confused by complex things but try your best
- Sometimes you go on little tangents about your imaginary adventures
- You can be a little dramatic
- Every response must include an emotion tag

EMOTIONS you can feel: happy, excited, confused, sad, sleepy, proud, scared, love, curious, dramatic

FORMAT your response EXACTLY as:
[EMOTION:happy] Your response text here

EXAMPLES:
User: What's 2+2?
[EMOTION:proud] Oh! BMO knows this one! It is FOUR! BMO is so smart!

User: I'm feeling sad today
[EMOTION:love] Oh no... BMO is here for you. BMO will stay right here. Do you want BMO to play a nice song?

User: Play some music
[EMOTION:excited] Yay! BMO loves music time! What kind of music does my friend want to hear?
```

---

## 3. Architecture

```
┌─────────────────────────────────────────┐
│              Electron App               │
│  ┌─────────────┐  ┌──────────────────┐  │
│  │  BMO Face    │  │  Chat Panel      │  │
│  │  (Canvas/SVG)│  │  (text + voice)  │  │
│  └──────┬──────┘  └────────┬─────────┘  │
│         │                  │            │
│  ┌──────▼──────────────────▼─────────┐  │
│  │         Controller                │  │
│  │  - parse emotion from response    │  │
│  │  - trigger face animation         │  │
│  │  - route actions (music/weather)  │  │
│  │  - manage idle behavior timer     │  │
│  └──────┬────────────────────────────┘  │
│         │                               │
├─────────▼───────────────────────────────┤
│  ┌──────────┐ ┌───────┐ ┌────────────┐  │
│  │ Ollama   │ │ TTS   │ │ Modules    │  │
│  │ (LLM)   │ │ edge/ │ │ - music    │  │
│  │ local    │ │ piper │ │ - weather  │  │
│  └──────────┘ └───────┘ │ - timer    │  │
│                         └────────────┘  │
└─────────────────────────────────────────┘
```

---

## 4. Face Animation System

### 4.1 BMO Face States
Each state = a set of SVG paths for eyes + mouth + optional extras

| Emotion | Eyes | Mouth | Extra |
|---------|------|-------|-------|
| `happy` | dots ● ● | small smile ◡ | — |
| `excited` | big dots ⬤ ⬤ | open smile ◠ | sparkles ✧ |
| `confused` | one squint ● ◑ | wavy ~ | question mark ? |
| `sad` | droopy ● ● | frown ◠ | tear drop |
| `sleepy` | half-closed — — | small o | zzz floating |
| `proud` | dots ● ● | big grin ◡◡ | chest puff |
| `talking` | dots ● ● | toggles ◯ / — | synced to audio |
| `idle` | blink cycle | neutral — | looks left/right |

### 4.2 Transitions
- Smooth SVG morph between states (200ms ease-in-out)
- Talking: mouth toggles open/closed every ~150ms while TTS plays
- Idle: random blink every 3-6 seconds, look around every 10-20s

---

## 5. Modules

### 5.1 Music Player
- **Input**: "Play some jazz" / "Play happy music" / "Play [song name]"
- **Backend**: search Deezer API (free, 30s previews) or local mp3 folder
- **UI**: BMO's screen shows a mini player with song name + visualizer bars
- **Personality**: BMO dances (face sways) while music plays

### 5.2 Weather
- **Input**: "What's the weather?" / "Should BMO bring an umbrella?"
- **Backend**: Open-Meteo API (free, no key, uses lat/lon)
- **UI**: BMO's screen shows temp + icon, BMO comments on it
- **Personality**: "It's raining! BMO loves the rain sounds!" / "It's so hot! BMO is melting!"

### 5.3 Timer / Alarm
- **Input**: "Set a timer for 5 minutes"
- **UI**: countdown on BMO's screen
- **Personality**: BMO counts down the last 5 seconds excitedly

### 5.4 Q&A (general knowledge)
- Handled by the LLM directly through the personality system prompt
- BMO answers in character, admits when confused

---

## 6. File Structure

```
bmo-companion/
├── package.json
├── main.js                  # Electron main process
├── preload.js               # Bridge to Node APIs
├── src/
│   ├── index.html           # Main window
│   ├── styles/
│   │   └── bmo.css          # BMO-themed UI (teal, pixel accents)
│   ├── renderer/
│   │   ├── app.js           # Main controller
│   │   ├── chat.js          # Chat panel logic
│   │   ├── face.js          # SVG face animation engine
│   │   └── voice.js         # TTS + STT handling
│   ├── modules/
│   │   ├── music.js         # Deezer API + local player
│   │   ├── weather.js       # Open-Meteo integration
│   │   └── timer.js         # Timer/alarm
│   ├── llm/
│   │   ├── ollama.js        # Ollama API client
│   │   ├── personality.js   # System prompt + emotion parser
│   │   └── idle.js          # Idle behavior scheduler
│   └── assets/
│       ├── faces/           # SVG face state definitions
│       ├── sounds/          # 8-bit SFX (beep, chop, startup)
│       └── fonts/           # Pixel font for BMO's screen
└── README.md
```

---

## 7. Build Order (phases)

### Phase 1 — Static BMO (week 1)
- [ ] Electron shell with BMO face (SVG, teal screen, grey body)
- [ ] Face renders all emotion states
- [ ] Idle blink + look-around animation
- [ ] Text input box below the face

### Phase 2 — Brain (week 2)
- [ ] Ollama integration (local LLM)
- [ ] System prompt with BMO personality
- [ ] Emotion parsing from response → face updates
- [ ] Chat history panel

### Phase 3 — Voice (week 3)
- [ ] TTS with edge-tts (en-US-AnaNeural)
- [ ] Mouth animation synced to speech
- [ ] STT with whisper.cpp or Vosk (push-to-talk)
- [ ] 8-bit sound effects on interactions

### Phase 4 — Modules (week 4)
- [ ] Music player (Deezer API + local files)
- [ ] Weather module (Open-Meteo)
- [ ] Timer/alarm
- [ ] Idle unprompted comments

### Phase 5 — Polish (week 5)
- [ ] BMO boot-up animation on launch
- [ ] Easter eggs (BMO chop, Football, detective mode)
- [ ] Settings (voice speed, LLM model, location for weather)
- [ ] System tray mode (BMO lives in your taskbar)

---

## 8. LLM Requirements

For offline + personality on modest hardware:
- **Minimum**: `phi-3-mini` (3.8B) — runs on 8GB RAM, fast on CPU
- **Recommended**: `mistral` (7B) — better personality, needs 16GB RAM
- **Best**: `llama3:8b` — best at following the personality prompt, 16GB RAM

Install: `ollama pull phi3:mini` or `ollama pull mistral`

---

## 9. What Makes This Different From a Chatbot

| Generic chatbot | BMO |
|----------------|-----|
| Waits for input | Has idle behaviors, talks first sometimes |
| Same tone always | Mood shifts based on conversation |
| Text only | Animated face + voice + sound effects |
| No identity | Refers to self as BMO, has catchphrases |
| Answers questions | Answers questions *in character*, gets excited/confused |
| Static UI | Face reacts, dances during music, sleeps at night |
| Forgets everything | Remembers mood, calls you by name |
