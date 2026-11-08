# BMO Companion

A BMO-inspired desktop companion with an animated face, powered by a local LLM through [Ollama](https://ollama.com). See `plan.md` for the full design.

```bash
# one-time: install Ollama and a model
curl -fsSL https://ollama.com/install.sh | sh
ollama pull llama3.1:8b

npm install
npm start
```

- Type to BMO, or click the screen to poke it.
- **Ctrl+H**: chat log. **Ctrl+E**: face-state debug bar.
- `BMO_MODEL=phi3:mini npm start` picks a specific model; `OLLAMA_HOST` changes the server address.
