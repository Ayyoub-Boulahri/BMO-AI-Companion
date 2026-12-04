# BMO Companion

A little desktop friend inspired by BMO. It has an animated face and talks through a local LLM running on [Ollama](https://ollama.com).

<p align="center"><img src="docs/bmo.png" alt="BMO" width="300"></p>

## Run

```bash
ollama pull llama3.1:8b   # needs Ollama installed
pip install edge-tts faster-whisper   # voice + push-to-talk (optional)
npm install
npm start
```

Type to chat, hold **Space** (or the mic button) to talk, or click the screen to poke BMO. Ask BMO to play music, check the weather, set a timer or an alarm, or sing. BMO can also open apps, folders and websites, search the web, take notes (`~/BMO/notes.md`), take screenshots (of the whole screen or of one window, like "screenshot of Chrome"), change the volume, lock the screen and tell you what's new in your Downloads. It only does those fixed things: no commands, no deleting. Music comes from `~/Music` (or `BMO_MUSIC_DIR`) when it has a match, otherwise from Deezer 30s previews. **Ctrl+M** turns BMO's voice on/off (needs [edge-tts](https://github.com/rany2/edge-tts) and internet), **Ctrl+B** turns the 8-bit beeps on/off, **Ctrl+H** opens the chat log, **Ctrl+,** opens the settings (your name, city, model, voice and speed) and **Ctrl+E** shows the face states. Closing the window keeps BMO in the system tray. Try saying "BMO chop!", "Who is Football?" or "detective mode".

How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
