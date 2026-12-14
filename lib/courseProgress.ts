/** Which talks of a course a signed-in viewer has finished, stored per
 * account in Supabase (course_progress, see
 * supabase/migrations/00000000000012_course_progress.sql) and read via
 * useCourseProgress. A plain module with one in-memory cache, so the audio
 * player can mark a talk done even after the viewer has left the course page.
 * Progress kept in this browser before sign-in was required (localStorage) is
 * merged into the account on sign-in, then removed. */

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";

const KEY_PREFIX = "streameth:course:";
const EMPTY = "[]";

type Client = ReturnType<typeof createClient>;

/** undefined until the session is known; null when signed out. */
let userId: string | null | undefined;
let client: Client | null = null;
/** course slug -> sorted JSON array of finished talk ids, for the signed-in user. */
const cache = new Map<string, string>();
const loading = new Set<string>();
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
  loading.clear();
  emit();
  if (id) void mergeLocalProgress(id);
}

function store(slug: string, ids: Iterable<string>) {
  cache.set(slug, JSON.stringify([...new Set(ids)].sort()));
  emit();
}

async function load(slug: string) {
  const id = userId;
  if (!id || cache.has(slug) || loading.has(slug)) return;
  loading.add(slug);
  const { data, error } = await supabase().from("course_progress").select("talk_id").eq("course_slug", slug);
  loading.delete(slug);
  if (userId !== id) return;
  if (error) console.error("[courses] could not load progress:", error.message);
  store(slug, (data ?? []).map((row) => row.talk_id as string));
}

/** Records that a viewer started or finished a course, once per viewer. */
function recordEvent(slug: string, kind: "start" | "complete") {
  const id = userId;
  if (!id) return;
  void supabase()
    .from("course_events")
    .upsert({ user_id: id, course_slug: slug, kind }, { onConflict: "user_id,course_slug,kind", ignoreDuplicates: true })
    .then(({ error }) => error && console.error("[courses] could not record event:", error.message));
}

/** Moves progress saved in this browser (before courses needed an account)
 * into the account, then clears it from the browser. */
async function mergeLocalProgress(id: string) {
  const rows: { user_id: string; course_slug: string; talk_id: string }[] = [];
  const keys: string[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(KEY_PREFIX)) continue;
      keys.push(key);
      const slug = key.slice(KEY_PREFIX.length);
      for (const talk of parseProgress(window.localStorage.getItem(key) ?? EMPTY)) {
        rows.push({ user_id: id, course_slug: slug, talk_id: talk });
      }
    }
  } catch {
    return;
  }
  if (keys.length === 0) return;
  if (rows.length > 0) {
    const { error } = await supabase()
      .from("course_progress")
      .upsert(rows, { onConflict: "user_id,course_slug,talk_id", ignoreDuplicates: true });
    if (error) {
      console.error("[courses] could not merge saved progress:", error.message);
      return;
    }
    for (const slug of new Set(rows.map((r) => r.course_slug))) recordEvent(slug, "start");
  }
  for (const key of keys) window.localStorage.removeItem(key);
  if (userId !== id) return;
  // Reload whatever is on screen with the merged progress.
  const slugs = [...cache.keys()];
  cache.clear();
  for (const slug of slugs) void load(slug);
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
    () => (userId === undefined ? "loading" : userId === null ? "signed-out" : (cache.get(slug) ?? "loading")),
    () => "loading"
  );
  const signedIn = snapshot !== "signed-out" && userId != null;
  useEffect(() => {
    if (signedIn) void load(slug);
  }, [slug, signedIn]);
  return useMemo(() => {
    if (snapshot === "loading" || snapshot === "signed-out") return { status: snapshot, done: new Set<string>() };
    return { status: "ready", done: parseProgress(snapshot) };
  }, [snapshot]);
}

/** Marks a talk done or not done for the signed-in viewer; does nothing when
 * signed out. `total` (the course's talk count) records a completion when the
 * last talk is done. */
export function setTalkDone(slug: string, videoId: string, done: boolean, total?: number) {
  const id = userId;
  if (!id) return;
  const ids = parseProgress(cache.get(slug) ?? EMPTY);
  if (cache.has(slug) && ids.has(videoId) === done) return;
  if (done) ids.add(videoId);
  else ids.delete(videoId);
  // Optimistic when the course's progress is loaded; otherwise (the audio
  // player finishing a talk elsewhere) just write it.
  if (cache.has(slug)) store(slug, ids);
  const table = supabase().from("course_progress");
  const write = done
    ? table.upsert(
        { user_id: id, course_slug: slug, talk_id: videoId },
        { onConflict: "user_id,course_slug,talk_id", ignoreDuplicates: true }
      )
    : table.delete().eq("course_slug", slug).eq("talk_id", videoId);
  void write.then(({ error }) => {
    if (!error) return;
    console.error("[courses] could not save progress:", error.message);
    cache.delete(slug);
    emit();
    void load(slug);
  });
  if (done) {
    recordEvent(slug, "start");
    if (total && cache.has(slug) && ids.size >= total) recordEvent(slug, "complete");
  }
}

/** Records a course start when a signed-in viewer presses Start. */
export function recordCourseStart(slug: string) {
  recordEvent(slug, "start");
}

export function resetProgress(slug: string) {
  if (!userId) return;
  store(slug, []);
  void supabase()
    .from("course_progress")
    .delete()
    .eq("course_slug", slug)
    .then(({ error }) => {
      if (!error) return;
      console.error("[courses] could not reset progress:", error.message);
      cache.delete(slug);
      emit();
      void load(slug);
    });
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
