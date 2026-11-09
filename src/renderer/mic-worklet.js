// AudioWorklet: forwards the microphone's samples (mono) to the main thread.
class Recorder extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('bmo-recorder', Recorder);
