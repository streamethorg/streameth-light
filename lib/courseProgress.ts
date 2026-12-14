/** Which talks of a course a viewer has finished, kept in localStorage per
 * course and read via useSyncExternalStore (see components/CoursePlayer.tsx).
 * Plain module, so the audio player can mark a talk done even after the
 * viewer has left the course page. */

const KEY_PREFIX = "streameth:course:";
const CHANGE_EVENT = "streameth:course-progress";
const EMPTY = "[]";

function key(slug: string) {
  return `${KEY_PREFIX}${slug}`;
}

/** The raw stored value (a JSON array of video ids); a string so
 * useSyncExternalStore can compare snapshots cheaply. */
export function readProgressRaw(slug: string): string {
  try {
    return window.localStorage.getItem(key(slug)) ?? EMPTY;
  } catch {
    return EMPTY;
  }
}

export function parseProgress(raw: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(raw);
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function subscribeProgress(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function setTalkDone(slug: string, videoId: string, done: boolean) {
  const ids = parseProgress(readProgressRaw(slug));
  if (ids.has(videoId) === done) return;
  if (done) ids.add(videoId);
  else ids.delete(videoId);
  try {
    window.localStorage.setItem(key(slug), JSON.stringify([...ids]));
  } catch {
    // Storage unavailable: progress lasts for this page view only.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function resetProgress(slug: string) {
  try {
    window.localStorage.removeItem(key(slug));
  } catch {
    // Nothing stored.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

const ENDED_EVENT = "streameth:talk-ended";

/** Announces that a talk finished playing, in the page's video or the
 * Listen player, so a course playlist on the page can mark it done. */
export function announceTalkEnded(videoId: string) {
  window.dispatchEvent(new CustomEvent<string>(ENDED_EVENT, { detail: videoId }));
}

export function subscribeTalkEnded(onEnded: (videoId: string) => void) {
  const listener = (e: Event) => onEnded((e as CustomEvent<string>).detail);
  window.addEventListener(ENDED_EVENT, listener);
  return () => window.removeEventListener(ENDED_EVENT, listener);
}

/** A talk's watch page, opened as part of a course: the page shows the
 * course's playlist instead of related videos. Only ever navigated to on
 * click (CourseTalkLink), never put in a crawlable href, so search engines
 * see one URL per talk. The canonical stays the plain /watch/<id>. */
export function courseWatchPath(videoId: string, slug: string): string {
  return `/watch/${videoId}?course=${encodeURIComponent(slug)}`;
}
