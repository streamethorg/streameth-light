import { secondsUntilTomorrow, talkOfTheDay } from "@/lib/talkOfTheDay";

// Public: home-screen widgets (Claude's, Scriptable, KWGT) and anyone else
// fetch it. The pick changes at UTC midnight, so the CDN keeps it until then.
export const dynamic = "force-dynamic";

export async function GET() {
  const talk = await talkOfTheDay();
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": `public, max-age=300, s-maxage=${secondsUntilTomorrow()}`,
  };
  if (!talk) return Response.json({ error: "No talk today." }, { status: 404, headers });
  return Response.json(talk, { headers });
}
