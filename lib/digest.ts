import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { lazy } from "./lazy";
import { buildIssue, issueHasContent, renderIssue, type DigestIssue } from "./digestIssue";
import { SITE_NAME, SITE_URL } from "./social";
import { absolute, emailLayout, escapeHtml, sendEmail, sendEmailBatch } from "./email";

/** Weekly "new talks" email: subscribers (double opt-in) in Supabase's
 * digest_subscribers table, mail sent through Resend's HTTP API. Needs
 * SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY and DIGEST_FROM. */

const DAY = 24 * 60 * 60 * 1000;
const RESEND_BATCH_SIZE = 100;
// Don't resend a confirmation to the same address more often than this.
const CONFIRM_RESEND_MS = 10 * 60 * 1000;

export function digestConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.RESEND_API_KEY &&
      process.env.DIGEST_FROM
  );
}

const getAdmin = lazy(
  (): SupabaseClient =>
    createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

// ── Subscribing ─────────────────────────────────────────────────────────

/** Records a subscription request and emails the confirmation link. Always
 * resolves the same way for a valid address, so the form doesn't reveal
 * who is subscribed. */
export async function requestSubscription(email: string): Promise<void> {
  const db = getAdmin();
  const { data: existing, error } = await db
    .from("digest_subscribers")
    .select("token, confirmed_at, unsubscribed_at, confirm_sent_at")
    .eq("email", email)
    .maybeSingle();
  if (error) throw error;

  if (existing?.confirmed_at && !existing.unsubscribed_at) return;
  if (existing?.confirm_sent_at && Date.now() - new Date(existing.confirm_sent_at).getTime() < CONFIRM_RESEND_MS) {
    return;
  }

  let token: string = existing?.token;
  if (!existing) {
    const { data, error: insertError } = await db
      .from("digest_subscribers")
      .insert({ email })
      .select("token")
      .single();
    if (insertError) throw insertError;
    token = data.token;
  }

  await sendEmail(confirmationEmail(email, token as string, "signup"));

  const { error: updateError } = await db
    .from("digest_subscribers")
    .update({ confirm_sent_at: new Date().toISOString() })
    .eq("email", email);
  if (updateError) throw updateError;
}

/** The confirmation email: what you get, how often, one big button, and
 * the plain link for clients that strip buttons. "reminder" is the one-off
 * nudge to people who signed up but never confirmed. */
function confirmationEmail(to: string, token: string, kind: "signup" | "reminder") {
  const link = absolute(`/digest/confirm?token=${token}`);
  const site = SITE_URL.replace(/^https?:\/\//, "");
  const opening =
    kind === "signup"
      ? `Thanks for signing up at ${site}. One click and you're in:`
      : `You asked for the ${SITE_NAME} weekly digest at ${site}, but the sign-up was never confirmed, so we haven't sent you anything. If you still want it, one click and you're in:`;
  const closing =
    kind === "signup"
      ? "If you didn't sign up, ignore this email and you won't hear from us."
      : "This is the only reminder we'll send. If you don't click, you won't hear from us again.";
  const what = `Every Monday: the week's best talks from Ethereum conferences and meetups, picked by an editor with a line on why each matters, plus our reporters' stories and the events coming up.`;
  return {
    to,
    subject: kind === "signup" ? `Confirm your ${SITE_NAME} weekly digest` : `You asked for the ${SITE_NAME} digest: one click to confirm`,
    html: emailLayout(
      `<p style="margin:0 0 12px">${escapeHtml(opening)}</p>
<p style="margin:0 0 20px"><a href="${link}" style="display:inline-block;background:#6426ef;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">Yes, send me the digest</a></p>
<p style="margin:0 0 12px;color:#55516b">${escapeHtml(what)} One email a week; unsubscribe from any issue.</p>
<p style="margin:0 0 12px;color:#55516b;font-size:13px">Button not working? Paste this link into your browser:<br><a href="${link}" style="color:#6426ef;word-break:break-all">${link}</a></p>
<p style="margin:0;color:#55516b;font-size:13px">${escapeHtml(closing)}</p>
<p style="margin:16px 0 0">— The ${SITE_NAME} team</p>`,
      `You're receiving this because this address was entered in the digest sign-up form at ${site}.`
    ),
    text: `${opening}\n\n${link}\n\n${what} One email a week; unsubscribe from any issue.\n\n${closing}\n\n— The ${SITE_NAME} team`,
  };
}

// Reserved test domains (RFC 2606) never get mail; Resend rejects them anyway.
const TEST_DOMAIN_RE = /@(?:[^@]+\.)?(?:example\.(?:com|net|org)|test|invalid|localhost)$/;

/** One-off reminder to everyone who signed up before `before` and never
 * confirmed. Each person's confirm_sent_at moves past `before` once their
 * reminder is sent, so running this again with the same `before` sends
 * nobody anything twice. */
export async function sendConfirmationReminders(
  before: string,
  dryRun: boolean
): Promise<{ eligible: number; sent: number; failed: number; skippedTestAddresses: number }> {
  const db = getAdmin();
  const { data, error } = await db
    .from("digest_subscribers")
    .select("email, token")
    .is("confirmed_at", null)
    .is("unsubscribed_at", null)
    .lt("created_at", before)
    .or(`confirm_sent_at.is.null,confirm_sent_at.lt.${before}`)
    .order("created_at");
  if (error) throw error;
  const rows = (data ?? []) as { email: string; token: string }[];
  const real = rows.filter((r) => !TEST_DOMAIN_RE.test(r.email));
  const result = { eligible: real.length, sent: 0, failed: 0, skippedTestAddresses: rows.length - real.length };
  if (dryRun) return result;

  for (const row of real) {
    try {
      await sendEmail(confirmationEmail(row.email, row.token, "reminder"));
      result.sent++;
      const { error: markError } = await db
        .from("digest_subscribers")
        .update({ confirm_sent_at: new Date().toISOString() })
        .eq("email", row.email);
      if (markError) throw markError;
    } catch (err) {
      console.error("[digest] reminder failed:", err);
      result.failed++;
    }
    // Resend allows two requests a second.
    await new Promise((r) => setTimeout(r, 600));
  }
  return result;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Confirms a subscription by its link token; false if the token is unknown. */
export async function confirmSubscription(token: string): Promise<boolean> {
  if (!UUID_RE.test(token)) return false;
  const { data, error } = await getAdmin()
    .from("digest_subscribers")
    .update({ confirmed_at: new Date().toISOString(), unsubscribed_at: null })
    .eq("token", token)
    .select("id");
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/** Unsubscribes by link token; false if the token is unknown. */
export async function unsubscribe(token: string): Promise<boolean> {
  if (!UUID_RE.test(token)) return false;
  const { data, error } = await getAdmin()
    .from("digest_subscribers")
    .update({ unsubscribed_at: new Date().toISOString() })
    .eq("token", token)
    .select("id");
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

// ── The weekly send ─────────────────────────────────────────────────────

function digestEmail(issue: DigestIssue, token: string) {
  const unsubscribeUrl = absolute(`/digest/unsubscribe?token=${token}`);
  return {
    ...renderIssue(issue, unsubscribeUrl),
    headers: {
      "List-Unsubscribe": `<${absolute(`/api/digest/unsubscribe?token=${token}`)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

/** This week's issue as it would go out, sent to nobody. */
export async function previewIssue(now = Date.now()) {
  return digestEmail(await buildIssue(now), "00000000-0000-4000-8000-000000000000");
}

/** Sends this week's issue to one address only, marking nothing: for
 * checking how it renders before the real send. */
export async function sendTestIssue(to: string, now = Date.now()): Promise<{ subject: string; picks: number; editorPicked: boolean }> {
  const issue = await buildIssue(now);
  // A token no subscriber has, so the test's unsubscribe link is inert.
  const email = digestEmail(issue, "00000000-0000-4000-8000-000000000000");
  await sendEmail({ to, ...email, subject: `[Test] ${email.subject}` });
  return { subject: issue.subject, picks: issue.picks.length, editorPicked: issue.editorPicked };
}

/** Sends this week's issue to every confirmed subscriber who hasn't had
 * one in the past six days (so a retried or doubled run doesn't send
 * twice). Skips entirely when there's nothing worth sending. */
export async function sendWeeklyDigest(now = Date.now()): Promise<{ talks: number; picks: number; sent: number; failed: number }> {
  const issue = await buildIssue(now);
  if (!issueHasContent(issue)) return { talks: issue.talks, picks: 0, sent: 0, failed: 0 };

  const db = getAdmin();
  const cutoff = new Date(now - 6 * DAY).toISOString();
  let sent = 0;
  let failed = 0;

  // Page through recipients; each sent batch drops out of the query via
  // last_sent_at, so always read the first page.
  for (;;) {
    const { data: recipients, error } = await db
      .from("digest_subscribers")
      .select("id, email, token")
      .not("confirmed_at", "is", null)
      .is("unsubscribed_at", null)
      .or(`last_sent_at.is.null,last_sent_at.lt.${cutoff}`)
      .order("id")
      .limit(RESEND_BATCH_SIZE);
    if (error) throw error;
    if (!recipients || recipients.length === 0) break;

    const ids = recipients.map((r) => r.id as string);
    try {
      await sendEmailBatch(recipients.map((r) => ({ to: r.email as string, ...digestEmail(issue, r.token as string) })));
      sent += recipients.length;
    } catch (err) {
      console.error("[digest] batch failed:", err);
      failed += recipients.length;
    }
    // Mark the batch either way: a failed batch is retried by next week's
    // run rather than looping on it now.
    const { error: markError } = await db
      .from("digest_subscribers")
      .update({ last_sent_at: new Date(now).toISOString() })
      .in("id", ids);
    if (markError) throw markError;
  }

  return { talks: issue.talks, picks: issue.picks.length, sent, failed };
}

// ── Numbers ─────────────────────────────────────────────────────────────

export interface SubscriberStats {
  signups: number;
  confirmed: number;
  unsubscribed: number;
  awaitingConfirmation: number;
  confirmationNeverSent: number;
  lastIssueAt: string | null;
  receivedLastIssue: number;
}

export async function subscriberStats(): Promise<SubscriberStats> {
  const { data, error } = await getAdmin()
    .from("digest_subscribers")
    .select("confirm_sent_at, confirmed_at, unsubscribed_at, last_sent_at");
  if (error) throw error;
  const rows = (data ?? []) as Record<"confirm_sent_at" | "confirmed_at" | "unsubscribed_at" | "last_sent_at", string | null>[];
  const lastIssueAt = rows.reduce<string | null>((max, r) => (r.last_sent_at && (!max || r.last_sent_at > max) ? r.last_sent_at : max), null);
  return {
    signups: rows.length,
    confirmed: rows.filter((r) => r.confirmed_at && !r.unsubscribed_at).length,
    unsubscribed: rows.filter((r) => r.unsubscribed_at).length,
    awaitingConfirmation: rows.filter((r) => !r.confirmed_at && !r.unsubscribed_at).length,
    confirmationNeverSent: rows.filter((r) => !r.confirmed_at && !r.confirm_sent_at).length,
    lastIssueAt,
    receivedLastIssue: lastIssueAt ? rows.filter((r) => r.last_sent_at === lastIssueAt).length : 0,
  };
}
