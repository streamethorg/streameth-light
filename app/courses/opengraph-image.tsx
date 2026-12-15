import { listCourses } from "@/lib/courses";
import { OG_SIZE, renderCourseCard } from "@/lib/courseOgImage";

export const alt = "Free Ethereum courses from conference talks, on StreamETH";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  const courses = listCourses();
  const talks = courses.reduce((sum, c) => sum + c.talks.length, 0);
  return renderCourseCard({
    label: "Courses",
    title: `${courses.length} free Ethereum courses`,
    stats: `${talks} conference talks, in order`,
    footer: courses.map((c) => c.title).join(" · "),
  });
}
