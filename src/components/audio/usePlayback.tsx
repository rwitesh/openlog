import {
  type AudioPlayer,
  type AudioStatus,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from "expo-audio";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { clampRatio, formatDurationMs } from "@/utils/format";
import { PLAYBACK_POLL_MS } from "./constants";

export interface AudioCoordinator {
  playTrack: (player: AudioPlayer) => void;
  stopTrack: (player: AudioPlayer) => void;
  pauseAll: () => void;
}

const AudioContext = createContext<AudioCoordinator | null>(null);

/**
 * Global audio provider ensuring only a single audio track plays at any time.
 * When a new track starts, any currently playing track is paused immediately.
 */
export function AudioProvider({ children }: { children: ReactNode }) {
  const activePlayerRef = useRef<AudioPlayer | null>(null);

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
  }, []);

  const playTrack = useCallback((player: AudioPlayer) => {
    if (activePlayerRef.current && activePlayerRef.current !== player) {
      activePlayerRef.current.pause();
    }
    activePlayerRef.current = player;
  }, []);

  const stopTrack = useCallback((player: AudioPlayer) => {
    if (activePlayerRef.current === player) {
      activePlayerRef.current = null;
    }
  }, []);

  const pauseAll = useCallback(() => {
    if (activePlayerRef.current) {
      try {
        activePlayerRef.current.pause();
      } catch {}
      activePlayerRef.current = null;
    }
  }, []);

  const value = useMemo(
    () => ({ playTrack, stopTrack, pauseAll }),
    [playTrack, stopTrack, pauseAll]
  );

  return <AudioContext.Provider value={value}>{children}</AudioContext.Provider>;
}

/** Access the active audio coordinator context. */
export function useAudioCoordinator(): AudioCoordinator {
  const context = useContext(AudioContext);
  if (!context) throw new Error("useAudioCoordinator must be used within an AudioProvider");
  return context;
}

/**
 * Playback hook for audio items. Coordinates with AudioProvider to guarantee
 * that starting playback automatically pauses any other playing recording.
 */
export function usePlayback(uri: string) {
  const player = useAudioPlayer(uri, { updateInterval: PLAYBACK_POLL_MS });
  const liveStatus = useAudioPlayerStatus(player);
  // A short file can load before the status listener attaches, and no later event reports it.
  const [mountStatus, setMountStatus] = useState<AudioStatus | null>(null);
  useEffect(() => setMountStatus(player.currentStatus), [player]);
  const status = liveStatus.duration > 0 || !mountStatus?.isLoaded ? liveStatus : mountStatus;
  const coordinator = useAudioCoordinator();

  // Reset active track state when playback reaches the end
  useEffect(() => {
    if (status.didJustFinish) {
      // A finished player still wants to play, so a later seek would start it again.
      player.pause();
      coordinator.stopTrack(player);
    }
  }, [status.didJustFinish, player, coordinator.stopTrack]);

  // The player is already released here, so the coordinator must forget it without a call to it.
  useEffect(() => () => coordinator.stopTrack(player), [player, coordinator.stopTrack]);

  const totalMs = Math.round((status.duration || 0) * 1000);
  // While a finger drags, and until the player reaches the new position, this position is shown.
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);
  const seekCount = useRef(0);
  const currentMs =
    scrubRatio === null
      ? Math.round((status.currentTime || 0) * 1000)
      : Math.round(scrubRatio * totalMs);
  const progress = totalMs > 0 ? clampRatio(currentMs / totalMs) : 0;
  const isPlaying = status.playing;

  const scrubTo = (ratio: number) => {
    if (!status.isLoaded || totalMs <= 0) return;
    seekCount.current += 1;
    setScrubRatio(clampRatio(ratio));
  };

  const cancelScrub = () => {
    seekCount.current += 1;
    setScrubRatio(null);
  };

  const seekTo = async (ratio: number) => {
    // A player that is buffering cannot seek, so a drag that ends now must not stay on screen.
    if (!status.isLoaded || totalMs <= 0) return cancelScrub();
    scrubTo(ratio);
    const seek = seekCount.current;
    try {
      await player.seekTo(clampRatio(ratio) * (totalMs / 1000));
    } catch {
      // The player was released while it was seeking.
    }
    // A newer drag or tap owns the shown position now.
    if (seek === seekCount.current) setScrubRatio(null);
  };

  const toggle = () => {
    if (!status.isLoaded) return;

    if (isPlaying) {
      player.pause();
      coordinator.stopTrack(player);
    } else {
      coordinator.playTrack(player);
      // If at or near the end, restart from beginning
      if (status.duration > 0 && status.currentTime >= status.duration - 0.05) {
        player.seekTo(0);
      }
      player.play();
    }
  };

  const timeLabel =
    isPlaying || currentMs > 0
      ? `${formatDurationMs(currentMs)} / ${formatDurationMs(totalMs)}`
      : formatDurationMs(totalMs);

  return {
    totalMs,
    progress,
    isPlaying,
    toggle,
    scrubTo,
    cancelScrub,
    seekTo,
    timeLabel,
  };
}
