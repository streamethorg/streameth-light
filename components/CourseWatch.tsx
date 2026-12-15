"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import CourseTalkLink from "@/components/CourseTalkLink";
import { useEffect, useState, type ReactNode } from "react";
import {
  courseSignInPath,
  courseWatchPath,
  setTalkDone,
  subscribeTalkEnded,
  useCourseProgress,
} from "@/lib/courseProgress";

export interface WatchCourseTalk {
  id: string;
  title: string;
  /** "Speaker · 25:43" */
  meta: string;
  coverImage: string | null;
}

export interface WatchCourse {
  slug: string;
  title: string;
  talks: WatchCourseTalk[];
}

/** The course the viewer opened this talk from (`?course=<slug>`), if the
 * talk is in it. Read on the client, so the page HTML stays the same for
 * every visitor and can be cached. */
function useActiveCourse(courses: WatchCourse[], videoId: string): WatchCourse | null {
  const slug = useSearchParams().get("course");
  return courses.find((c) => c.slug === slug && c.talks.some((t) => t.id === videoId)) ?? null;
}

/** The sidebar: the course playlist when the talk was opened from a course,
 * else `children` (related videos). Render inside <Suspense> with the same
 * `children` as the fallback. */
export function CourseSidebar({
  courses,
  videoId,
  children,
}: {
  courses: WatchCourse[];
  videoId: string;
  children: ReactNode;
}) {
  const course = useActiveCourse(courses, videoId);
  if (!course) return <>{children}</>;
  // On phones the playlist sits under the player instead (CourseInline).
  return (
    <div className="hidden lg:block">
      <CoursePlaylist course={course} videoId={videoId} />
    </div>
  );
}

/** The same playlist under the player, on phones and tablets. */
export function CourseInline({ courses, videoId }: { courses: WatchCourse[]; videoId: string }) {
  const course = useActiveCourse(courses, videoId);
  if (!course) return null;
  return (
    <div className="mt-5 px-4 sm:px-0 lg:hidden">
      <CoursePlaylist course={course} videoId={videoId} scroll />
    </div>
  );
}

function CoursePlaylist({ course, videoId, scroll = false }: { course: WatchCourse; videoId: string; scroll?: boolean }) {
  const progress = useCourseProgress(course.slug);
  const { done } = progress;
  const signedIn = progress.status === "ready";
  const [endedId, setEndedId] = useState<string | null>(null);
  const ended = endedId === videoId;

  // When this talk finishes (video or Listen), mark it done and put the next
  // one forward.
  useEffect(() => {
    return subscribeTalkEnded((id) => {
      if (id !== videoId) return;
      setTalkDone(course.slug, id, true, course.talks.length);
      setEndedId(id);
    });
  }, [course.slug, course.talks.length, videoId]);

  const index = course.talks.findIndex((t) => t.id === videoId);
  const next = course.talks[index + 1] ?? null;
  const doneCount = course.talks.filter((t) => done.has(t.id)).length;
  const total = course.talks.length;
  const currentDone = done.has(videoId);

  return (
    <section aria-label={`${course.title} course`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-ink-dim">Course</p>
        <Link href={`/courses/${course.slug}`} className="text-[18px] font-semibold leading-snug text-ink hover:text-accent">
          {course.title}
        </Link>
        <div className="flex items-center justify-between gap-3 text-sm text-ink-dim">
          <span className="tabular-nums">
            Talk {index + 1} of {total}
            {signedIn && ` · ${doneCount} of ${total} done`}
          </span>
          {signedIn && (
            <button
              type="button"
              onClick={() => setTalkDone(course.slug, videoId, !currentDone, total)}
              aria-pressed={currentDone}
              className="shrink-0 font-medium hover:text-ink"
            >
              {currentDone ? "Mark as not done" : "Mark as done"}
            </button>
          )}
        </div>
        {signedIn ? (
          <div className="h-1 w-full overflow-hidden rounded-full bg-panel-raised" aria-hidden="true">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${(doneCount / total) * 100}%` }} />
          </div>
        ) : (
          progress.status === "signed-out" && (
            <p className="text-sm text-ink-dim">
              <Link
                href={courseSignInPath(courseWatchPath(videoId, course.slug))}
                className="font-medium text-accent hover:underline"
              >
                Sign in
              </Link>{" "}
              to start this course and save your progress.
            </p>
          )
        )}
      </div>

      <div className={`rounded-sm border p-3 ${ended ? "border-accent" : "border-line"}`}>
        {next ? (
          <div className="flex flex-col gap-3">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-ink-dim">
              {ended ? "Finished. Up next" : "Up next"}
            </p>
            <p className="line-clamp-2 font-medium leading-snug text-ink">{next.title}</p>
            <CourseTalkLink
              videoId={next.id}
              slug={course.slug}
              className="flex h-9 items-center justify-center gap-1.5 rounded-sm bg-accent px-4 text-sm font-semibold text-accent-ink hover:opacity-90"
            >
              Next talk
              <span aria-hidden="true">→</span>
            </CourseTalkLink>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="font-medium text-ink">
              {ended || doneCount === total ? "You've reached the end of the course." : "This is the last talk of the course."}
            </p>
            <Link href={`/courses/${course.slug}`} className="text-sm font-medium text-accent hover:underline">
              Back to the course
            </Link>
          </div>
        )}
      </div>

      <ol className={`flex flex-col ${scroll ? "max-h-[420px] overflow-y-auto" : ""}`}>
        {course.talks.map((talk, i) => {
          const isCurrent = talk.id === videoId;
          const isDone = done.has(talk.id);
          return (
            <li key={talk.id}>
              <CourseTalkLink
                videoId={talk.id}
                slug={course.slug}
                aria-current={isCurrent ? "page" : undefined}
                className={`flex gap-3 rounded-sm p-2 ${isCurrent ? "bg-panel-raised" : "hover:bg-panel-raised"}`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
                    isDone ? "bg-accent text-accent-ink" : isCurrent ? "border border-accent text-accent" : "border border-line-strong text-ink-dim"
                  }`}
                  aria-label={isDone ? `Talk ${i + 1}, done` : `Talk ${i + 1}`}
                >
                  {isDone ? "✓" : i + 1}
                </span>
                {talk.coverImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={talk.coverImage} alt="" loading="lazy" className="aspect-video w-24 shrink-0 rounded-sm object-cover" />
                ) : (
                  <div className="aspect-video w-24 shrink-0 rounded-sm bg-panel-raised" />
                )}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className={`line-clamp-2 text-sm font-medium leading-snug ${isCurrent ? "text-accent" : "text-ink"}`}>
                    {talk.title}
                  </span>
                  <span className="truncate text-xs text-ink-dim">
                    {isCurrent ? "Now playing" : talk.meta}
                  </span>
                </span>
              </CourseTalkLink>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
