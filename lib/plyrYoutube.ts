"use client";

// Plyr's own type declarations (v3.8.4) combine `export =` and
// `export default` in the same file, which TypeScript rejects under this
// project's `isolatedModules` setting ("has no default export"). We only use
// a small slice of its API, so — the same approach the previous hand-rolled
// YouTube IFrame wrapper used for `window.YT` — declare that slice ourselves
// instead of importing Plyr's broken types.
export interface PlyrInstance {
  play(): Promise<void> | void;
  pause(): void;
  destroy(): void;
  currentTime: number;
  muted: boolean;
  volume: number;
  readonly duration: number;
  source: { type: "video"; sources: { src: string; provider: "youtube" }[] };
  on(event: string, callback: () => void): void;
  once(event: string, callback: () => void): void;
}

export interface PlyrOptions {
  controls?: string[];
  /** "16:9" by default; "9:16" for Shorts. */
  ratio?: string;
  youtube?: Record<string, number | string | boolean>;
  muted?: boolean;
  volume?: number;
  /** Plyr remembers volume/mute in localStorage under one shared key. */
  storage?: { enabled: boolean };
}

type PlyrConstructor = new (target: HTMLElement, options?: PlyrOptions) => PlyrInstance;

/** Shared Plyr options for every YouTube instance — Plyr's own custom-skinned
 * controls replace YouTube's chrome; these embed params trim what's left of
 * YouTube's own UI inside the iframe (related videos, branding, native
 * controls) so only Plyr's skin is visible. */
export const YOUTUBE_PLYR_OPTIONS: PlyrOptions = {
  controls: [
    "play-large",
    "play",
    "progress",
    "current-time",
    "duration",
    "mute",
    "volume",
    "fullscreen",
  ],
  youtube: {
    noCookie: false,
    rel: 0,
    showinfo: 0,
    iv_load_policy: 3,
    modestbranding: 1,
  },
};

// Plyr touches `document` at module-evaluation time, so it can't be a static
// import in files rendered during Next.js's server-side prerender — load it
// lazily, client-side only, and share one loaded module across every player.
let plyrCtorPromise: Promise<PlyrConstructor> | null = null;

export function loadPlyr(): Promise<PlyrConstructor> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("loadPlyr called on the server"));
  }
  if (!plyrCtorPromise) {
    plyrCtorPromise = import("plyr").then(
      (mod) => (mod as unknown as { default: PlyrConstructor }).default
    );
  }
  return plyrCtorPromise;
}

/** Plays a ready YouTube Plyr from `startAt`, with sound.
 *
 * The order matters: Plyr mutes a YouTube player that's seeked before it has
 * ever played (YouTube starts playback on a seek) and only unmutes it on a
 * later pause, so seek-then-play leaves it playing silently. play() first
 * marks it as played, so the seek after it doesn't mute; unmuting at the end
 * covers a player that was muted some other way.
 *
 * Call it synchronously from the tap that asked for playback where possible:
 * Safari and iOS only allow sound from inside a user gesture. */
export function playWithSound(plyr: PlyrInstance, startAt?: number) {
  const started = plyr.play();
  if (startAt) plyr.currentTime = startAt;
  plyr.muted = false;
  return started;
}
