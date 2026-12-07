"""BMO's ears: a long-running speech-to-text worker (faster-whisper), driven by main.

Protocol (stdin/stdout, one request at a time):
  request : a JSON line {"id": n, "bytes": N} followed by N bytes of mono 16 kHz float32 PCM
  replies : {"ready": true, "model": name} once the model is loaded
            {"id": n, "text": "..."}  or  {"id": n, "error": "..."}
            {"fatal": "..."} if the model can't be loaded (the process then exits)
"""
import json
import os
import sys


def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def main():
    name = os.environ.get("BMO_STT_MODEL", "small.en")
    try:
        import numpy as np
        from faster_whisper import WhisperModel

        threads = max(1, min(8, (os.cpu_count() or 4) // 2))
        model = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=threads)
        # Warm up so the first real request is fast.
        model.transcribe(np.zeros(16000, dtype=np.float32), language="en", beam_size=1)
    except Exception as e:  # missing package, download failure...
        send({"fatal": f"{type(e).__name__}: {e}"})
        return

    send({"ready": True, "model": name})
    stdin = sys.stdin.buffer
    while True:
        line = stdin.readline()
        if not line:
            return  # main closed the pipe
        try:
            req = json.loads(line)
            pcm = np.frombuffer(stdin.read(req["bytes"]), dtype=np.float32)
        except Exception as e:
            send({"fatal": f"bad request: {e}"})
            return
        try:
            segments, _ = model.transcribe(
                pcm,
                language="en",
                beam_size=1,
                vad_filter=True,  # drops silence, avoids "Thank you." hallucinations
                condition_on_previous_text=False,
                initial_prompt="Hey BMO.",  # so it spells the name BMO
            )
            text = " ".join(s.text.strip() for s in segments).strip()
            send({"id": req["id"], "text": text})
        except Exception as e:
            send({"id": req["id"], "error": f"{type(e).__name__}: {e}"})


if __name__ == "__main__":
    main()
