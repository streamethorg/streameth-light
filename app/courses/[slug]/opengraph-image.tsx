import { COURSES, courseStats, getCourse } from "@/lib/courses";
import { OG_SIZE, renderCourseCard, speakerLine } from "@/lib/courseOgImage";

export const alt = "A free Ethereum course on StreamETH";
export const size = OG_SIZE;
export const contentType = "image/png";

export function generateStaticParams() {
  return COURSES.map((c) => ({ slug: c.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const course = getCourse(slug);
  if (!course) return new Response("Not found", { status: 404 });
  const speakers = speakerLine(course.talks.map((t) => t.speaker));
  return renderCourseCard({
    label: "Free course",
    title: course.title,
    stats: courseStats(course),
    footer: speakers ? `With ${speakers}` : undefined,
  });
}
