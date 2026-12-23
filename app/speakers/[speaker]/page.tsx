import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import VideoCard from "@/components/VideoCard";
import UnifiedVideoCard from "@/components/UnifiedVideoCard";
import Avatar from "@/components/Avatar";
import PageHero, { HeroLink } from "@/components/PageHero";
import SectionHeader from "@/components/SectionHeader";
import { listSpeakers, getSpeakerBySlug, getSpeakerSessions, mergedSpeakerSlug } from "@/lib/people";
import { getEventById, getOrgForSession } from "@/lib/data";
import { getVideosByIds, type UnifiedVideo } from "@/lib/videoDb";
import { buildMetadata } from "@/lib/social";
import { cleanVideoTitle, joinNames, speakerJsonLd, truncate } from "@/lib/seo";
import JsonLd from "@/components/JsonLd";
import { dedupeVenues, dropSessionUploads, speakerOrg } from "@/lib/speakerCore.mjs";

export function generateStaticParams() {
  return listSpeakers().map((sp) => ({ speaker: sp.slug }));
}

const TITLE_MAX = 70;

/** Their YouTube uploads, newest first, minus uploads of a listed session. */
function speakerVideos(videoIds: string[], sessions: { name?: string }[]): UnifiedVideo[] {
  return dropSessionUploads(
    sessions.map((s) => s.name ?? ""),
    getVideosByIds(videoIds)
  ).sort((a, b) => b.publishedAt - a.publishedAt);
}

/** One talk: "Name: <talk> — <venue>", since the talk says more than "1 talk"
 * (/speakers/alina-chan: 106 impressions, 0 clicks). More: "Name: N talks at
 * <venues>". Drops the venue, then truncates, to stay near 70 characters.
 * "Name (Org)" when it fits: a name alone matched people searching for
 * namesakes (alina-chan 189 impressions at 9.1, 0 clicks; 10 more speaker
 * pages in the top 10 with 0 clicks). */
function speakerPageTitle(name: string, talkTitles: string[], venues: string[], org?: string): string {
  if (org) {
    const withOrg = speakerPageTitle(`${name} (${org})`, talkTitles, venues);
    const plain = speakerPageTitle(name, talkTitles, venues);
    const generic = (t: string) => t.endsWith("…") || t.includes("Ethereum conference");
    if (withOrg.length <= TITLE_MAX && (!generic(withOrg) || generic(plain))) return withOrg;
    return plain;
  }
  if (talkTitles.length === 1) {
    const talk = cleanVideoTitle(talkTitles[0]).trim();
    if (talk && talk.toLowerCase() !== name.toLowerCase()) {
      const withVenue = venues[0] ? `${name}: ${talk} — ${venues[0]}` : "";
      if (withVenue && withVenue.length <= TITLE_MAX) return withVenue;
      return truncate(`${name}: ${talk}`, TITLE_MAX);
    }
  }
  const talks = talkTitles.length === 1 ? "talk" : "talks";
  // Two venues, else one: a long first venue ("Ethereum Cypherpunk Congress")
  // shouldn't drop the title to the generic line (/speakers/nicolas-bacca:
  // "7 Ethereum conference talks — StreamETH", position 9.4, 0 clicks).
  for (const max of [2, 1]) {
    if (venues.length === 0) break;
    const t = `${name}: ${talkTitles.length} ${talks} at ${joinNames(venues, max)}`;
    if (t.length <= TITLE_MAX) return t;
  }
  return `${name}: ${talkTitles.length} Ethereum conference ${talks} — StreamETH`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ speaker: string }>;
}): Promise<Metadata> {
  const { speaker: slug } = await params;
  const speaker = getSpeakerBySlug(slug);
  if (!speaker) return {};
  // The bio alone (e.g. /speakers/vlad-zamfir: 193 impressions, 0 clicks)
  // doesn't say there are talks to watch here; lead with the talks and where.
  // Sessions whose event record is gone still name their organizer (Vlad
  // Zamfir's and Alina Chan's Devcon 7 talks), instead of "Ethereum conferences".
  const sessions = getSpeakerSessions(speaker);
  const videos = speakerVideos(speaker.videoIds, sessions);
  const count = sessions.length + videos.length;
  const talks = count === 1 ? "talk" : "talks";
  const venues = dedupeVenues([
    ...new Set(
      sessions
        .map((s) => {
          const event = getEventById(s.eventId);
          return event?.name ?? getOrgForSession(s, event)?.name;
        })
        .concat(videos.map((v) => v.orgName))
        .filter((name): name is string => Boolean(name))
    ),
  ]);
  const org = speakerOrg(speaker.company, speaker.bio);
  const at = venues.length > 0 ? ` at ${joinNames(venues, 3)}` : " at Ethereum conferences";
  return buildMetadata({
    title: speakerPageTitle(speaker.name, [...sessions.map((s) => s.name ?? ""), ...videos.map((v) => v.title)], venues, org),
    description: truncate(
      `Watch ${count} ${talks} by ${speaker.name}${org ? ` (${org})` : ""}${at}.${speaker.bio ? ` ${speaker.bio}` : ""}`,
      200
    ),
    image: speaker.photo,
    path: `/speakers/${speaker.slug}`,
    type: "profile",
  });
}

export default async function SpeakerPage({
  params,
}: {
  params: Promise<{ speaker: string }>;
}) {
  const { speaker: slug } = await params;
  const speaker = getSpeakerBySlug(slug);
  if (!speaker) {
    const merged = mergedSpeakerSlug(slug);
    if (merged) permanentRedirect(`/speakers/${merged}`);
    notFound();
  }

  const sessions = getSpeakerSessions(speaker);
  const videos = speakerVideos(speaker.videoIds, sessions);
  const count = sessions.length + videos.length;
  const twitterHandle = speaker.twitter?.trim().replace(/^@/, "");

  return (
    <div className="flex flex-1 flex-col">
      <JsonLd
        data={speakerJsonLd({
          name: speaker.name,
          path: `/speakers/${speaker.slug}`,
          bio: speaker.bio,
          photo: speaker.photo,
          company: speaker.company,
          twitter: twitterHandle,
        })}
      />
      <PageHero
        back={{ href: "/speakers", label: "All speakers" }}
        leading={
          <Avatar
            name={speaker.name}
            photo={speaker.photo}
            className="h-16 w-16 text-xl sm:h-32 sm:w-32 sm:text-4xl"
          />
        }
        title={speaker.name}
        meta={
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {speaker.company && <span className="font-medium text-ink">{speaker.company}</span>}
            <span>
              {count} {count === 1 ? "talk" : "talks"}
            </span>
          </span>
        }
        description={speaker.bio && <p className="whitespace-pre-line">{speaker.bio}</p>}
        actions={twitterHandle && <HeroLink href={`https://x.com/${twitterHandle}`}>@{twitterHandle}</HeroLink>}
      />

      <div className="flex flex-1 flex-col gap-6 px-4 py-6 sm:px-8">
        <SectionHeader title="Talks" />
        <div className="grid grid-cols-1 gap-x-4 gap-y-10 min-[560px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {sessions.map((s) => {
            const event = getEventById(s.eventId);
            return <VideoCard key={s._id} session={s} event={event} org={getOrgForSession(s, event)} />;
          })}
          {videos.map((v) => (
            <UnifiedVideoCard key={v.id} video={v} />
          ))}
        </div>
      </div>
    </div>
  );
}
