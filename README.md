# BMO Companion

A little desktop friend inspired by BMO. It has an animated face and talks through a local LLM running on [Ollama](https://ollama.com).

<p align="center"><img src="docs/bmo.png" alt="BMO" width="300"></p>

## Run

### With Docker (easiest)

Needs [Docker](https://docs.docker.com/get-docker/) and [Node.js](https://nodejs.org) 20+. Ollama, the AI model and the voice tools run in containers. The BMO window runs on your computer, so it can still open apps, change the volume and so on.

```bash
docker/install.sh                 # Linux (once): add --model llama3.2:3b for a smaller model, --no-voice to skip voice
docker\install.cmd                # Windows (once): or double-click it
```

**GPU.** With an NVIDIA graphics card, the AI model runs on it (several times faster than on the CPU). On Linux, Docker needs the NVIDIA Container Toolkit for that: the installer offers to install it (Debian/Ubuntu, asks for your password) and checks that the model really runs on the GPU. On Windows, Docker Desktop (WSL 2) supports it out of the box with a recent NVIDIA driver. Use `--no-gpu` (`-NoGpu`) to stay on the CPU. `docker/bmo.sh status` shows whether the model is on the GPU or the CPU. If Ollama is already installed on your computer, stop it first (`sudo systemctl stop ollama`): both use port 11434.

The install creates **BMO** and **Stop BMO** shortcuts on your desktop and in the app menu (Start menu on Windows). From a terminal, use `docker/bmo.sh start|stop|status|logs` (on Windows, `docker\bmo.ps1`). Quitting BMO from the tray also stops the containers. On Ubuntu 23.10 and newer, the installer asks for your password once, to set up Electron's sandbox (BMO can't start without it). `docker/bmo.sh uninstall` removes the shortcuts and containers (add `--purge` to also delete the downloaded models).

**Monitoring (optional).** Install with `--monitoring` (`-Monitoring` on Windows), or start once with `docker/bmo.sh start --monitoring`. This adds Grafana, Prometheus, Alertmanager, Loki and an OpenTelemetry Collector (~1.5 GB of disk, ~400 MB of RAM). The **BMO** dashboard at http://localhost:3030 shows how fast BMO answers (time to first word, tokens per second, model loading), voice timings and failures, the PC actions it ran, its logs, and the computer's disk, memory, CPU, battery and temperature, including each container's share. Open it with `docker/bmo.sh dashboard` or right-click BMO > Open dashboard. BMO only sends timings, counts and errors, never what you say. Without monitoring, nothing is collected.

**BMO tells you when something is wrong.** With monitoring on, BMO says alerts out loud: what's wrong and how to fix it, then says so again once it's fixed. It warns about less than 3 GB of free disk, memory over 90%, battery under 15% and not charging, the CPU over 90 °C, slow or failing replies, and failing voice. Critical alerts (disk, battery, failing replies) bring BMO out of the tray. Other alerts wait until BMO is visible and not busy. To stop hearing about something for a while, silence it at http://localhost:9093 or in Grafana > Alerting > Silences. The alert rules, including what BMO says, are in `monitoring/alerts.yml`. Try it with `docker/bmo.sh test-alert`.

### Manually

```bash
ollama pull llama3.1:8b   # needs Ollama installed
pip install edge-tts faster-whisper   # voice + push-to-talk (optional)
npm install
npm start
```

Type to chat, hold **Space** (or the mic button) to talk, or click the screen to poke BMO. Ask BMO to play music, check the weather, set a timer or an alarm, or sing. BMO can also open apps, folders and websites, search the web, take notes (`~/BMO/notes.md`), take screenshots (of the whole screen or of one window, like "screenshot of Chrome"), change the volume, lock the screen, tell you what's new in your Downloads, read your notes back, check the battery and how the computer is doing, read or copy the clipboard ("translate what I copied", "copy that") and close an app (it asks first). BMO can also look things up on the internet and answer out loud: "what's the dollar rate?", "did Real Madrid win yesterday?", "latest news about Nvidia", "look up Marie Curie" (no API key needed). "Search for X" still opens your browser. It only does those fixed things: no commands, no deleting. Music comes from `~/Music` (or `BMO_MUSIC_DIR`) when it has a match, otherwise from Deezer 30s previews. **Ctrl+M** turns BMO's voice on/off (needs [edge-tts](https://github.com/rany2/edge-tts) and internet), **Ctrl+B** turns the 8-bit beeps on/off, **Ctrl+H** opens the chat log, **Ctrl+,** opens the settings (your name, city, model, voice and speed) and **Ctrl+E** shows the face states. Closing the window keeps BMO in the system tray. Try saying "BMO chop!", "Who is Football?" or "detective mode".

How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
