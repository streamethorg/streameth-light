import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { lazy } from "./lazy";
import { COURSES } from "./courses";

/** Course progress, kept in each account's Supabase Auth app_metadata
 * (`course_progress: { [courseSlug]: { completed: [videoIds], updatedAt } }`)
 * rather than a table, so it needs no migration. app_metadata is only
 * writable with the service-role key, so every write goes through
 * /api/course-progress, which checks the signed-in viewer. Only talks that
 * are in a course are kept, which bounds its size. */

export type ProgressByCourse = Record<string, string[]>;

interface StoredCourse {
  completed: string[];
  updatedAt: string;
}

export function courseProgressConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

const getAdmin = lazy(
  (): SupabaseClient =>
    createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
);

const courseTalks = lazy(() => new Map(COURSES.map((c) => [c.slug, new Set(c.talks.map((t) => t.id))])));

/** The talk ids of `ids` that belong to course `slug`, sorted; null for an
 * unknown course. */
export function courseTalkIds(slug: unknown, ids: Iterable<unknown>): string[] | null {
  const talks = typeof slug === "string" ? courseTalks().get(slug) : undefined;
  if (!talks) return null;
  return [...new Set([...ids].filter((id): id is string => typeof id === "string" && talks.has(id)))].sort();
}

async function readStored(userId: string): Promise<Record<string, StoredCourse>> {
  const { data, error } = await getAdmin().auth.admin.getUserById(userId);
  if (error || !data.user) throw new Error(error?.message ?? "user not found");
  const meta = (data.user.app_metadata ?? {}) as Record<string, unknown>;
  const raw = meta.course_progress;
  const stored: Record<string, StoredCourse> = {};
  if (raw && typeof raw === "object") {
    for (const [slug, entry] of Object.entries(raw as Record<string, unknown>)) {
      const completed = courseTalkIds(slug, Array.isArray((entry as StoredCourse)?.completed) ? (entry as StoredCourse).completed : []);
      if (completed) stored[slug] = { completed, updatedAt: String((entry as StoredCourse).updatedAt ?? "") };
    }
  }
  return stored;
}

function toProgress(stored: Record<string, StoredCourse>): ProgressByCourse {
  return Object.fromEntries(Object.entries(stored).map(([slug, e]) => [slug, e.completed]));
}

export async function getCourseProgress(userId: string): Promise<ProgressByCourse> {
  return toProgress(await readStored(userId));
}

/** Applies `change` to each course in `slugs` and saves; returns the
 * viewer's whole progress after the write. */
export async function updateCourseProgress(
  userId: string,
  change: (slug: string, completed: Set<string>) => void,
  slugs: string[]
): Promise<ProgressByCourse> {
  const stored = await readStored(userId);
  const now = new Date().toISOString();
  for (const slug of slugs) {
    const completed = new Set(stored[slug]?.completed ?? []);
    change(slug, completed);
    const ids = courseTalkIds(slug, completed) ?? [];
    if (ids.length > 0) stored[slug] = { completed: ids, updatedAt: now };
    else delete stored[slug];
  }
  // updateUserById merges app_metadata's top-level keys, so this only
  // replaces course_progress.
  const { error } = await getAdmin().auth.admin.updateUserById(userId, {
    app_metadata: { course_progress: Object.keys(stored).length > 0 ? stored : null },
  });
  if (error) throw new Error(error.message);
  return toProgress(stored);
}
