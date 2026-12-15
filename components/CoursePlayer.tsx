"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo } from "react";
import CourseTalkLink from "@/components/CourseTalkLink";
import { usePodcastPlayer, type PodcastTrack } from "@/components/PodcastPlayerProvider";
import {
  courseSignInPath,
  courseWatchPath,
  recordCourseStart,
  resetProgress,
  setTalkDone,
  useCourseProgress,
} from "@/lib/courseProgress";

export interface CoursePlayerTalk {
  id: string;
  /** YouTube video id; null for StreamETH-hosted talks. */
  youtubeId: string | null;
  title: string;
  speaker?: string;
  event: string;
  note: string;
  lengthLabel: string;
  coverImage: string | null;
}

type YoutubeTrack = Extract<PodcastTrack, { source: "youtube" }>;

function toTrack(talk: CoursePlayerTalk, slug: string): YoutubeTrack | null {
  if (!talk.youtubeId) return null;
  return {
    source: "youtube",
    id: talk.id,
    title: talk.title,
    orgName: [talk.speaker, talk.event].filter(Boolean).join(" · "),
    coverImage: talk.coverImage,
    // The Listen player links back to the video inside the course. Only
    // rendered after a click, so it never puts a ?course= URL in the HTML.
    watchUrl: courseWatchPath(talk.id, slug),
    videoId: talk.youtubeId,
  };
}

/** A course's talks in order, with listen buttons that play the whole course
 * as a queue in the audio player (each talk starts the next when it ends),
 * and per-talk progress saved to the viewer's account (signing in is needed
 * to start the course and keep progress; the talks stay open to everyone). */
export default function CoursePlayer({ slug, talks }: { slug: string; talks: CoursePlayerTalk[] }) {
  const player = usePodcastPlayer();
  const { prepareYoutube } = player;
  const progress = useCourseProgress(slug);
  const { done } = progress;
  const signedIn = progress.status === "ready";

  const tracks = useMemo(() => talks.map((t) => toTrack(t, slug)).filter((t): t is YoutubeTrack => t !== null), [talks, slug]);
  const nextTalk = talks.find((t) => !done.has(t.id) && t.youtubeId) ?? null;
  const doneCount = talks.filter((t) => done.has(t.id)).length;
  const allDone = doneCount === talks.length;
  const currentId = player.track?.id;
  const inCourse = talks.some((t) => t.id === currentId);

  // Load the talk the main button would play, so the tap can start it with
  // sound straight away (Safari and iOS need playback to start in the tap).
  const prepareId = (nextTalk ?? talks[0])?.youtubeId;
  useEffect(() => {
    if (!prepareId) return;
    const run = () => prepareYoutube(prepareId);
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(run, 1000);
    return () => window.clearTimeout(id);
  }, [prepareId, prepareYoutube]);

  const play = useCallback(
    (talk: CoursePlayerTalk) => {
      const track = toTrack(talk, slug);
      if (!track) return;
      player.playTrack(track, 0, {
        tracks,
        onFinished: (finished) => setTalkDone(slug, finished.id, true, talks.length),
      });
    },
    [player, slug, tracks, talks.length]
  );

  const mainTalk = nextTalk ?? talks.find((t) => t.youtubeId);
  const mainLabel = allDone ? "Listen again" : doneCount === 0 ? "Start the course" : "Continue";

  return (
    <div className="flex flex-col gap-6">
      {progress.status === "signed-out" ? (
        <div className="flex flex-col gap-3 rounded-sm border border-line p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-ink">Sign in to start this course and save your progress.</p>
          <Link
            href={courseSignInPath(`/courses/${slug}`)}
            className="flex h-10 shrink-0 items-center justify-center rounded-sm bg-accent px-4 text-sm font-semibold text-accent-ink hover:opacity-90"
          >
            Sign in
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-sm border border-line p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="text-sm font-medium text-ink">
              {allDone
                ? "You've finished this course."
                : doneCount === 0
                  ? `${talks.length} talks, in order.`
                  : `${doneCount} of ${talks.length} talks done.`}
              {nextTalk && doneCount > 0 && (
                <span className="text-ink-dim"> Up next: {nextTalk.title}</span>
              )}
            </p>
            <div
              className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-line"
              role="progressbar"
              aria-label="Course progress"
              aria-valuemin={0}
              aria-valuemax={talks.length}
              aria-valuenow={doneCount}
            >
              <div className="h-full bg-accent" style={{ width: `${(doneCount / talks.length) * 100}%` }} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            {signedIn && doneCount > 0 && (
              <button
                type="button"
                onClick={() => resetProgress(slug)}
                className="text-sm text-ink-dim underline-offset-2 hover:text-ink hover:underline"
              >
                Reset progress
              </button>
            )}
            {mainTalk && (
              <button
                type="button"
                disabled={!signedIn}
                onClick={() => {
                  recordCourseStart(slug);
                  play(allDone ? talks[0] : mainTalk);
                }}
                className="flex h-10 items-center gap-2 rounded-sm bg-accent px-4 text-sm font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
              >
                <PlayGlyph />
                {mainLabel}
              </button>
            )}
          </div>
        </div>
      )}

      <ol className="flex flex-col divide-y divide-line border-y border-line">
        {talks.map((talk, i) => {
          const isDone = done.has(talk.id);
          const isCurrent = inCourse && currentId === talk.id;
          const isPlaying = isCurrent && player.playing;
          return (
            <li key={talk.id} className="flex gap-3 py-4 sm:gap-4">
              <span
                className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                  isDone ? "bg-accent text-accent-ink" : "border border-line-strong text-ink-dim"
                }`}
                aria-label={isDone ? `Talk ${i + 1}, done` : `Talk ${i + 1}`}
              >
                {isDone ? "✓" : i + 1}
              </span>
              <CourseTalkLink videoId={talk.id} slug={slug} className="hidden shrink-0 sm:block">
                {talk.coverImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={talk.coverImage}
                    alt=""
                    loading="lazy"
                    className="aspect-video w-40 rounded-sm object-cover"
                  />
                ) : (
                  <div className="aspect-video w-40 rounded-sm bg-panel-raised" />
                )}
              </CourseTalkLink>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <CourseTalkLink
                  videoId={talk.id}
                  slug={slug}
                  className={`font-semibold leading-snug hover:text-accent ${isCurrent ? "text-accent" : "text-ink"}`}
                >
                  {talk.title}
                </CourseTalkLink>
                <p className="text-sm text-ink-dim">
                  {[talk.speaker, talk.event, talk.lengthLabel].filter(Boolean).join(" · ")}
                </p>
                <p className="text-sm text-ink-faint">{talk.note}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {talk.youtubeId && (
                    <button
                      type="button"
                      onClick={() => (isCurrent ? player.togglePlay() : play(talk))}
                      className="flex h-8 items-center gap-1.5 rounded-sm border border-line-strong px-3 text-sm font-medium text-ink hover:border-accent hover:text-accent"
                    >
                      {isPlaying ? <PauseGlyph /> : <PlayGlyph />}
                      {isPlaying ? "Pause" : isCurrent ? "Resume" : "Listen"}
                    </button>
                  )}
                  <CourseTalkLink
                    videoId={talk.id}
                    slug={slug}
                    className="flex h-8 items-center rounded-sm px-3 text-sm font-medium text-ink-dim hover:text-ink"
                  >
                    Watch
                  </CourseTalkLink>
                  {signedIn && (
                    <button
                      type="button"
                      onClick={() => setTalkDone(slug, talk.id, !isDone, talks.length)}
                      aria-pressed={isDone}
                      className="flex h-8 items-center rounded-sm px-3 text-sm font-medium text-ink-dim hover:text-ink"
                    >
                      {isDone ? "Mark as not done" : "Mark as done"}
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function PlayGlyph() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden="true">
      <path d="M6 4.5v11l9-5.5-9-5.5z" />
    </svg>
  );
}

function PauseGlyph() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden="true">
      <path d="M5.5 4h3v12h-3zM11.5 4h3v12h-3z" />
    </svg>
  );
}
