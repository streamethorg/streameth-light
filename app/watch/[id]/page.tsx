import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import SessionPlayer from "@/components/SessionPlayer";
import YoutubeSessionPlayer from "@/components/YoutubeSessionPlayer";
import VideoCard from "@/components/VideoCard";
import UnifiedVideoCard from "@/components/UnifiedVideoCard";
import SpeakerCard from "@/components/SpeakerCard";
import SaveButton from "@/components/SaveButton";
import WatchLayout from "@/components/WatchLayout";
import { actionButtonClass, DownloadIcon } from "@/components/ActionButton";
import {
  getSession,
  getEventById,
  getOrgForSession,
  getOrgForEvent,
  buildPlaybackSrc,
  getDownloadUrl,
  listAllSessions,
  relatedSessions,
} from "@/lib/data";
import { duplicateTarget, getVideoById, relatedVideos, seoDescription } from "@/lib/videoDb";
import { getFullTranscript } from "@/lib/transcriptChunks";
import { slugifyTopic } from "@/lib/topics";
import { getSessionDurationSeconds } from "@/lib/browseParams";
import { formatDateLong, formatTimecode } from "@/lib/format";
import { buildMetadata } from "@/lib/social";
import { findSpeakerSlugForName } from "@/lib/people";
import { coursesForVideo } from "@/lib/courses";
import JsonLd from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  videoJsonLd,
  cleanVideoTitle,
  videoMetaDescription,
  videoPageTitle,
  videoThumbnail,
  type JsonLd as JsonLdData,
} from "@/lib/seo";
import type { Event, Organization } from "@/lib/types";
import type { UnifiedVideo } from "@/lib/videoDb";

// YouTube-backed watch pages (`yt-<videoId>`) aren't in this list — they're
// rendered on demand instead of prerendered at build time, since there are
// 11.5k of them and they're just an iframe embed, not worth the build cost.
export const dynamicParams = true;

export function generateStaticParams() {
  return listAllSessions().map((session) => ({ id: session._id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  // Both sources live in the unified videos table, which carries the
  // speaker/event/topic context a good title and description need.
  const video = getVideoById(id);
  if (!video) return {};
  const seo = toSeoInput(video);
  const path = `/watch/${video.id}`;
  return buildMetadata({
    title: videoPageTitle(seo),
    description: videoMetaDescription(seo),
    image: videoThumbnail(video),
    path,
    type: "video.other",
    alternateMarkdown: `${path}.md`,
  });
}

function toSeoInput(video: UnifiedVideo) {
  return {
    id: video.id,
    title: video.title,
    description: seoDescription(video),
    speakers: video.speakers,
    eventName: video.eventName,
    orgName: video.orgName,
    topics: video.topics,
    publishedAt: video.publishedAt,
  };
}

function speakerPath(name: string): string | undefined {
  const slug = findSpeakerSlugForName(name);
  return slug ? `/speakers/${slug}` : undefined;
}

/** VideoObject + BreadcrumbList for a watch page. `event`/`org` are only
 * known for StreamETH-hosted sessions; `transcript` when the talk has one. */
function watchJsonLd(video: UnifiedVideo, transcript: string | null, event?: Event, org?: Organization): JsonLdData[] {
  const orgPath = org ? `/${org.slug}` : video.orgSlug ? `/${video.orgSlug}` : undefined;
  const orgName = org?.name ?? video.orgName;
  const eventPath = event && org ? `/${org.slug}/${event.slug}` : undefined;
  const crumbs = [{ name: "Home", path: "/" }];
  if (orgPath && orgName) crumbs.push({ name: orgName, path: orgPath });
  if (event && eventPath) crumbs.push({ name: event.name, path: eventPath });
  crumbs.push({ name: cleanVideoTitle(video.title), path: `/watch/${video.id}` });

  return [
    videoJsonLd({
      ...toSeoInput(video),
      source: video.source,
      coverImage: video.coverImage,
      durationSeconds: video.durationSeconds,
      contentUrl: video.contentUrl,
      transcript,
      speakerPath,
      orgPath,
      event: event
        ? {
            name: event.name,
            path: eventPath,
            start: event.start || undefined,
            end: event.end || undefined,
            location: event.location || undefined,
          }
        : undefined,
    }),
    breadcrumbJsonLd(crumbs),
  ];
}

export default async function WatchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (id.startsWith("yt-")) {
    return <YoutubeWatchPage id={id} />;
  }

  const session = getSession(id);
  if (!session) notFound();

  const event = getEventById(session.eventId);
  const org = getOrgForSession(session, event);
  const playback = buildPlaybackSrc(session);
  const related = relatedSessions(session, 12);
  const duration = getSessionDurationSeconds(session);
  const downloadUrl = getDownloadUrl(session);
  const video = getVideoById(session._id);
  // From Supabase (lib/transcriptChunks.ts), not the SQLite DB — see its
  // module comment for why transcript text lives there now. Gated on the
  // local has_transcript flag so the ~800 StreamETH videos without one
  // skip the network round-trip entirely — this page is prerendered for
  // every session at build time, so that's ~800 wasted Supabase calls
  // otherwise.
  const transcript = video?.hasTranscript ? await getFullTranscript(video.id) : null;

  return (
    <>
      {video && <JsonLd data={watchJsonLd(video, transcript, event, org)} />}
      <WatchLayout
        accentColor={event?.accentColor ?? org?.accentColor}
        orgName={org?.name}
        orgSlug={org?.slug}
        crumb={event?.name}
        crumbHref={event && org ? `/${org.slug}/${event.slug}` : undefined}
        speakerNames={(session.speakers ?? []).map((sp) => sp.name).filter(Boolean)}
        player={
          <SessionPlayer
            playback={playback}
            poster={session.coverImage}
            track={{
              source: "streameth",
              id: session._id,
              title: session.name,
              orgName: org?.name ?? "",
              coverImage: session.coverImage ?? null,
              watchUrl: `/watch/${session._id}`,
              src: playback?.src ?? "",
              type: playback?.type ?? "mp4",
            }}
          />
        }
        title={session.name}
        actions={
          <>
            <SaveButton
              videoId={session._id}
              videoSource="streameth"
              title={session.name}
              coverImage={session.coverImage ?? null}
            />
            {downloadUrl && (
              <a href={downloadUrl} download className={actionButtonClass()}>
                <DownloadIcon />
                Download
              </a>
            )}
          </>
        }
        metaLine={`${formatDateLong(session.start)}${duration ? ` · ${formatTimecode(duration)}` : ""}`}
        topics={
          session.autoLabels &&
          session.autoLabels.length > 0 && (
            <div className="flex flex-wrap gap-x-3 sm:gap-x-2">
              {session.autoLabels.map((topic) => (
                <Link
                  key={topic}
                  href={`/topics/${slugifyTopic(topic)}`}
                  className="rounded-sm py-1.5 font-medium text-accent hover:underline sm:py-0"
                >
                  #{topic.replace(/\s+/g, "")}
                </Link>
              ))}
            </div>
          )
        }
        description={session.description}
        transcript={transcript}
        speakers={
          session.speakers &&
          session.speakers.length > 0 && (
            <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
              {session.speakers.map((sp) => (
                <SpeakerCard key={sp._id} speaker={sp} compact />
              ))}
            </div>
          )
        }
        videoId={session._id}
        relatedLabel={event ? `More from ${event.name}` : org ? `More from ${org.name}` : "More like this"}
        related={related.map((s) => {
          const relatedEvent = getEventById(s.eventId);
          return (
            <VideoCard
              key={s._id}
              session={s}
              event={relatedEvent}
              org={getOrgForEvent(relatedEvent)}
              layout="compact"
            />
          );
        })}
      />
    </>
  );
}

/** "Part of the <course> course (talk 3 of 7)" — links a talk back to every
 * curated course that includes it. */
function CourseLinks({ videoId }: { videoId: string }) {
  const courses = coursesForVideo(videoId);
  if (courses.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-[14px] text-ink-dim">
      {courses.map((c) => (
        <li key={c.slug}>
          Part of the{" "}
          <Link href={`/courses/${c.slug}`} className="font-medium text-ink hover:text-accent">
            {c.title}
          </Link>{" "}
          course (talk {c.position} of {c.total})
        </li>
      ))}
    </ul>
  );
}

async function YoutubeWatchPage({ id }: { id: string }) {
  const video = getVideoById(id);
  if (!video) {
    const target = duplicateTarget(id);
    if (target) permanentRedirect(target);
    notFound();
  }

  const videoId = id.slice("yt-".length);
  const related = relatedVideos(video, 12);
  const transcript = video.hasTranscript ? await getFullTranscript(video.id) : null;

  return (
    <>
      <JsonLd data={watchJsonLd(video, transcript)} />
      <WatchLayout
        orgName={video.orgName}
        orgSlug={video.orgSlug}
        crumb={video.eventName || undefined}
        speakerNames={video.speakers}
        pinPlayer={video.format !== "short"}
        player={
          <YoutubeSessionPlayer
            videoId={videoId}
            title={video.title}
            poster={video.coverImage}
            vertical={video.format === "short"}
            track={{
              source: "youtube",
              id: video.id,
              title: video.title,
              orgName: video.orgName,
              coverImage: video.coverImage,
              watchUrl: `/watch/${video.id}`,
              videoId,
            }}
          />
        }
        title={video.title}
        actions={
          <SaveButton
            videoId={video.id}
            videoSource="youtube"
            title={video.title}
            coverImage={video.coverImage}
          />
        }
        metaLine={video.publishedAt ? formatDateLong(video.publishedAt) : undefined}
        description={video.description}
        transcript={transcript}
        speakers={
          video.speakers.length > 0 && (
            <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
              {video.speakers.map((name) => (
                <SpeakerCard key={name} speaker={{ _id: name, name }} compact />
              ))}
            </div>
          )
        }
        courses={<CourseLinks videoId={video.id} />}
        videoId={video.id}
        relatedLabel={`More from ${video.orgName}`}
        related={related.map((v) => (
          <UnifiedVideoCard key={v.id} video={v} layout="compact" />
        ))}
      />
    </>
  );
}
