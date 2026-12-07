/**
 * CardioVisionAI — Global Audio Playback Manager
 *
 * Invariant: MAXIMUM SIMULTANEOUS ACTIVE AUDIO PLAYERS = 1
 *
 * This singleton controller guarantees that at any instant, exactly one
 * audio element is managed and at most one narration stream is playing.
 *
 * Key protections:
 * 1. Monotonic requestGeneration identifier to reject stale async TTS payloads.
 * 2. In-flight AbortController cancellation for superseded fetch requests.
 * 3. Exclusive ownership: starting track B immediately halts track A.
 * 4. Automatic object URL revocation and HTMLAudioElement recycling.
 * 5. Pause / resume / seek preserve timing on the exact same audio instance.
 * 6. Language switching (EN <-> AR) halts prior speech, invalidates in-flight requests,
 *    and seamlessly loads the requested language voice output.
 */

export function getApiUrl(): string {
  if (
    typeof window !== "undefined" &&
    (["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) ||
      window.location.protocol === "file:")
  ) {
    return "";
  }
  const saved = typeof window !== "undefined" && typeof localStorage !== "undefined"
    ? localStorage.getItem("CARDIO_API_SERVER_URL")
    : null;
  if (saved && (saved.startsWith("http://") || saved.startsWith("https://"))) {
    return saved;
  }
  const envUrl = (import.meta as any).env?.VITE_API_URL;
  if (envUrl && (envUrl.startsWith("http://") || envUrl.startsWith("https://"))) {
    return envUrl;
  }
  return "";
}

export type PlaybackStatus =
  | "IDLE"
  | "LOADING"
  | "PLAYING"
  | "PAUSED"
  | "STOPPED"
  | "ERROR";

export interface AudioPlaybackState {
  activePlaybackId: string | null;
  activeSource: string | null;
  activeAudioElement: HTMLAudioElement | null;
  playbackStatus: PlaybackStatus;
  currentTime: number;
  duration: number;
  volume: number;
  language: "en" | "ar";
  requestGeneration: number;
  currentTrackTitle: string | null;
  voice: string;
  errorMessage: string | null;
  progress: number;
}

export interface PlaybackOptions {
  trackTitle?: string;
  langOverride?: "en" | "ar";
  voiceOverride?: string;
}

class AudioPlaybackManager {
  private state: AudioPlaybackState = {
    activePlaybackId: null,
    activeSource: null,
    activeAudioElement: null,
    playbackStatus: "IDLE",
    currentTime: 0,
    duration: 0,
    volume: 1,
    language: "en",
    requestGeneration: 0,
    currentTrackTitle: null,
    voice: "Siri Voice 4",
    errorMessage: null,
    progress: 0,
  };

  // Enforce invariant: Exactly one HTMLAudioElement managed globally
  private singleAudioElement: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private activeAbortController: AbortController | null = null;
  private listeners: Set<() => void> = new Set();
  private lastPlayArgs: {
    text: string;
    trackId: string;
    trackTitle?: string;
  } | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      this.initAudioElement();
      (window as any).__CARDIO_AUDIO_MANAGER__ = this;
    }
  }

  /**
   * Initializes or returns the single managed HTMLAudioElement.
   */
  private initAudioElement(): HTMLAudioElement {
    if (!this.singleAudioElement) {
      this.singleAudioElement = new Audio();
      this.singleAudioElement.preload = "auto";
      this.singleAudioElement.volume = this.state.volume;

      // Single point of attachment for audio event listeners
      this.singleAudioElement.addEventListener("loadedmetadata", this.handleLoadedMetadata);
      this.singleAudioElement.addEventListener("timeupdate", this.handleTimeUpdate);
      this.singleAudioElement.addEventListener("ended", this.handleEnded);
      this.singleAudioElement.addEventListener("error", this.handleError);
      this.singleAudioElement.addEventListener("play", this.handlePlay);
      this.singleAudioElement.addEventListener("pause", this.handlePause);

      this.state.activeAudioElement = this.singleAudioElement;
    }
    return this.singleAudioElement;
  }

  private handleLoadedMetadata = (): void => {
    if (this.singleAudioElement) {
      this.updateState({
        duration: this.singleAudioElement.duration || 0,
      });
    }
  };

  private handleTimeUpdate = (): void => {
    if (this.singleAudioElement) {
      const cur = this.singleAudioElement.currentTime || 0;
      const dur = this.singleAudioElement.duration || 1;
      const pct = Math.min(100, Math.round((cur / dur) * 100));
      this.updateState({
        currentTime: cur,
        duration: this.singleAudioElement.duration || 0,
        progress: pct,
      });
    }
  };

  private handlePlay = (): void => {
    if (this.state.playbackStatus !== "PLAYING") {
      this.updateState({ playbackStatus: "PLAYING" });
    }
  };

  private handlePause = (): void => {
    // Only transition to PAUSED if currently PLAYING
    if (this.state.playbackStatus === "PLAYING") {
      this.updateState({ playbackStatus: "PAUSED" });
    }
  };

  private handleEnded = (): void => {
    this.stop();
  };

  private handleError = (e: Event): void => {
    // Ignore error if audio src was intentionally reset or stripped
    if (!this.singleAudioElement?.src) return;
    console.error("Audio playback error event:", e);
    this.updateState({
      playbackStatus: "ERROR",
      errorMessage: "Audio playback encountered an error",
    });
  };

  /**
   * Immediately stops any current playback, cancels in-flight fetch requests,
   * revokes active object URLs, and increments the generation token.
   */
  private abortAndResetAudio(fullReset: boolean): void {
    // 1. Cancel in-flight HTTP request
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }

    // 2. Increment request generation to invalidate any pending promises
    this.state.requestGeneration++;

    // 3. Immediately halt single audio element
    if (this.singleAudioElement) {
      this.singleAudioElement.pause();
      this.singleAudioElement.removeAttribute("src");
      this.singleAudioElement.load();
    }

    // 4. Revoke previous object URL
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }

    if (fullReset) {
      this.lastPlayArgs = null;
    }
  }

  /**
   * Request playback for a report or specialist assessment.
   * Enforces automatic exclusivity: stopping any previous speech immediately.
   */
  public async play(
    text: string,
    trackId: string,
    trackTitle?: string,
    langOverride?: "en" | "ar"
  ): Promise<void> {
    if (!text || !text.trim()) return;

    // Toggle behavior when clicking the currently active track
    if (this.state.activePlaybackId === trackId) {
      if (this.state.playbackStatus === "PLAYING") {
        this.pause();
        return;
      }
      if (this.state.playbackStatus === "PAUSED") {
        this.resume();
        return;
      }
      if (this.state.playbackStatus === "LOADING") {
        // Already synthesizing this exact track — ignore redundant clicks
        return;
      }
    }

    // 1. Automatic exclusivity: halt previous playback & obsolete requests
    this.abortAndResetAudio(false);

    // 2. Acquire current generation token
    const currentGeneration = this.state.requestGeneration;
    this.activeAbortController = new AbortController();

    const langToUse = langOverride || this.state.language;
    const titleToUse = trackTitle || "Clinical Audio Narration";

    this.lastPlayArgs = {
      text,
      trackId,
      trackTitle: titleToUse,
    };

    // 3. Update state to LOADING
    this.updateState({
      playbackStatus: "LOADING",
      activePlaybackId: trackId,
      activeSource: trackId,
      currentTrackTitle: titleToUse,
      currentTime: 0,
      duration: 0,
      progress: 0,
      errorMessage: null,
    });

    try {
      const baseUrl = getApiUrl().replace(/\/$/, "");
      const res = await fetch(`${baseUrl}/api/cardio/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        signal: this.activeAbortController.signal,
        body: JSON.stringify({
          text: text.trim(),
          voice: this.state.voice || "Siri Voice 4",
          lang: langToUse,
        }),
      });

      // Verification Step 1: Check generation
      if (this.state.requestGeneration !== currentGeneration) {
        return;
      }

      if (!res.ok) {
        throw new Error(`TTS API failed with status ${res.status}`);
      }

      const data = await res.json();

      // Verification Step 2: Check generation
      if (this.state.requestGeneration !== currentGeneration) {
        return;
      }

      if (!data.audio_base64) {
        throw new Error("No audio returned from Siri Voice 4 TTS");
      }

      // Convert base64 to audio Blob
      const byteCharacters = atob(data.audio_base64);
      const byteNumbers = new Uint8Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const audioBlob = new Blob([byteNumbers], { type: "audio/wav" });

      // Verification Step 3: Check generation
      if (this.state.requestGeneration !== currentGeneration) {
        return;
      }

      const objectUrl = URL.createObjectURL(audioBlob);
      this.activeObjectUrl = objectUrl;

      // Reuse the single managed HTMLAudioElement
      const audio = this.initAudioElement();
      audio.src = objectUrl;
      audio.volume = this.state.volume;
      audio.currentTime = 0;

      // Verification Step 4: Final guard before audible output
      if (this.state.requestGeneration !== currentGeneration) {
        URL.revokeObjectURL(objectUrl);
        this.activeObjectUrl = null;
        return;
      }

      await audio.play();

      // Verification Step 5: If interrupted during play promise resolution
      if (this.state.requestGeneration !== currentGeneration) {
        audio.pause();
        return;
      }

      this.updateState({
        playbackStatus: "PLAYING",
        activeAudioElement: audio,
        errorMessage: null,
      });
    } catch (err: any) {
      if (err.name === "AbortError" || this.state.requestGeneration !== currentGeneration) {
        // Request was safely aborted/superseded — suppress error
        return;
      }
      console.error("Siri Voice 4 TTS generation error:", err);
      this.updateState({
        playbackStatus: "ERROR",
        errorMessage: err.message || "Failed to generate audio",
      });
    }
  }

  /**
   * Pauses the currently active audio source without creating another Audio object.
   */
  public pause(): void {
    if (this.singleAudioElement && this.state.playbackStatus === "PLAYING") {
      this.singleAudioElement.pause();
      this.updateState({ playbackStatus: "PAUSED" });
    }
  }

  /**
   * Resumes playback on the current audio element from the preserved position.
   */
  public resume(): void {
    if (this.singleAudioElement && this.state.playbackStatus === "PAUSED") {
      this.singleAudioElement.play().catch((err) => {
        console.error("Failed to resume TTS audio:", err);
        this.updateState({
          playbackStatus: "ERROR",
          errorMessage: "Failed to resume audio",
        });
      });
      this.updateState({ playbackStatus: "PLAYING" });
    }
  }

  /**
   * Halts playback, cancels pending requests, and resets position to 0.
   */
  public stop(): void {
    this.abortAndResetAudio(true);
    this.updateState({
      playbackStatus: "STOPPED",
      activePlaybackId: null,
      activeSource: null,
      currentTime: 0,
      duration: 0,
      progress: 0,
      errorMessage: null,
    });
  }

  /**
   * Language switching:
   * 1. Stops current playback immediately.
   * 2. Invalidates obsolete requests.
   * 3. Sets new language.
   * 4. If a track was actively playing or loading, reloads it in the new language.
   */
  public setLanguage(language: "en" | "ar"): void {
    if (this.state.language === language) return;
    const shouldReload =
      this.lastPlayArgs !== null &&
      (this.state.playbackStatus === "PLAYING" ||
        this.state.playbackStatus === "PAUSED" ||
        this.state.playbackStatus === "LOADING");
    const previousTrack = this.lastPlayArgs;

    this.stop();
    this.updateState({ language });

    if (shouldReload && previousTrack) {
      this.play(previousTrack.text, previousTrack.trackId, previousTrack.trackTitle, language);
    }
  }

  public setVoice(voice: string): void {
    this.updateState({ voice });
  }

  /**
   * Seek operation targeting the single active audio element.
   */
  public seek(timeInSeconds: number): void {
    if (
      this.singleAudioElement &&
      (this.state.playbackStatus === "PLAYING" || this.state.playbackStatus === "PAUSED")
    ) {
      const maxDuration =
        (this.singleAudioElement.duration && !isNaN(this.singleAudioElement.duration))
          ? this.singleAudioElement.duration
          : (this.state.duration || timeInSeconds);
      const clamped = Math.max(0, Math.min(timeInSeconds, maxDuration));
      this.singleAudioElement.currentTime = clamped;
      const durationToUse =
        (this.singleAudioElement.duration && !isNaN(this.singleAudioElement.duration))
          ? this.singleAudioElement.duration
          : (this.state.duration || 1);
      const progress =
        durationToUse > 0
          ? Math.min(100, Math.round((clamped / durationToUse) * 100))
          : 0;
      this.updateState({ currentTime: clamped, duration: durationToUse, progress });
    }
  }

  /**
   * Volume control (0.0 to 1.0).
   */
  public setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    if (this.singleAudioElement) {
      this.singleAudioElement.volume = clamped;
    }
    this.updateState({ volume: clamped });
  }

  /**
   * External store subscription for React integration.
   */
  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): AudioPlaybackState => {
    return this.state;
  };

  public getServerSnapshot = (): AudioPlaybackState => {
    return this.state;
  };

  private updateState(updates: Partial<AudioPlaybackState>): void {
    this.state = {
      ...this.state,
      ...updates,
    };
    this.listeners.forEach((listener) => listener());
  }
}

// Export singleton instance
export const audioPlaybackManager = new AudioPlaybackManager();
