import { hasCronSecret } from "@/lib/cronAuth";
import { digestConfigured, normalizeEmail, previewIssue, sendTestIssue, sendWeeklyDigest } from "@/lib/digest";

export const maxDuration = 300;

/** Weekly digest send, triggered by the Vercel cron in vercel.json (Vercel
 * sends `Authorization: Bearer $CRON_SECRET`). With `?test=<address>` it
 * sends this week's issue to that one address only and marks nothing; with
 * `?preview=1` it returns the issue's HTML and sends nothing. */
export async function GET(request: Request) {
  if (!hasCronSecret(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!digestConfigured()) {
    return Response.json({ error: "Digest not configured" }, { status: 503 });
  }
  const params = new URL(request.url).searchParams;
  const testParam = params.get("test");
  try {
    if (params.get("preview") === "1") {
      const { html } = await previewIssue();
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (testParam !== null) {
      const to = normalizeEmail(testParam);
      if (!to) return Response.json({ error: "Invalid test address" }, { status: 400 });
      const result = await sendTestIssue(to);
      console.log("[digest] test send:", result);
      return Response.json({ test: true, ...result });
    }
    const result = await sendWeeklyDigest();
    console.log("[digest] weekly send:", result);
    return Response.json(result);
  } catch (err) {
    console.error("[digest] send failed:", err);
    return Response.json({ error: "Send failed" }, { status: 500 });
  }
}
