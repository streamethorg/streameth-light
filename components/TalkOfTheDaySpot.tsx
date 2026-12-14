import Link from "next/link";
import { talkOfTheDayVideo, talkSpeakers } from "@/lib/talkOfTheDay";

/** The homepage's talk-of-the-day line: a small thumbnail and one line,
 * the same pick as /api/talk-of-the-day, linking to the canonical watch
 * page, plus a link to the Claude setup page. */
export default function TalkOfTheDaySpot() {
  const v = talkOfTheDayVideo();
  if (!v?.coverImage) return null;
  // Skip names the title already says ("… I Kevin Jones — Kevin Jones").
  const title = v.title.toLowerCase();
  const speakers = talkSpeakers(v);
  const by = (speakers.length ? speakers.slice(0, 2) : [v.eventName || v.orgName])
    .filter((name) => name && !title.includes(name.toLowerCase()))
    .join(", ");
  return (
    <div className="flex min-w-0 items-center gap-3 text-sm">
      <Link
        href={v.watchUrl}
        className="group flex min-w-0 flex-1 items-center gap-3"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnail, any host */}
        <img
          src={v.coverImage}
          alt={v.title}
          width={64}
          height={36}
          loading="lazy"
          className="aspect-video w-16 shrink-0 rounded-sm object-cover"
        />
        <p className="min-w-0 truncate">
          <span className="font-medium text-accent">Talk of the day</span>
          <span className="text-ink-faint"> · </span>
          <span className="text-ink group-hover:underline">{v.title}</span>
          {by && <span className="text-ink-dim"> — {by}</span>}
        </p>
      </Link>
      <Link
        href="/claude"
        className="shrink-0 text-ink-dim hover:text-ink hover:underline"
      >
        Get this in Claude
      </Link>
    </div>
  );
}
