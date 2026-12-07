import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Setup browser globals for Node.js test environment
class MockAudioElement {
  static totalInstances = 0;
  static activePlayingInstances = 0;

  constructor() {
    MockAudioElement.totalInstances++;
    this._src = "";
    this._volume = 1;
    this._currentTime = 0;
    this._duration = 30; // default 30s
    this._isPlaying = false;
    this._listeners = {};
  }

  get src() {
    return this._src;
  }

  set src(val) {
    this._src = val;
    this._trigger("loadedmetadata");
  }

  get volume() {
    return this._volume;
  }

  set volume(val) {
    this._volume = Math.max(0, Math.min(1, val));
  }

  get currentTime() {
    return this._currentTime;
  }

  set currentTime(val) {
    this._currentTime = val;
    this._trigger("timeupdate");
  }

  get duration() {
    return this._duration;
  }

  addEventListener(event, handler) {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(handler);
  }

  removeEventListener(event, handler) {
    if (!this._listeners[event]) return;
    this._listeners[event] = this._listeners[event].filter((h) => h !== handler);
  }

  removeAttribute(attr) {
    if (attr === "src") {
      this._src = "";
    }
  }

  load() {
    // no-op in mock
  }

  async play() {
    if (!this._isPlaying) {
      this._isPlaying = true;
      MockAudioElement.activePlayingInstances++;
    }
    this._trigger("play");
  }

  pause() {
    if (this._isPlaying) {
      this._isPlaying = false;
      MockAudioElement.activePlayingInstances--;
    }
    this._trigger("pause");
  }

  _trigger(event) {
    const list = this._listeners[event] || [];
    for (const h of list) {
      try {
        h({ target: this, type: event });
      } catch (err) {
        console.error(err);
      }
    }
  }
}

globalThis.window = {
  location: { hostname: "localhost", protocol: "http:" },
};
globalThis.Audio = MockAudioElement;
globalThis.URL = {
  createObjectURL: (blob) => `blob:mock-audio-${Math.random().toString(36).substring(2)}`,
  revokeObjectURL: (url) => {},
};
globalThis.atob = (b64) => Buffer.from(b64, "base64").toString("binary");
globalThis.btoa = (bin) => Buffer.from(bin, "binary").toString("base64");

// Mock fetch factory
let fetchDelay = 20;
let fetchShouldFail = false;
globalThis.fetch = async (url, options = {}) => {
  if (fetchShouldFail) {
    throw new Error("Network error");
  }

  const signal = options.signal;
  if (signal?.aborted) {
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    throw err;
  }

  await new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, fetchDelay);
    if (signal) {
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        reject(err);
      });
    }
  });

  const dummyWavBase64 = Buffer.from("RIFF....WAVEfmt ....data....").toString("base64");
  return {
    ok: true,
    status: 200,
    json: async () => ({
      audio_base64: dummyWavBase64,
    }),
  };
};

// Now import the AudioPlaybackManager class or module
// We can dynamically compile or import the module
const managerModule = await import("../src/lib/audio-playback-manager.ts");
const { audioPlaybackManager } = managerModule;

test("INVARIANT: Global Audio Manager enforces MAXIMUM SIMULTANEOUS ACTIVE AUDIO PLAYERS = 1", async (t) => {
  audioPlaybackManager.stop();
  assert.strictEqual(MockAudioElement.activePlayingInstances, 0);

  await audioPlaybackManager.play("Testing invariant", "track-inv-1", "Invariant Track 1");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "PLAYING");

  // Only 1 Audio instance is ever created/reused
  assert.strictEqual(MockAudioElement.totalInstances, 1);

  audioPlaybackManager.stop();
  assert.strictEqual(MockAudioElement.activePlayingInstances, 0);
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "STOPPED");
});

test("TEST A: Play Chief Medical Officer report -> Exactly one audible voice", async () => {
  audioPlaybackManager.stop();

  await audioPlaybackManager.play(
    "CMO consensus verdict for grand rounds",
    "cmo-verdict",
    "Chief Medical Officer Synthesis"
  );

  const state = audioPlaybackManager.getSnapshot();
  assert.strictEqual(state.activePlaybackId, "cmo-verdict");
  assert.strictEqual(state.playbackStatus, "PLAYING");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);
});

test("TEST B: While CMO is playing, start Cardiologist -> CMO stops immediately, Cardiologist starts alone", async () => {
  audioPlaybackManager.stop();

  // Start CMO
  await audioPlaybackManager.play("CMO report", "cmo-verdict", "CMO Synthesis");
  assert.strictEqual(audioPlaybackManager.getSnapshot().activePlaybackId, "cmo-verdict");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);

  // Switch to Cardiologist
  await audioPlaybackManager.play("Cardiologist assessment", "specialist-cardiologist", "Cardiologist");
  const state = audioPlaybackManager.getSnapshot();
  assert.strictEqual(state.activePlaybackId, "specialist-cardiologist");
  assert.strictEqual(state.playbackStatus, "PLAYING");

  // Invariant strictly preserved: exactly 1 playing instance, 0 overlap
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);
});

test("TEST C: Rapidly click Listen five times -> Only one playback instance and no duplicate audio", async () => {
  audioPlaybackManager.stop();
  fetchDelay = 50;

  // Rapidly fire 5 calls to play
  const p1 = audioPlaybackManager.play("Report text", "cmo-verdict", "CMO Synthesis");
  const p2 = audioPlaybackManager.play("Report text", "cmo-verdict", "CMO Synthesis");
  const p3 = audioPlaybackManager.play("Report text", "cmo-verdict", "CMO Synthesis");
  const p4 = audioPlaybackManager.play("Report text", "cmo-verdict", "CMO Synthesis");
  const p5 = audioPlaybackManager.play("Report text", "cmo-verdict", "CMO Synthesis");

  await Promise.all([p1, p2, p3, p4, p5]);

  const state = audioPlaybackManager.getSnapshot();
  assert.strictEqual(state.playbackStatus, "PLAYING");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);
  fetchDelay = 20;
});

test("TEST D: Pause and resume repeatedly -> Preserves position, reuses current audio element", async () => {
  audioPlaybackManager.stop();
  await audioPlaybackManager.play("Pause resume test", "track-d", "Track D");

  const elem = audioPlaybackManager.getSnapshot().activeAudioElement;
  elem.currentTime = 14.5;

  // Pause
  audioPlaybackManager.pause();
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "PAUSED");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 0);

  // Resume
  audioPlaybackManager.resume();
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "PLAYING");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);
  assert.strictEqual(audioPlaybackManager.getSnapshot().currentTime, 14.5);

  // Pause again
  audioPlaybackManager.pause();
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "PAUSED");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 0);

  // Resume again
  audioPlaybackManager.resume();
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "PLAYING");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);

  audioPlaybackManager.stop();
});

test("TEST E: Switch EN to AR while playing -> English stops immediately, Arabic plays alone", async () => {
  audioPlaybackManager.stop();
  audioPlaybackManager.setLanguage("en");

  await audioPlaybackManager.play("English clinical diagnosis", "cmo-verdict", "CMO Synthesis");
  assert.strictEqual(audioPlaybackManager.getSnapshot().language, "en");
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "PLAYING");

  // Switch to Arabic
  audioPlaybackManager.setLanguage("ar");
  // Wait for the reloaded Arabic playback to start
  await new Promise((r) => setTimeout(r, 60));

  const state = audioPlaybackManager.getSnapshot();
  assert.strictEqual(state.language, "ar");
  assert.strictEqual(state.playbackStatus, "PLAYING");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);

  audioPlaybackManager.stop();
});

test("TEST F: Switch between all five specialists -> Only one report plays at a time", async () => {
  audioPlaybackManager.stop();
  const specialists = [
    "ophthalmologist",
    "cardiologist",
    "preventative",
    "retina_specialist",
    "endocrinologist",
  ];

  for (const spec of specialists) {
    await audioPlaybackManager.play(`Assessment by ${spec}`, `specialist-${spec}`, `${spec} Review`);
    assert.strictEqual(audioPlaybackManager.getSnapshot().activePlaybackId, `specialist-${spec}`);
    assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "PLAYING");
    assert.strictEqual(MockAudioElement.activePlayingInstances, 1);
  }

  audioPlaybackManager.stop();
});

test("TEST G: Start two TTS requests concurrently -> Only the most recently selected request plays", async () => {
  audioPlaybackManager.stop();

  // Slow request A
  fetchDelay = 60;
  const pA = audioPlaybackManager.play("Report A", "track-A", "Report A");

  // Slightly later, fast request B
  fetchDelay = 10;
  await new Promise((r) => setTimeout(r, 15));
  const pB = audioPlaybackManager.play("Report B", "track-B", "Report B");

  await Promise.all([pA, pB]);

  const state = audioPlaybackManager.getSnapshot();
  assert.strictEqual(state.activePlaybackId, "track-B");
  assert.strictEqual(state.playbackStatus, "PLAYING");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);

  fetchDelay = 20;
  audioPlaybackManager.stop();
});

test("TEST H: Navigate away during playback -> No orphaned background audio", async () => {
  audioPlaybackManager.stop();
  await audioPlaybackManager.play("Playing before navigation", "cmo-verdict", "CMO Synthesis");
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);

  // Simulate unmount cleanup hook
  audioPlaybackManager.stop();
  assert.strictEqual(MockAudioElement.activePlayingInstances, 0);
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "STOPPED");
  assert.strictEqual(audioPlaybackManager.getSnapshot().activePlaybackId, null);
});

test("TEST I: Long report exceeding 4 minutes (240s) -> Stable playback without duplicate voices", async () => {
  audioPlaybackManager.stop();
  await audioPlaybackManager.play("Long report text", "long-report", "4-Minute Grand Rounds");

  const elem = audioPlaybackManager.getSnapshot().activeAudioElement;
  elem._duration = 270; // 4.5 minutes
  elem._trigger("loadedmetadata");

  // Advance time to 120s
  audioPlaybackManager.seek(120);
  assert.strictEqual(audioPlaybackManager.getSnapshot().currentTime, 120);
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);

  // Advance time to 245s
  audioPlaybackManager.seek(245);
  assert.strictEqual(audioPlaybackManager.getSnapshot().currentTime, 245);
  assert.strictEqual(MockAudioElement.activePlayingInstances, 1);

  audioPlaybackManager.stop();
});

test("TEST J: Verify original generated audio contains mono waveform with single speaker", () => {
  const sampleEn = fs.existsSync(path.resolve("artifacts/tts_samples/sample_en_Aoede.wav"))
    ? path.resolve("artifacts/tts_samples/sample_en_Aoede.wav")
    : path.resolve("artifacts/ml-service/tts_samples/sample_en_Aoede.wav");
  const sampleAr = fs.existsSync(path.resolve("artifacts/tts_samples/sample_ar_Aoede.wav"))
    ? path.resolve("artifacts/tts_samples/sample_ar_Aoede.wav")
    : path.resolve("artifacts/ml-service/tts_samples/sample_ar_Aoede.wav");

  assert.ok(fs.existsSync(sampleEn), "sample_en_Aoede.wav exists");
  assert.ok(fs.existsSync(sampleAr), "sample_ar_Aoede.wav exists");

  // Read WAV headers: NumChannels is at byte offset 22 (2 bytes le), SampleRate at 24 (4 bytes le)
  const bufEn = fs.readFileSync(sampleEn);
  const channelsEn = bufEn.readUInt16LE(22);
  const sampleRateEn = bufEn.readUInt32LE(24);

  const bufAr = fs.readFileSync(sampleAr);
  const channelsAr = bufAr.readUInt16LE(22);
  const sampleRateAr = bufAr.readUInt32LE(24);

  assert.strictEqual(channelsEn, 1, "English sample must be mono (1 channel)");
  assert.strictEqual(sampleRateEn, 24000, "English sample rate must be 24000 Hz");

  assert.strictEqual(channelsAr, 1, "Arabic sample must be mono (1 channel)");
  assert.strictEqual(sampleRateAr, 24000, "Arabic sample rate must be 24000 Hz");
});

test("TEST K: Stop playback / state reset -> Returns cleanly to IDLE", async () => {
  audioPlaybackManager.stop();
  assert.strictEqual(audioPlaybackManager.getSnapshot().playbackStatus, "STOPPED");

  // Fresh state snapshot verification
  const snap = audioPlaybackManager.getSnapshot();
  assert.strictEqual(snap.activePlaybackId, null);
  assert.strictEqual(snap.currentTime, 0);
  assert.strictEqual(snap.duration, 0);
  assert.strictEqual(snap.progress, 0);
  assert.strictEqual(MockAudioElement.activePlayingInstances, 0);
});
