/** Which talks of a course a signed-in viewer has finished, stored per
 * account by /api/course-progress (in the account's Supabase Auth
 * app_metadata, see lib/courseProgressStore.ts) and read via
 * useCourseProgress. A plain module with one in-memory cache, so the audio
 * player can mark a talk done even after the viewer has left the course page.
 * Progress kept in this browser before sign-in was required (localStorage) is
 * merged into the account on sign-in, then removed. */

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";

const KEY_PREFIX = "streameth:course:";
const EMPTY = "[]";
const API = "/api/course-progress";

type Client = ReturnType<typeof createClient>;
type ProgressByCourse = Record<string, string[]>;

/** undefined until the session is known; null when signed out. */
let userId: string | null | undefined;
let client: Client | null = null;
/** course slug -> sorted JSON array of finished talk ids, for the signed-in
 * user; complete once `loaded`. */
const cache = new Map<string, string>();
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function supabase(): Client {
  if (!client) {
    client = createClient();
    client.auth.onAuthStateChange((_event, session) => setUser(session?.user.id ?? null));
  }
  return client;
}

function setUser(id: string | null) {
  if (id === userId) return;
  userId = id;
  cache.clear();
  loaded = false;
  loading = null;
  emit();
  // Load here rather than only from the hook: the hook's snapshot reads
  // "loading" both before and after the session is known, so it doesn't
  // re-render (and its effect doesn't fire) when the viewer turns out to be
  // signed in.
  if (id) void mergeLocalProgress(id).then(load);
}

function store(slug: string, ids: Iterable<string>) {
  cache.set(slug, JSON.stringify([...new Set(ids)].sort()));
  emit();
}

/** Replaces the cache with the account's progress as the server has it. */
function storeAll(progress: ProgressByCourse) {
  cache.clear();
  for (const [slug, ids] of Object.entries(progress)) cache.set(slug, JSON.stringify([...ids].sort()));
  loaded = true;
  emit();
}

async function request(init?: { body: unknown }): Promise<ProgressByCourse> {
  const res = await fetch(API, {
    method: init ? "POST" : "GET",
    headers: init ? { "Content-Type": "application/json" } : undefined,
    body: init ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { progress?: ProgressByCourse; error?: string };
  if (!res.ok || !json.progress) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json.progress;
}

function load(): Promise<void> {
  const id = userId;
  if (!id || loaded) return Promise.resolve();
  loading ??= request()
    .then((progress) => {
      if (userId === id) storeAll(progress);
    })
    .catch((err: Error) => {
      console.error("[courses] could not load progress:", err.message);
      if (userId === id) storeAll({});
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Sends a change; on failure, reloads what the server has. */
function save(id: string, body: unknown) {
  void request({ body })
    .then((progress) => {
      if (userId === id) storeAll(progress);
    })
    .catch((err: Error) => {
      console.error("[courses] could not save progress:", err.message);
      if (userId !== id) return;
      loaded = false;
      void load();
    });
}

/** Moves progress saved in this browser (before courses needed an account)
 * into the account, then clears it from the browser. */
async function mergeLocalProgress(id: string) {
  const progress: ProgressByCourse = {};
  const keys: string[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(KEY_PREFIX)) continue;
      keys.push(key);
      const ids = [...parseProgress(window.localStorage.getItem(key) ?? EMPTY)];
      if (ids.length > 0) progress[key.slice(KEY_PREFIX.length)] = ids;
    }
  } catch {
    return;
  }
  if (keys.length === 0) return;
  if (Object.keys(progress).length > 0) {
    try {
      const merged = await request({ body: { action: "merge", progress } });
      if (userId === id) storeAll(merged);
    } catch (err) {
      console.error("[courses] could not merge saved progress:", (err as Error).message);
      return;
    }
  }
  for (const key of keys) window.localStorage.removeItem(key);
}

function subscribe(onChange: () => void) {
  supabase();
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function parseProgress(raw: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(raw);
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export type CourseProgress =
  | { status: "loading"; done: Set<string> }
  | { status: "signed-out"; done: Set<string> }
  | { status: "ready"; done: Set<string> };

/** The viewer's progress on a course: "loading" until the session (and the
 * course's saved progress) is known, "signed-out" when there is no account to
 * save to. */
export function useCourseProgress(slug: string): CourseProgress {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (userId === undefined ? "loading" : userId === null ? "signed-out" : loaded ? (cache.get(slug) ?? EMPTY) : "loading"),
    () => "loading"
  );
  const signedIn = snapshot !== "signed-out" && userId != null;
  useEffect(() => {
    if (signedIn) void load();
  }, [slug, signedIn]);
  return useMemo(() => {
    if (snapshot === "loading" || snapshot === "signed-out") return { status: snapshot, done: new Set<string>() };
    return { status: "ready", done: parseProgress(snapshot) };
  }, [snapshot]);
}

/** Marks a talk done or not done for the signed-in viewer; does nothing when
 * signed out. */
export function setTalkDone(slug: string, videoId: string, done: boolean) {
  const id = userId;
  if (!id) return;
  const ids = parseProgress(cache.get(slug) ?? EMPTY);
  if (loaded && ids.has(videoId) === done) return;
  if (done) ids.add(videoId);
  else ids.delete(videoId);
  // Optimistic when progress is loaded; otherwise (the audio player
  // finishing a talk elsewhere) just write it.
  if (loaded) store(slug, ids);
  save(id, { action: "set", slug, videoId, done });
}

export function resetProgress(slug: string) {
  const id = userId;
  if (!id) return;
  store(slug, []);
  save(id, { action: "reset", slug });
}

/** Where to sign in so the viewer comes back to `path`. */
export function courseSignInPath(path: string): string {
  return `/signin?next=${encodeURIComponent(path)}`;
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
