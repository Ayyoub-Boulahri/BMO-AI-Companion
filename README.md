# BMO Companion

A little desktop friend inspired by BMO. It has an animated face and talks through a local LLM running on [Ollama](https://ollama.com).

<p align="center"><img src="docs/bmo.png" alt="BMO" width="300"></p>

## Run

### With Docker (easiest)

Needs [Docker](https://docs.docker.com/get-docker/) and [Node.js](https://nodejs.org) 20+. Ollama, the AI model and the voice tools run in containers. The BMO window runs on your computer, so it can still open apps, change the volume and so on.

```bash
infra/docker/install.sh           # Linux (once): add --model llama3.2:3b for a smaller model, --no-voice to skip voice
infra\docker\install.cmd         # Windows (once): or double-click it
```

**GPU.** With an NVIDIA graphics card, the AI model runs on it (several times faster than on the CPU). On Linux, Docker needs the NVIDIA Container Toolkit for that: the installer offers to install it (Debian/Ubuntu, asks for your password) and checks that the model really runs on the GPU. On Windows, Docker Desktop (WSL 2) supports it out of the box with a recent NVIDIA driver. Use `--no-gpu` (`-NoGpu`) to stay on the CPU. `infra/docker/bmo.sh status` shows whether the model is on the GPU or the CPU. If Ollama is already installed on your computer, stop it first (`sudo systemctl stop ollama`): both use port 11434.

The install creates **BMO** and **Stop BMO** shortcuts on your desktop and in the app menu (Start menu on Windows). From a terminal, use `infra/docker/bmo.sh start|stop|status|logs` (on Windows, `docker\bmo.ps1`). Quitting BMO from the tray also stops the containers. On Ubuntu 23.10 and newer, the installer asks for your password once, to set up Electron's sandbox (BMO can't start without it). `infra/docker/bmo.sh uninstall` removes the shortcuts and containers (add `--purge` to also delete the downloaded models).

**Monitoring (optional).** Install with `--monitoring` (`-Monitoring` on Windows), or start once with `infra/docker/bmo.sh start --monitoring`. This adds Grafana, Prometheus, Alertmanager, Loki and an OpenTelemetry Collector (~1.5 GB of disk, ~400 MB of RAM). The **BMO** dashboard at http://localhost:3030 shows how fast BMO answers (time to first word, tokens per second, model loading), voice timings and failures, the PC actions it ran, its logs, and the computer's disk, memory, CPU, battery and temperature, including each container's share. Open it with `infra/docker/bmo.sh dashboard` or right-click BMO > Open dashboard. BMO only sends timings, counts and errors, never what you say. Without monitoring, nothing is collected.

**BMO tells you when something is wrong.** With monitoring on, BMO says alerts out loud: what's wrong and how to fix it, then says so again once it's fixed. It warns about less than 3 GB of free disk, memory over 90%, battery under 15% and not charging, the CPU over 90 °C, slow or failing replies, and failing voice. Critical alerts (disk, battery, failing replies) bring BMO out of the tray. Other alerts wait until BMO is visible and not busy. To stop hearing about something for a while, silence it at http://localhost:9093 or in Grafana > Alerting > Silences. The alert rules, including what BMO says, are in `infra/monitoring/alerts.yml`. Try it with `infra/docker/bmo.sh test-alert`.

### Manually

```bash
ollama pull llama3.1:8b   # needs Ollama installed
pip install edge-tts faster-whisper   # voice + push-to-talk (optional)
npm install
npm start
```

Type to chat, hold **Space** (or the mic button) to talk, or click the screen to poke BMO. Ask BMO to play music, check the weather, set a timer or an alarm, or sing. BMO can also open apps, folders and websites, search the web, take notes (`~/BMO/notes.md`), take screenshots (of the whole screen or of one window, like "screenshot of Chrome"), change the volume, lock the screen, tell you what's new in your Downloads, read your notes back, check the battery and how the computer is doing, read or copy the clipboard ("translate what I copied", "copy that") and close an app (it asks first). It works with files too: create files and folders anywhere in your home folder ("create a file called ideas on my desktop", "make a folder called images inside the AU folder", "create notes.md in my stage folder", "inside that folder, create au.txt"), save BMO's answer in a new file ("write that in a new file called match"), add text to a file ("write hello in that file"; it never erases), read a text file ("what's in notes.md?"), find a file or folder anywhere in your home folder ("where is my CV?", "where is my stage folder?") and open it. BMO answers real questions like an assistant (explanations, steps, code help), and searches the internet when it needs to: it reads the top results of a DuckDuckGo search in a hidden window and answers in its own words, e.g. "top 10 programming languages now", "how do I install CUDA on Ubuntu", "what's the dollar rate?", "did Real Madrid win yesterday?" (no API key needed). "Google X" opens your browser instead. It only does those fixed things: no commands, no deleting, renaming or moving files, and writing only in .txt/.md files inside your home folder (never hidden folders). Music comes from `~/Music` (or `BMO_MUSIC_DIR`) when it has a match, otherwise from Deezer 30s previews. **Ctrl+M** turns BMO's voice on/off (needs [edge-tts](https://github.com/rany2/edge-tts) and internet), **Ctrl+B** turns the 8-bit beeps on/off, **Ctrl+H** opens the chat log, **Ctrl+,** opens the settings (your name, city, model, voice and speed) and **Ctrl+E** shows the face states. Closing the window keeps BMO in the system tray. Try saying "BMO chop!", "Who is Football?" or "detective mode".

How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
