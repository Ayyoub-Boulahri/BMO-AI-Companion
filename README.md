# BMO Companion

A little desktop friend inspired by BMO. It has an animated face and talks through a local LLM running on [Ollama](https://ollama.com).

<p align="center"><img src="docs/bmo.png" alt="BMO" width="300"></p>

## Run

```bash
ollama pull llama3.1:8b   # needs Ollama installed
npm install
npm start
```

Type to chat or click the screen to poke BMO. **Ctrl+M** turns BMO's voice on/off (needs [edge-tts](https://github.com/rany2/edge-tts) and internet), **Ctrl+H** opens the chat log and **Ctrl+E** shows the face states.
