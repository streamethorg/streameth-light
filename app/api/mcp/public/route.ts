import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { browseVideos, type UnifiedVideo } from "@/lib/videoDb";
import { EMPTY_FILTERS } from "@/lib/browseParams";
import { talkOfTheDay } from "@/lib/talkOfTheDay";
import { videoLink } from "@/lib/videoLink";
import { SITE_NAME, SITE_URL } from "@/lib/social";

// The public, read-only connector: no sign-in, two tools. It's what /claude
// tells people to add to Claude (e.g. for a talk-of-the-day home-screen
// widget). The full server, with transcripts and reporting, stays at
// /api/mcp behind sign-in.

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

function summarize(v: UnifiedVideo) {
  return {
    id: v.id,
    title: v.title,
    speakers: v.speakers,
    event: v.eventName || v.orgName,
    publishedAt: v.publishedAt > 0 ? new Date(v.publishedAt).toISOString().slice(0, 10) : null,
    durationSeconds: v.durationSeconds === null ? null : Math.round(v.durationSeconds),
    thumbnail: v.coverImage,
    url: new URL(videoLink(v), SITE_URL).toString(),
  };
}

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "talk_of_the_day",
      {
        title: "Talk of the day",
        description:
          "Today's StreamETH talk of the day (one per UTC day, the same for everyone): title, speakers, event, date, thumbnail URL, a one-line quote from the transcript when there is one, watch URL and duration. Also served as JSON at " +
          new URL("/api/talk-of-the-day", SITE_URL).toString() +
          ", which a home-screen widget can fetch directly.",
        inputSchema: z.object({}),
        annotations: READ_ONLY,
      },
      async () => {
        const talk = await talkOfTheDay();
        return talk ? json(talk) : { content: [{ type: "text" as const, text: "No talk today." }], isError: true };
      }
    );

    server.registerTool(
      "search_talks",
      {
        title: "Search talks",
        description:
          "Search StreamETH's archive of Ethereum conference talks, panels and livestreams by title, description, speaker, topic, event and transcript. With no query, newest first.",
        inputSchema: z.object({
          query: z.string().optional().describe('Search terms, e.g. "account abstraction"'),
          speaker: z.string().optional().describe("Speaker name, partial match"),
          limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`Max results (default ${DEFAULT_LIMIT})`),
        }),
        annotations: READ_ONLY,
      },
      async ({ query, speaker, limit }) => {
        const q = query?.trim() ?? "";
        const videos = browseVideos(
          { ...EMPTY_FILTERS, q, speaker: speaker?.trim() ?? "", sort: q ? "relevance" : "newest" },
          limit ?? DEFAULT_LIMIT
        );
        return json({ count: videos.length, results: videos.map(summarize) });
      }
    );
  },
  {
    serverInfo: { name: "streameth", version: "1.0.0" },
    instructions: `${SITE_NAME}: talks, panels and livestreams from Ethereum events. talk_of_the_day returns today's pick (it changes at midnight UTC); search_talks finds talks. For a home-screen widget, fetch ${new URL("/api/talk-of-the-day", SITE_URL).toString()} (public JSON, no key) and show the thumbnail, title, speakers and quote, opening the url on tap.`,
  }
);

export { handler as GET, handler as POST, handler as DELETE };
