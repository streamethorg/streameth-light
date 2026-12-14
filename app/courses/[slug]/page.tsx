import { notFound } from "next/navigation";
import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import JsonLd from "@/components/JsonLd";
import CoursePlayer, { type CoursePlayerTalk } from "@/components/CoursePlayer";
import { COURSES, courseStats, courseWatchPath, getCourse } from "@/lib/courses";
import { formatTimecode } from "@/lib/format";
import { absoluteUrl, breadcrumbJsonLd, isoDuration, itemListJsonLd, truncate } from "@/lib/seo";
import { SITE_NAME, SITE_URL, buildMetadata } from "@/lib/social";

export const dynamicParams = false;

export function generateStaticParams() {
  return COURSES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const course = getCourse(slug);
  if (!course) return {};
  return buildMetadata({
    title: `${course.title} — a StreamETH course`,
    description: truncate(`${courseStats(course)}. ${course.summary}`, 160),
    image: course.talks[0]?.video.coverImage ?? undefined,
    path: `/courses/${course.slug}`,
  });
}

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const course = getCourse(slug);
  if (!course) notFound();

  const path = `/courses/${course.slug}`;
  const talks: CoursePlayerTalk[] = course.talks.map(({ video, ...t }) => ({
    id: video.id,
    youtubeId: video.source === "youtube" ? video.id.replace(/^yt-/, "") : null,
    title: video.title,
    speaker: t.speaker,
    event: t.event,
    note: t.note,
    lengthLabel: video.durationSeconds ? formatTimecode(video.durationSeconds) : "",
    coverImage: video.coverImage,
    // The watch page (never a redirecting URL), opened as part of the course
    // so it shows the course playlist; its canonical stays /watch/<id>.
    href: courseWatchPath(video.id, course.slug),
    watchUrl: courseWatchPath(video.id, course.slug),
  }));
  // Structured data lists the canonical watch pages, without ?course.
  const talkPaths = talks.map((t) => `/watch/${t.id}`);

  return (
    <div className="flex flex-1 flex-col">
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Course",
            "@id": absoluteUrl(path),
            url: absoluteUrl(path),
            name: course.title,
            description: course.description,
            provider: { "@id": `${SITE_URL}/#organization`, "@type": "Organization", name: SITE_NAME, url: SITE_URL },
            isAccessibleForFree: true,
            inLanguage: "en",
            timeRequired: isoDuration(course.totalSeconds),
            hasPart: itemListJsonLd(course.title, talkPaths),
          },
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Courses", path: "/courses" },
            { name: course.title, path },
          ]),
        ]}
      />
      <PageHero
        back={{ href: "/courses", label: "All courses" }}
        title={course.title}
        meta={courseStats(course)}
        description={course.description}
      />
      <div className="flex flex-1 flex-col px-4 py-6 sm:px-8">
        <div className="max-w-4xl">
          <CoursePlayer slug={course.slug} talks={talks} />
        </div>
      </div>
    </div>
  );
}
