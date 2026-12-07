class AudioCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._silenceFrames = 0;
    this._speechDetected = false;
    this._silenceThreshold = 0.01;
    this._silenceFramesRequired = Math.round(sampleRate * 0.8);
    this._notifiedSilence = false;
  }

  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const channelData = input[0];

      let rms = 0;
      for (let i = 0; i < channelData.length; i++) {
        rms += channelData[i] * channelData[i];
      }
      rms = Math.sqrt(rms / channelData.length);

      const int16 = new Int16Array(channelData.length);
      for (let i = 0; i < channelData.length; i++) {
        const s = Math.max(-1, Math.min(1, channelData[i]));
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage({ type: "pcm", pcm: int16.buffer }, [int16.buffer]);

      if (rms > this._silenceThreshold) {
        this._silenceFrames = 0;
        this._speechDetected = true;
        this._notifiedSilence = false;
      } else if (this._speechDetected) {
        this._silenceFrames += channelData.length;
        if (this._silenceFrames >= this._silenceFramesRequired && !this._notifiedSilence) {
          this._notifiedSilence = true;
          this._speechDetected = false;
          this._silenceFrames = 0;
          this.port.postMessage({ type: "silence" });
        }
      }
    }
    return true;
  }
}
registerProcessor("audio-capture-processor", AudioCaptureProcessor);
