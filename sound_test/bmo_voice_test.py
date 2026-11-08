"""
BMO Voice Test — realistic child-like TTS

Run:
  pip install --upgrade edge-tts
  python bmo_voice_test.py

If edge-tts still fails (Microsoft blocks tokens sometimes),
try option 2 below (piper-tts).
"""
import asyncio
import sys

TEXT = "Hello! BMO is so happy to see you! Do you want to play video games with BMO?"

VOICES = [
    ("en-GB-MaisieNeural", "bmo_maisie.mp3"),
    ("en-US-AnaNeural", "bmo_ana.mp3"),
    ("en-AU-FreyaNeural", "bmo_freya.mp3"),
]


async def try_edge_tts():
    import edge_tts
    for voice, filename in VOICES:
        print(f"  Generating {filename} ({voice})...")
        comm = edge_tts.Communicate(TEXT, voice, rate="+10%", pitch="+15Hz")
        await comm.save(filename)
        print(f"  ✓ {filename}")
    print("\nDone! Listen to bmo_maisie.mp3 first — it's the most BMO-like.")


def try_piper():
    """Fallback: piper-tts (fully offline, neural quality)

    Install once:
      pip install piper-tts

    It auto-downloads the voice model on first run (~30MB).
    """
    import subprocess
    print("  Using piper-tts (offline neural voice)...")
    # Use a bright English female voice
    cmd = [
        sys.executable, "-m", "piper",
        "--model", "en_GB-jenny_dioco-medium",
        "--output_file", "bmo_piper.wav",
    ]
    proc = subprocess.run(cmd, input=TEXT, text=True, capture_output=True)
    if proc.returncode == 0:
        print("  ✓ Saved bmo_piper.wav")
    else:
        print(f"  Error: {proc.stderr}")


async def main():
    print("Attempt 1: edge-tts (best quality, needs internet)...")
    try:
        await try_edge_tts()
        return
    except Exception as e:
        print(f"  ✗ edge-tts failed: {e}\n")

    print("Attempt 2: piper-tts (offline neural voice)...")
    print("  Installing: pip install piper-tts")
    try:
        import subprocess
        subprocess.run(
            [sys.executable, "-m", "pip", "install", "piper-tts"],
            check=True, capture_output=True,
        )
        try_piper()
    except Exception as e:
        print(f"  ✗ piper also failed: {e}")
        print("\n--- Manual alternative ---")
        print("Go to https://tts.cloud.google.com and type the text.")
        print("Pick 'en-GB' → voice 'en-GB-Neural2-A' for a bright child-like voice.")
        print("You can preview for free right in the browser.")


asyncio.run(main())
