import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

// Old-site topic filters (/?topic=ethereum, /?topic=Science%20%26%20Technology)
// still collect impressions as "streameth" sitelinks; the homepage ignores
// the parameter, so send them to the topic page. Same slug rule as
// lib/topics.ts (server-only, so not importable here).
const TOPIC_ALIASES: Record<string, string> = { "science-technology": "technology" };

function legacyTopicRedirect(request: NextRequest): NextResponse | undefined {
  const { pathname, searchParams } = request.nextUrl;
  const topic = searchParams.get("topic")?.trim();
  if (pathname !== "/" || !topic) return undefined;
  const slug = topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const target = slug ? `/topics/${TOPIC_ALIASES[slug] ?? slug}` : "/topics";
  return NextResponse.redirect(new URL(target, request.url), 301);
}

export async function proxy(request: NextRequest) {
  return legacyTopicRedirect(request) ?? (await updateSession(request));
}

// Every proxy run is a billed function invocation (and its log events), so
// it only runs where it does something: for visitors carrying a Supabase
// session cookie, whose token it refreshes, and for the old /?topic= links.
// Signed-out visitors and crawlers — nearly all traffic — go straight to the
// cached page. Matchers must be literals: the cookie names below are
// sb-<project ref>-auth-token (and its first chunk, .0, when the session is
// too big for one cookie), with the ref from NEXT_PUBLIC_SUPABASE_URL.
export const config = {
  // api/views gets a progress report every few seconds per viewer and reads
  // the session itself; api/auth/send-email is called by Supabase, not a
  // browser. Neither needs the per-request token refresh.
  matcher: [
    {
      source: "/((?!api/mcp|api/views|api/auth/send-email|_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|robots.txt|llms.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|xml|md)$).*)",
      has: [{ type: "cookie", key: "sb-tbmadancqnsiilimmvlv-auth-token" }],
    },
    {
      source: "/((?!api/mcp|api/views|api/auth/send-email|_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|robots.txt|llms.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|xml|md)$).*)",
      has: [{ type: "cookie", key: "sb-tbmadancqnsiilimmvlv-auth-token.0" }],
    },
    { source: "/", has: [{ type: "query", key: "topic" }] },
  ],
};
