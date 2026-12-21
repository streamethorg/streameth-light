import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { getOrgForEvent, listAllEvents } from "@/lib/data";
import { buildMetadata } from "@/lib/social";
import { breadcrumbJsonLd, eventJsonLd, truncate } from "@/lib/seo";
import JsonLd from "@/components/JsonLd";
import type { VideoFormat } from "@/lib/videoDb";
import EventCoverage, { parseEventTab, parseVideoLength } from "@/components/EventCoverage";
import {
  eventCover,
  eventFormatCounts,
  formatEventDates,
  getSeasonEventByPath,
  lostEventRedirect,
  relatedEvents,
  requestTime,
  searchName,
  statusOf,
} from "@/lib/season";
import { getInferredEventGroup } from "@/lib/youtube";
import Link from "next/link";
import SectionHeader from "@/components/SectionHeader";

/** "12 talks and 3 livestreams" — what's there to watch, for titles and
 * descriptions. */
function watchSummary(counts: Record<VideoFormat, number>): string | undefined {
  const parts: string[] = [];
  const talks = counts.talk + counts.clip;
  if (talks > 0) parts.push(`${talks} ${talks === 1 ? "talk" : "talks"}`);
  if (counts.stream > 0) parts.push(`${counts.stream} ${counts.stream === 1 ? "livestream" : "livestreams"}`);
  if (parts.length === 0 && counts.short > 0) parts.push(`${counts.short} ${counts.short === 1 ? "Short" : "Shorts"}`);
  return parts.length > 0 ? parts.join(" and ") : undefined;
}

export function generateStaticParams() {
  return listAllEvents()
    .map((event) => {
      const org = getOrgForEvent(event);
      return org ? { org: org.slug, event: event.slug } : null;
    })
    .filter((p): p is { org: string; event: string } => p !== null);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ org: string; event: string }>;
}): Promise<Metadata> {
  const { org: orgSlug, event: eventSlug } = await params;
  const event = getSeasonEventByPath(orgSlug, eventSlug);
  if (!event) return {};
  const path = event.href ?? `/${orgSlug}/${eventSlug}`;
  const where = `${formatEventDates(event)}${event.city ? ` in ${event.city}` : ""}`;
  const status = statusOf(event);
  const title = searchName(event);
  const endedSummary = event.videoIds || status === "live" || status === "upcoming" ? undefined : watchSummary(eventFormatCounts(event));
  let meta: Metadata;
  if (event.videoIds) {
    // "Pragma (ETHGlobal) — 2026 — StreamETH" (13 impressions at position
    // 6.7, 0 clicks) doesn't say there's anything to watch; lead with it.
    const counts = eventFormatCounts(event);
    const count = counts.talk + counts.clip + counts.short + counts.stream;
    const summary = watchSummary(counts);
    meta = buildMetadata({
      title: summary ? `${title}: ${summary} — StreamETH` : `${title} — StreamETH`,
      description: truncate(
        event.description ||
          `Watch ${summary ?? `${count} ${count === 1 ? "recording" : "recordings"}`} from ${event.name}, ${where}, with speakers and topics.`,
        200
      ),
      image: eventCover(event) ?? undefined,
      path,
    });
  } else if (status === "past" || (status === "recent" && endedSummary)) {
    // Once it's over, nobody is looking for live coverage any more
    // (TOKEN2049 Singapore 2026: 14 impressions at position 4.5, 0 clicks;
    // Stable Summit IV London, ended Nov 13: "stable summit london" 37
    // impressions at position 3.6, 0 clicks); say what the archive holds.
    const summary = endedSummary;
    meta = buildMetadata({
      title: summary ? `${title}: ${summary} — StreamETH` : `${title} talks & recordings — StreamETH`,
      description: truncate(
        `Watch ${summary ?? "the talks"} from ${event.name}, ${where}, with speakers and topics.`,
        200
      ),
      image: eventCover(event) ?? undefined,
      path,
    });
  } else if (status === "upcoming") {
    // "EthCC [10] Cannes 2027 — live coverage on StreamETH" (137 impressions
    // at position 5.9, 0 clicks) didn't answer when it is; lead with the
    // dates, which is what people search an upcoming event for.
    const dates = formatEventDates(event).replace(/, (\d{4})$/, (m, year) => (title.includes(year) ? "" : m));
    meta = buildMetadata({
      title: `${title} (${dates}): livestream & talks — StreamETH`,
      description: truncate(
        `${event.name} runs ${where}. Watch the livestream here as it happens, then every talk with transcripts and speakers.`,
        200
      ),
      path,
    });
  } else {
    meta = buildMetadata({
      title: `${title} — live coverage on StreamETH`,
      description: truncate(`${event.name}, ${where}: talks, streams, Shorts and reporting as it happens.`, 200),
      path,
    });
  }
  // Feed readers find the event's RSS feed from the page.
  return {
    ...meta,
    alternates: { canonical: path, types: { "application/rss+xml": `${path}/feed.xml` } },
  };
}

/** Every event's coverage page — calendar events and archive events alike.
 * Rendered per request, since what's live changes by the minute
 * (searchParams makes it dynamic; ?now= previews in development). */
export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string; event: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { org: orgSlug, event: eventSlug } = await params;
  const event = getSeasonEventByPath(orgSlug, eventSlug);
  if (!event) {
    // A StreamETH event whose recordings all went with Livepeer Studio:
    // its talks' YouTube copies, if they're on an event page.
    const copies = lostEventRedirect(orgSlug, eventSlug);
    if (copies) permanentRedirect(copies);
    // A YouTube year group without a coverage page lives at /<org>/y/<slug>;
    // its bare /<org>/<slug> form (e.g. /devconnect/devconnect-2026) gets
    // search impressions, so send it there instead of a 404.
    if (getInferredEventGroup(orgSlug, eventSlug)) {
      permanentRedirect(`/${orgSlug}/y/${encodeURIComponent(eventSlug)}`);
    }
    notFound();
  }
  const query = await searchParams;
  const path = event.href ?? `/${orgSlug}/${eventSlug}`;

  return (
    <>
      <JsonLd
        data={[
          eventJsonLd({
            name: event.name,
            path,
            description: event.description ?? undefined,
            start: event.start,
            end: event.end,
            location: event.city ?? undefined,
            image: eventCover(event) ?? undefined,
            organizer: event.channelName && event.channelHref ? { name: event.channelName, path: event.channelHref } : undefined,
          }),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            ...(event.channelName && event.channelHref ? [{ name: event.channelName, path: event.channelHref }] : []),
            { name: event.name, path },
          ]),
        ]}
      />
      <EventCoverage
        event={event}
        now={requestTime(query.now)}
        tab={parseEventTab(query.tab)}
        length={parseVideoLength(query.length)}
        day={typeof query.day === "string" ? query.day : undefined}
        playing={typeof query.v === "string" ? query.v : undefined}
      />
      <RelatedEvents event={event} />
    </>
  );
}

/** Links to the channel's other editions and to events in the same city
 * that week, so crawlers and readers can move between them. */
function RelatedEvents({ event }: { event: NonNullable<ReturnType<typeof getSeasonEventByPath>> }) {
  const { editions, nearby } = relatedEvents(event);
  if (editions.length === 0 && nearby.length === 0) return null;
  const list = (events: typeof editions) => (
    <ul className="mt-3 grid gap-2 sm:grid-cols-2">
      {events.map((e) => (
        <li key={e.key}>
          <Link href={e.href!} className="hover:underline">
            {e.name}
          </Link>
          <span className="text-sm text-neutral-500">
            {" "}
            · {formatEventDates(e)}
            {e.city ? ` · ${e.city}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <section className="mx-auto mt-10 max-w-6xl px-4 pb-10">
      {nearby.length > 0 && (
        <div className="mb-8">
          <SectionHeader title={`Also in ${event.city}`} />
          {list(nearby)}
        </div>
      )}
      {editions.length > 0 && (
        <div>
          <SectionHeader title={`More from ${event.channelName ?? "this channel"}`} href={event.channelHref ?? undefined} />
          {list(editions)}
        </div>
      )}
    </section>
  );
}
