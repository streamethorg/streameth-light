import { hasCronSecret } from "@/lib/cronAuth";
import { digestReport } from "@/lib/digestReport";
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
