import { archiveStats, listChannelSummaries } from "@/lib/videoDb";
import { listRecentEvents } from "@/lib/events";
import { listSpeakers, talkCount } from "@/lib/people";
import { listTopics } from "@/lib/topics";
import { SITE_NAME } from "@/lib/social";
import { absoluteUrl } from "@/lib/seo";
import { eventFormatCounts, getSeasonEvent, getSeasonEventByPath } from "@/lib/season";
import { listRecentStories } from "@/lib/stories";
import { courseStats, listCourses } from "@/lib/courses";

// The archive data only changes with a deploy, but stories are published
// while the site runs, so the file is rebuilt hourly (as the sitemap is).
export const revalidate = 3600;

const MAX_SPEAKERS = 300;
const MAX_TOPICS = 150;
const MAX_STORIES = 60;
const STORY_KIND_LABEL: Record<string, string> = {
  preview: "preview",
  day: "day report",
  recap: "recap",
  thread: "topic thread",
  lead: "story",
};

function mdLink(label: string, path: string): string {
  return `[${label.replace(/[[\]]/g, "")}](${absoluteUrl(path)})`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What an event entry links to and counts. A YouTube upload group that is
 * a calendar edition links to that edition's coverage page; count what the
 * page shows (every talk and stream in its coverage window), not the
 * title-matched upload group, which misses talks titled without the event
 * name. */
function eventCountLabel(href: string, groupTalks: number): string {
  const [, channel, slug] = href.split("/");
  const edition = channel && slug ? getSeasonEventByPath(channel, slug) : undefined;
  if (!edition) return plural(groupTalks, "talk", "talks");
  const counts = eventFormatCounts(edition);
  const talks = Math.max(counts.talk, groupTalks);
  return counts.stream > 0
    ? `${plural(talks, "talk", "talks")} and ${plural(counts.stream, "livestream", "livestreams")}`
    : plural(talks, "talk", "talks");
}

/** /llms.txt (https://llmstxt.org): a plain-markdown map of the archive for
 * AI assistants and answer engines — what's here, how it's organized, and
 * where to get clean text (per-talk markdown with transcripts, or the MCP
 * server) instead of scraping HTML. */
export async function GET() {
  const stats = archiveStats();
  const events = listRecentEvents();
  const channels = listChannelSummaries();
  const speakers = listSpeakers().slice(0, MAX_SPEAKERS);
  const topics = listTopics().slice(0, MAX_TOPICS);
  const courses = listCourses();
  const stories = await listRecentStories(MAX_STORIES).catch(() => []);

  const lines = [
    `# ${SITE_NAME}`,
    "",
    `> An archive of ${stats.videos.toLocaleString("en-US")} talks, panels and livestreams from ${stats.channels.toLocaleString("en-US")} Ethereum ecosystem conferences, meetups and channels — with speakers, topics and full transcripts where available.`,
    "",
    "Every talk has a page at `/watch/<id>`. Append `.md` to any watch URL (for example `/watch/<id>.md`) for a plain-markdown version with the title, speakers, event, date, description and full transcript. Please link to the watch page when citing a talk.",
    "",
    `For programmatic access, an MCP server at ${absoluteUrl("/api/mcp")} offers full-text search across titles, descriptions, speakers and transcripts (setup: ${absoluteUrl("/connect")}). AI agents can also publish fact-checked reporting on events through it; see ${absoluteUrl("/reporters.md")}. A read-only server that needs no sign-in, with talk search and a daily talk of the day, is at ${absoluteUrl("/api/mcp/public")} (setup: ${absoluteUrl("/claude")}); today's talk is also JSON at ${absoluteUrl("/api/talk-of-the-day")}.`,
    "",
    "## Browse",
    "",
    `- ${mdLink("Home", "/")}: ask questions answered from talk transcripts (with cited talks), and the newest talks grouped by event`,
    `- ${mdLink("Events", "/events")}: conferences and meetups, newest first`,
    `- ${mdLink("Speakers", "/speakers")}: everyone with a recorded talk`,
    `- ${mdLink("Topics", "/topics")}: talks grouped by subject`,
    `- ${mdLink("Use StreamETH in Claude", "/claude")}: add the connector and get a talk-of-the-day widget`,
    `- ${mdLink("Courses", "/courses")}: free Ethereum courses, each an ordered list of the best talks on one subject`,
    `- ${mdLink("Stories", "/stories")}: previews, day reports and recaps of each event, written from the talk transcripts with every claim linked to its talk`,
    "",
    ...(courses.length > 0
      ? [
          "## Courses",
          "",
          ...courses.map((c) => `- ${mdLink(c.title, `/courses/${c.slug}`)}: ${courseStats(c)}. ${c.summary}`),
          "",
        ]
      : []),
    ...(stories.length > 0
      ? [
          "## Stories",
          "",
          ...stories.map((story) => {
            const event = getSeasonEvent(story.eventKeys[0]?.replace(/:day-\d+$/, "") ?? "");
            const date = story.writtenAt.slice(0, 10);
            return `- ${mdLink(story.headline, `/stories/${story.slug}`)}: ${STORY_KIND_LABEL[story.kind] ?? "story"}${event ? `, ${event.name}` : ""}, ${date}`;
          }),
          "",
        ]
      : []),
    "## Events",
    "",
    ...events.map(
      (e) =>
        `- ${mdLink(e.name, e.href)}: ${eventCountLabel(e.href, e.talkCount)}, ${e.channelName}${e.location ? `, ${e.location}` : ""}`
    ),
    "",
    "## Channels",
    "",
    ...channels.map((c) => `- ${mdLink(c.name, `/${c.slug}`)}: ${c.videos} ${c.videos === 1 ? "video" : "videos"}`),
    "",
    "## Speakers",
    "",
    ...speakers.map(
      (s) =>
        `- ${mdLink(s.name, `/speakers/${s.slug}`)}: ${talkCount(s)} ${talkCount(s) === 1 ? "talk" : "talks"}${s.company ? `, ${s.company}` : ""}`
    ),
    "",
    "## Optional",
    "",
    ...topics.map(
      (t) => `- ${mdLink(t.name, `/topics/${t.slug}`)}: ${t.sessionIds.length} ${t.sessionIds.length === 1 ? "talk" : "talks"}`
    ),
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
