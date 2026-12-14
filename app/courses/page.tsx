import Link from "next/link";
import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import JsonLd from "@/components/JsonLd";
import { courseStats, listCourses } from "@/lib/courses";
import { breadcrumbJsonLd, itemListJsonLd } from "@/lib/seo";
import { buildMetadata } from "@/lib/social";

export const metadata: Metadata = buildMetadata({
  title: "Free Ethereum courses from conference talks | StreamETH",
  description:
    "Free Ethereum courses built from the best conference talks: staking, account abstraction, zero-knowledge proofs, layer 2s, MEV and AI agents, in order.",
  path: "/courses",
  fileImage: true,
});

export default function CoursesPage() {
  const courses = listCourses();

  return (
    <div className="flex flex-1 flex-col">
      <JsonLd
        data={[
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Courses", path: "/courses" },
          ]),
          itemListJsonLd(
            "StreamETH courses",
            courses.map((c) => `/courses/${c.slug}`)
          ),
        ]}
      />
      <PageHero
        title="Courses"
        meta={`${courses.length} courses`}
        description="Learn Ethereum from the people building it. Each course is a short playlist of conference talks, picked and put in order, that you can watch or listen to one after another."
      />
      <div className="flex flex-1 flex-col px-4 py-6 sm:px-8">
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((course) => {
            const cover = course.talks[0]?.video.coverImage;
            return (
              <li key={course.slug}>
                <Link
                  href={`/courses/${course.slug}`}
                  className="group flex h-full flex-col overflow-hidden rounded-sm border border-line transition-colors hover:border-accent"
                >
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cover} alt="" loading="lazy" className="aspect-video w-full object-cover" />
                  ) : (
                    <div className="aspect-video w-full bg-panel-raised" />
                  )}
                  <div className="flex flex-1 flex-col gap-2 p-4">
                    <h2 className="text-lg font-semibold leading-snug text-ink group-hover:text-accent">
                      {course.title}
                    </h2>
                    <p className="text-sm text-ink-dim">{course.summary}</p>
                    <p className="mt-auto pt-2 text-sm font-medium text-ink-faint">{courseStats(course)}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
