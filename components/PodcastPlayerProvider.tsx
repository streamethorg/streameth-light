"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import "plyr/dist/plyr.css";
import { useHlsSource } from "@/lib/useHlsSource";
import {
  YOUTUBE_PLYR_OPTIONS,
  loadPlyr,
  playWithSound,
  type PlyrInstance,
  type PlyrOptions,
} from "@/lib/plyrYoutube";
import { createViewTracker, type ViewTracker } from "@/lib/viewTracking";
import { announceTalkEnded } from "@/lib/courseProgress";

interface StreamethTrack {
  source: "streameth";
  id: string;
  title: string;
  orgName: string;
  coverImage: string | null;
  watchUrl: string;
  src: string;
  type: "hls" | "mp4";
}

interface YoutubeTrack {
  source: "youtube";
  id: string;
  title: string;
  orgName: string;
  coverImage: string | null;
  watchUrl: string;
  videoId: string;
}

export type PodcastTrack = StreamethTrack | YoutubeTrack;

/** Tracks to play in order after the requested one (e.g. a course), and what
 * to do as each one finishes. */
export interface PodcastQueue {
  tracks: PodcastTrack[];
  onFinished?: (track: PodcastTrack) => void;
}

// Listen mode always starts with sound: Plyr's shared localStorage would
// otherwise carry over a mute or zero volume from any inline video player.
const LISTEN_PLYR_OPTIONS: PlyrOptions = {
  ...YOUTUBE_PLYR_OPTIONS,
  muted: false,
  volume: 1,
  storage: { enabled: false },
};

// How long a requested track may take to actually start before the bar
// shows Play again — so the next tap (a real gesture, on a loaded player)
// starts it, instead of the bar claiming to play while nothing does.
const START_TIMEOUT_MS = 8000;

const UNAVAILABLE = "This recording isn't available right now.";

/** The one persistent YouTube player: which video it holds, whether that
 * video is loaded, and what to do once it is. */
interface YoutubeSlot {
  plyr: PlyrInstance | null;
  videoId: string;
  ready: boolean;
  onReady?: (plyr: PlyrInstance) => void;
}

interface PodcastPlayerState {
  track: PodcastTrack | null;
  playing: boolean;
  /** Set when the loaded track can't be played (e.g. its file is gone). */
  error: string | null;
  currentTime: number;
  duration: number;
  /** Starts a track. With a queue, the track after it in `queue.tracks`
   * starts when it ends; without one, any earlier queue is dropped. */
  playTrack: (track: PodcastTrack, startAt?: number, queue?: PodcastQueue) => void;
  /** Loads a YouTube video into the Listen player ahead of time (when it
   * isn't busy), so a later Listen tap can start it synchronously — inside
   * the tap, which Safari and iOS require for sound. */
  prepareYoutube: (videoId: string) => void;
  togglePlay: () => void;
  seek: (time: number) => void;
  stop: () => void;
  /** Reads the live position without waiting for the polled state update —
   * used when handing playback back to an inline player on the watch page. */
  getCurrentTime: () => number;
}

const PodcastPlayerContext = createContext<PodcastPlayerState | null>(null);

export function usePodcastPlayer() {
  const ctx = useContext(PodcastPlayerContext);
  if (!ctx) throw new Error("usePodcastPlayer must be used within PodcastPlayerProvider");
  return ctx;
}

export default function PodcastPlayerProvider({ children }: { children: React.ReactNode }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytMountRef = useRef<HTMLDivElement>(null);
  const ytRef = useRef<YoutubeSlot | null>(null);
  const [track, setTrack] = useState<PodcastTrack | null>(null);
  const trackRef = useRef<PodcastTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const streamethSrc = track?.source === "streameth" ? track.src : undefined;
  const streamethType = track?.source === "streameth" ? track.type : undefined;
  const { ready, error: hlsError } = useHlsSource(videoRef, streamethSrc, streamethType);
  const pendingSeekRef = useRef<number | undefined>(undefined);
  const startTimerRef = useRef<number | undefined>(undefined);
  // Watch analytics for whatever track is loaded (mode "audio").
  const viewsRef = useRef<ViewTracker | null>(null);
  const queueRef = useRef<PodcastQueue | null>(null);
  // Set below once playTrack exists; the media "ended" handlers call it.
  const endedRef = useRef<() => void>(() => {});

  const awaitStart = useCallback(() => {
    window.clearTimeout(startTimerRef.current);
    startTimerRef.current = window.setTimeout(() => setPlaying(false), START_TIMEOUT_MS);
  }, []);
  const started = useCallback(() => {
    window.clearTimeout(startTimerRef.current);
    setPlaying(true);
  }, []);

  // Loads a YouTube video into the one persistent Plyr instance — created on
  // first use (Plyr needs the embed id up front), then reused for every
  // later YouTube video via `.source =` so the same player survives
  // navigation between pages. `onReady` runs once that video is loaded.
  const loadYoutube = useCallback(
    (videoId: string, onReady?: (plyr: PlyrInstance) => void) => {
      const slot = ytRef.current;
      if (slot?.videoId === videoId) {
        if (slot.ready && slot.plyr) onReady?.(slot.plyr);
        else slot.onReady = onReady;
        return;
      }
      if (slot?.plyr) {
        Object.assign(slot, { videoId, ready: false, onReady });
        slot.plyr.source = { type: "video", sources: [{ src: videoId, provider: "youtube" }] };
        return;
      }

      if (slot) {
        // Plyr itself is still loading; it'll be created with this video.
        Object.assign(slot, { videoId, onReady });
        return;
      }
      const mount = ytMountRef.current;
      if (!mount) return;
      const fresh: YoutubeSlot = { plyr: null, videoId, ready: false, onReady };
      ytRef.current = fresh;
      loadPlyr().then((PlyrCtor) => {
        mount.setAttribute("data-plyr-provider", "youtube");
        mount.setAttribute("data-plyr-embed-id", fresh.videoId);
        const plyr = new PlyrCtor(mount, LISTEN_PLYR_OPTIONS);
        const isActive = () => trackRef.current?.source === "youtube";
        // Fires for the first video and again after every `.source =` swap.
        plyr.on("ready", () => {
          fresh.ready = true;
          const cb = fresh.onReady;
          fresh.onReady = undefined;
          cb?.(plyr);
        });
        plyr.on("playing", () => {
          if (!isActive()) return;
          started();
          viewsRef.current?.playing();
        });
        plyr.on("pause", () => {
          if (!isActive()) return;
          setPlaying(false);
          viewsRef.current?.paused();
        });
        plyr.on("ended", () => {
          if (!isActive()) return;
          viewsRef.current?.paused();
          endedRef.current();
        });
        plyr.on("timeupdate", () => {
          if (!isActive()) return;
          setCurrentTime(plyr.currentTime);
          setDuration(plyr.duration || 0);
          viewsRef.current?.progress(plyr.currentTime, plyr.duration);
        });
        fresh.plyr = plyr;
      });
    },
    [started]
  );

  const prepareYoutube = useCallback(
    (videoId: string) => {
      // Never swap out a YouTube track that's loaded in the player.
      if (trackRef.current?.source === "youtube") return;
      loadYoutube(videoId);
    },
    [loadYoutube]
  );

  const playTrack = useCallback(
    (next: PodcastTrack, startAt?: number, queue?: PodcastQueue) => {
      queueRef.current = queue ?? null;
      trackRef.current = next;
      setTrack(next);
      setError(null);
      setPlaying(true);
      awaitStart();

      // Only one source plays at a time — pause whichever isn't about to be used.
      if (next.source === "streameth") {
        ytRef.current?.plyr?.pause();
        pendingSeekRef.current = startAt;
        // Natively playable sources start right here, inside the tap; hls.js
        // ones start once their manifest is parsed (the effect below).
        const video = videoRef.current;
        if (video && (next.type === "mp4" || video.canPlayType("application/vnd.apple.mpegurl"))) {
          video.src = next.src;
          video.play().catch(() => {});
        }
        return;
      }

      videoRef.current?.pause();
      const slot = ytRef.current;
      if (slot?.videoId === next.videoId && slot.ready && slot.plyr) {
        playWithSound(slot.plyr, startAt);
        return;
      }
      loadYoutube(next.videoId, (plyr) => {
        // Unless it was stopped or replaced while loading.
        if (trackRef.current === next) playWithSound(plyr, startAt);
      });
    },
    [awaitStart, loadYoutube]
  );

  // Marks the finished track done and moves on to the next one in the queue.
  useEffect(() => {
    endedRef.current = () => {
      const queue = queueRef.current;
      const finished = trackRef.current;
      if (finished) announceTalkEnded(finished.id);
      if (!queue || !finished) return;
      queue.onFinished?.(finished);
      const i = queue.tracks.findIndex((t) => t.id === finished.id);
      const next = i >= 0 ? queue.tracks[i + 1] : undefined;
      if (next) playTrack(next, 0, queue);
      else queueRef.current = null;
    };
  }, [playTrack]);

  const togglePlay = useCallback(() => {
    if (track?.source === "youtube") {
      const plyr = ytRef.current?.plyr;
      if (!plyr) return;
      if (playing) {
        plyr.pause();
      } else {
        setPlaying(true);
        awaitStart();
        playWithSound(plyr);
      }
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => setPlaying(false));
    else video.pause();
  }, [track, playing, awaitStart]);

  const seek = useCallback(
    (time: number) => {
      if (track?.source === "youtube") {
        const slot = ytRef.current;
        if (slot?.plyr) slot.plyr.currentTime = time;
        setCurrentTime(time);
        return;
      }
      const video = videoRef.current;
      if (video) video.currentTime = time;
    },
    [track]
  );

  const stop = useCallback(() => {
    window.clearTimeout(startTimerRef.current);
    videoRef.current?.pause();
    ytRef.current?.plyr?.pause();
    queueRef.current = null;
    trackRef.current = null;
    setTrack(null);
    setPlaying(false);
    setError(null);
  }, []);

  const getCurrentTime = useCallback(() => {
    if (track?.source === "youtube") return ytRef.current?.plyr?.currentTime ?? 0;
    return videoRef.current?.currentTime ?? 0;
  }, [track]);

  // One view per loaded track; switching tracks or stopping ends it.
  useEffect(() => {
    if (!track) return;
    const views = createViewTracker({ videoId: track.id, source: track.source, mode: "audio" });
    viewsRef.current = views;
    return () => {
      views.dispose();
      if (viewsRef.current === views) viewsRef.current = null;
    };
  }, [track]);

  // The persistent Plyr instance itself lives for the whole app session —
  // only torn down when the provider unmounts.
  useEffect(() => {
    return () => {
      window.clearTimeout(startTimerRef.current);
      ytRef.current?.plyr?.destroy();
      ytRef.current = null;
    };
  }, []);

  // StreamETH: once the HLS/mp4 source is loaded, apply the requested start
  // time and play.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || track?.source !== "streameth" || !ready) return;
    if (pendingSeekRef.current !== undefined) {
      video.currentTime = pendingSeekRef.current;
      pendingSeekRef.current = undefined;
    }
    if (video.paused) video.play().catch(() => setPlaying(false));
  }, [ready, track]);

  // hls.js can't load it (the <video> error event covers native playback).
  const unplayable = track?.source === "streameth" && (hlsError || !track.src);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onPlay = () => {
      if (track?.source !== "streameth") return;
      started();
      viewsRef.current?.playing();
    };
    const onError = () => {
      if (track?.source !== "streameth") return;
      window.clearTimeout(startTimerRef.current);
      setPlaying(false);
      setError(UNAVAILABLE);
    };
    const onPause = () => {
      if (track?.source !== "streameth") return;
      setPlaying(false);
      viewsRef.current?.paused();
    };
    const onTimeUpdate = () => {
      if (track?.source !== "streameth") return;
      setCurrentTime(video.currentTime);
      viewsRef.current?.progress(video.currentTime, video.duration);
    };
    const onDuration = () => {
      if (track?.source === "streameth") setDuration(video.duration || 0);
    };
    const onEnded = () => {
      if (track?.source === "streameth") endedRef.current();
    };
    video.addEventListener("playing", onPlay);
    video.addEventListener("error", onError);
    video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("loadedmetadata", onDuration);
    video.addEventListener("ended", onEnded);
    return () => {
      video.removeEventListener("playing", onPlay);
      video.removeEventListener("error", onError);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("loadedmetadata", onDuration);
      video.removeEventListener("ended", onEnded);
    };
  }, [track, started]);

  // System-level (lock screen / OS media key) controls.
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    if (!track) {
      navigator.mediaSession.metadata = null;
      return;
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.orgName,
      artwork: track.coverImage ? [{ src: track.coverImage }] : [],
    });
    navigator.mediaSession.setActionHandler("play", () => togglePlay());
    navigator.mediaSession.setActionHandler("pause", () => togglePlay());
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (details.seekTime !== undefined) seek(details.seekTime);
    });
    return () => {
      navigator.mediaSession.setActionHandler("play", null);
      navigator.mediaSession.setActionHandler("pause", null);
      navigator.mediaSession.setActionHandler("seekto", null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track]);

  const isYoutube = track?.source === "youtube";

  return (
    <PodcastPlayerContext.Provider
      value={{
        track,
        playing: playing && !unplayable,
        error: error ?? (unplayable ? UNAVAILABLE : null),
        currentTime,
        duration,
        playTrack,
        prepareYoutube,
        togglePlay,
        seek,
        stop,
        getCurrentTime,
      }}
    >
      {children}
      {/* Kept mounted (not display:none, to avoid any browser suspending a
          fully hidden video's audio) but visually and interactively inert —
          this is the one element that actually plays StreamETH audio. */}
      <video
        ref={videoRef}
        playsInline
        className="pointer-events-none fixed bottom-0 left-0 h-px w-px opacity-0"
        aria-hidden="true"
        tabIndex={-1}
      />
      {/* YouTube playback via a Plyr-skinned embed (own controls, YouTube's
          chrome trimmed via embed params) — official YouTube iframe under
          the hood, not an extracted stream. Shown as a small floating video
          when a YouTube track is active (the underlying iframe doesn't
          reliably keep decoding when fully hidden), invisible otherwise but
          kept at full size so a video prepared ahead of a Listen tap loads
          normally; the element itself is never unmounted so the same Plyr
          instance survives navigation. */}
      <div
        aria-hidden={!isYoutube}
        className={`fixed bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom)+5rem)] right-4 z-40 h-24 w-40 overflow-hidden rounded-sm border border-line shadow-lg md:bottom-20 ${
          isYoutube ? "" : "pointer-events-none invisible"
        }`}
      >
        <div ref={ytMountRef} className="h-full w-full" />
      </div>
    </PodcastPlayerContext.Provider>
  );
}
