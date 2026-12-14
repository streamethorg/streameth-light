import Link from "next/link";
import { talkOfTheDayVideo } from "@/lib/talkOfTheDay";
import { videoLink } from "@/lib/videoLink";

/** The homepage's talk-of-the-day line: a small thumbnail and one line,
 * the same pick as /api/talk-of-the-day. */
export default function TalkOfTheDaySpot() {
  const v = talkOfTheDayVideo();
  if (!v?.coverImage) return null;
  const by = v.speakers.length ? v.speakers.slice(0, 2).join(", ") : v.eventName || v.orgName;
  return (
    <Link href={videoLink(v)} className="group flex min-w-0 items-center gap-3 text-sm">
      {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnail, any host */}
      <img
        src={v.coverImage}
        alt=""
        width={64}
        height={36}
        loading="lazy"
        className="aspect-video w-16 shrink-0 rounded-sm object-cover"
      />
      <p className="min-w-0 truncate">
        <span className="font-medium text-accent">Talk of the day</span>
        <span className="text-ink-faint"> · </span>
        <span className="text-ink group-hover:underline">{v.title}</span>
        <span className="text-ink-dim"> — {by}</span>
      </p>
    </Link>
  );
}
