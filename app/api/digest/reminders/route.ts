import { hasCronSecret } from "@/lib/cronAuth";
import { digestConfigured, sendConfirmationReminders } from "@/lib/digest";

export const maxDuration = 300;

/** One-off confirmation reminder to everyone who signed up before `before`
 * (ISO time) and never confirmed; `dry=1` only counts them. Safe to re-run
 * with the same `before`: nobody gets a second reminder. */
export async function POST(request: Request) {
  if (!hasCronSecret(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!digestConfigured()) return Response.json({ error: "Digest not configured" }, { status: 503 });
  const params = new URL(request.url).searchParams;
  const before = params.get("before") ?? "";
  if (!Number.isFinite(Date.parse(before))) return Response.json({ error: "before must be an ISO time" }, { status: 400 });
  try {
    const result = await sendConfirmationReminders(new Date(before).toISOString(), params.get("dry") === "1");
    console.log("[digest] reminders:", result);
    return Response.json(result);
  } catch (err) {
    console.error("[digest] reminders failed:", err);
    return Response.json({ error: "Reminders failed" }, { status: 500 });
  }
}
