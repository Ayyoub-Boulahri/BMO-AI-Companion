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

Type to chat, hold **Space** (or the mic button) to talk, or click the screen to poke BMO. Ask BMO to play music, check the weather, set a timer or an alarm, or sing. BMO can also open apps, folders and websites, search the web, take notes (`~/BMO/notes.md`), take screenshots (of the whole screen or of one window, like "screenshot of Chrome"), change the volume, lock the screen, tell you what's new in your Downloads, read your notes back, check the battery and how the computer is doing, read or copy the clipboard ("translate what I copied", "copy that") and close an app (it asks first). It works with files too: create files and folders anywhere in your home folder ("create a file called ideas on my desktop", "make a folder called images inside the AU folder", "create notes.md in my stage folder", "inside that folder, create au.txt"), save BMO's answer in a new file ("write that in a new file called match"), add text to a file ("write hello in that file"; it never erases), read a text file ("what's in notes.md?"), find a file or folder anywhere in your home folder ("where is my CV?", "where is my stage folder?") and open it. BMO answers real questions like an assistant (explanations, steps, code help), and searches the internet when it needs to: it reads the top results of a DuckDuckGo search in a hidden window and answers in its own words, e.g. "top 10 programming languages now", "how do I install CUDA on Ubuntu", "what's the dollar rate?", "did Real Madrid win yesterday?" (no API key needed). "Google X" opens your browser instead. It only does those fixed things: no commands, no deleting, renaming or moving files, and writing only in .txt/.md files inside your home folder (never hidden folders). Music comes from `~/Music` (or `BMO_MUSIC_DIR`) when it has a match, otherwise from Deezer 30s previews. **Ctrl+M** turns BMO's voice on/off (needs [edge-tts](https://github.com/rany2/edge-tts) and internet), **Ctrl+B** turns the 8-bit beeps on/off, **Ctrl+H** opens the chat log, **Ctrl+,** opens the settings (your name, city, model, voice and speed) and **Ctrl+E** shows the face states. Closing the window keeps BMO in the system tray. Try saying "BMO chop!", "Who is Football?" or "detective mode".

How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
