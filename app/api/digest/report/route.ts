import { hasCronSecret } from "@/lib/cronAuth";
import { digestReport, enableOpenTracking } from "@/lib/digestReport";
import { digestConfigured } from "@/lib/digest";

export const maxDuration = 60;

/** Newsletter numbers for the editor: sign-ups and confirmations from
 * Supabase, and what Resend says happened to each email (delivered,
 * bounced, opened…), with addresses masked. */
export async function GET(request: Request) {
  if (!hasCronSecret(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!digestConfigured()) return Response.json({ error: "Digest not configured" }, { status: 503 });
  try {
    return Response.json(await digestReport());
  } catch (err) {
    console.error("[digest] report failed:", err);
    return Response.json({ error: "Report failed" }, { status: 500 });
  }
}

/** `{"openTracking": true}` turns on Resend's open tracking for the
 * sending domain. */
export async function POST(request: Request) {
  if (!hasCronSecret(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!digestConfigured()) return Response.json({ error: "Digest not configured" }, { status: 503 });
  const body = (await request.json().catch(() => null)) as { openTracking?: unknown } | null;
  if (body?.openTracking !== true) return Response.json({ error: 'Send {"openTracking": true}' }, { status: 400 });
  const result = await enableOpenTracking();
  return Response.json(result, { status: result.ok ? 200 : 502 });
}
