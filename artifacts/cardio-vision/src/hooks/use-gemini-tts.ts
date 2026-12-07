import { useSyncExternalStore, useMemo } from "react";
import {
  audioPlaybackManager,
  type AudioPlaybackState,
  type PlaybackStatus,
} from "../lib/audio-playback-manager";

export type { AudioPlaybackState, PlaybackStatus };

export interface TTSPlayerState {
  status: "idle" | "generating" | "playing" | "paused" | "stopped" | "error";
  playbackStatus: PlaybackStatus;
  currentTrackId: string | null;
  activePlaybackId: string | null;
  activeSource: string | null;
  activeAudioElement: HTMLAudioElement | null;
  currentTrackTitle: string | null;
  progress: number;
  currentTime: number;
  duration: number;
  volume: number;
  language: "en" | "ar";
  voice: string;
  errorMessage: string | null;
  requestGeneration: number;
}

/**
 * React hook connecting to the singleton AudioPlaybackManager.
 * Enforces MAXIMUM SIMULTANEOUS ACTIVE AUDIO PLAYERS = 1 across all components.
 */
export function useGeminiTTS() {
  const state = useSyncExternalStore(
    audioPlaybackManager.subscribe,
    audioPlaybackManager.getSnapshot,
    audioPlaybackManager.getServerSnapshot
  );

  return useMemo(() => {
    const status: TTSPlayerState["status"] =
      state.playbackStatus === "LOADING"
        ? "generating"
        : state.playbackStatus === "IDLE" || state.playbackStatus === "STOPPED"
        ? "idle"
        : (state.playbackStatus.toLowerCase() as any);

    return {
      ...state,
      status,
      currentTrackId: state.activePlaybackId,
      play: audioPlaybackManager.play.bind(audioPlaybackManager),
      pause: audioPlaybackManager.pause.bind(audioPlaybackManager),
      resume: audioPlaybackManager.resume.bind(audioPlaybackManager),
      stop: audioPlaybackManager.stop.bind(audioPlaybackManager),
      seek: audioPlaybackManager.seek.bind(audioPlaybackManager),
      setVolume: audioPlaybackManager.setVolume.bind(audioPlaybackManager),
      setLanguage: audioPlaybackManager.setLanguage.bind(audioPlaybackManager),
      setVoice: audioPlaybackManager.setVoice.bind(audioPlaybackManager),
    };
  }, [state]);
}
