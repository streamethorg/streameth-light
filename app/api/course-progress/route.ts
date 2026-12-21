import { createClient } from "@/lib/supabase/server";
import {
  courseProgressConfigured,
  courseTalkIds,
  getCourseProgress,
  updateCourseProgress,
} from "@/lib/courseProgressStore";

/** The signed-in viewer's course progress (lib/courseProgress.ts): GET reads
 * it; POST changes it with one of
 *   { action: "set", slug, videoId, done }
 *   { action: "reset", slug }
 *   { action: "merge", progress: { [slug]: [videoIds] } }
 * and answers with the whole progress after the change. */

async function viewer(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export async function GET() {
  if (!courseProgressConfigured()) return Response.json({ error: "Not configured." }, { status: 503 });
  const userId = await viewer();
  if (!userId) return Response.json({ error: "Sign in to save course progress." }, { status: 401 });
  try {
    return Response.json({ progress: await getCourseProgress(userId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[courses] could not read progress:", err);
    return Response.json({ error: "Couldn't load your progress." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!courseProgressConfigured()) return Response.json({ error: "Not configured." }, { status: 503 });
  const userId = await viewer();
  if (!userId) return Response.json({ error: "Sign in to save course progress." }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Send JSON." }, { status: 400 });
  }
  const bad = () => Response.json({ error: "Invalid change." }, { status: 400 });

  let update: Parameters<typeof updateCourseProgress>;
  if (body.action === "set") {
    const ids = courseTalkIds(body.slug, [body.videoId]);
    if (!ids || ids.length === 0 || typeof body.done !== "boolean") return bad();
    const [videoId] = ids;
    const done = body.done;
    update = [userId, (_slug, completed) => (done ? completed.add(videoId) : completed.delete(videoId)), [body.slug as string]];
  } else if (body.action === "reset") {
    if (!courseTalkIds(body.slug, [])) return bad();
    update = [userId, (_slug, completed) => completed.clear(), [body.slug as string]];
  } else if (body.action === "merge") {
    const progress = body.progress;
    if (!progress || typeof progress !== "object") return bad();
    const merged = new Map<string, string[]>();
    for (const [slug, ids] of Object.entries(progress as Record<string, unknown>)) {
      const valid = Array.isArray(ids) ? courseTalkIds(slug, ids) : null;
      if (valid && valid.length > 0) merged.set(slug, valid);
    }
    update = [userId, (slug, completed) => merged.get(slug)?.forEach((id) => completed.add(id)), [...merged.keys()]];
  } else {
    return bad();
  }

  try {
    return Response.json({ progress: await updateCourseProgress(...update) });
  } catch (err) {
    console.error("[courses] could not save progress:", err);
    return Response.json({ error: "Couldn't save your progress." }, { status: 500 });
  }
}
