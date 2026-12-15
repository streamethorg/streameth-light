"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";
import { courseWatchPath } from "@/lib/courseProgress";

/** A link to a talk inside a course. The href is the plain, canonical
 * /watch/<id> (the only URL search engines see); a normal click opens it
 * with ?course=<slug> instead, so the watch page shows the course playlist.
 * Opening in a new tab gets the plain page, with its "Part of the course"
 * link. */
export default function CourseTalkLink({
  videoId,
  slug,
  className,
  children,
  ...rest
}: {
  videoId: string;
  slug: string;
  className?: string;
  children: ReactNode;
  "aria-current"?: "page";
}) {
  const router = useRouter();
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    router.push(courseWatchPath(videoId, slug));
  }
  return (
    <Link href={`/watch/${videoId}`} onClick={onClick} className={className} {...rest}>
      {children}
    </Link>
  );
}
