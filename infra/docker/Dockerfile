# BMO's voice tools: faster-whisper (speech-to-text) and edge-tts (text-to-speech).
# The container just idles; the app runs the tools in it with `docker exec`
# (see src/main/features/voice/stt.js and tts.js). That folder is mounted at /app by docker-compose.yml.
FROM python:3.12-slim

# PyAV 19 dropped an argument faster-whisper uses, hence av<19.
# edge-tts is left unpinned on purpose: it talks to a Microsoft service that changes, and old
# versions start failing (HTTP 403). Rebuild to update it: docker compose build --no-cache voice
RUN pip install --no-cache-dir faster-whisper==1.2.1 "av<19" edge-tts

# Run as a normal user. The Whisper model is downloaded to ~/.cache (a named volume),
# so it survives rebuilds and is only downloaded once.
RUN useradd --create-home bmo && mkdir -p /home/bmo/.cache && chown bmo:bmo /home/bmo/.cache
USER bmo
WORKDIR /app

CMD ["sleep", "infinity"]
