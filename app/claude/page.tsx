import Link from "next/link";
import PageHero from "@/components/PageHero";
import { buildMetadata, SITE_URL } from "@/lib/social";
import { archiveStats } from "@/lib/videoDb";

const CONNECTOR_URL = new URL("/api/mcp/public", SITE_URL).toString();
const FEED_URL = new URL("/api/talk-of-the-day", SITE_URL).toString();
const PROMPT = "Make me a StreamETH talk-of-the-day widget";

export const metadata = buildMetadata({
  title: "Add StreamETH to Claude: Ethereum talk of the day and talk search",
  description:
    "Add StreamETH to Claude as a custom connector, then ask it for a home-screen widget with one Ethereum talk a day, or to find talks on any topic.",
  path: "/claude",
});

function Code({ children }: { children: string }) {
  return (
    <code className="block overflow-x-auto rounded-sm border border-line bg-panel px-3 py-2 font-mono text-sm text-ink">
      {children}
    </code>
  );
}

export default function ClaudePage() {
  return (
    <div className="flex flex-1 flex-col">
      <PageHero
        title="StreamETH in Claude"
        meta="A talk-of-the-day widget on your phone's home screen, and talk search, in two steps"
      />
      <div className="flex max-w-2xl flex-col gap-8 px-4 py-6 text-ink sm:px-8">
        <p className="text-ink-dim">
          StreamETH is an archive of{" "}
          {Math.floor(archiveStats().videos / 1000) * 1000}+ Ethereum talks,
          panels and livestreams with transcripts. Connect it to Claude to
          search them, or to get one talk a day on your home screen.
        </p>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">
            1. Add StreamETH as a connector
          </h2>
          <p className="text-ink-dim">
            In Claude, open{" "}
            <strong className="text-ink">Settings → Connectors</strong>, choose{" "}
            <strong className="text-ink">Add custom connector</strong>, name it
            StreamETH and paste this URL. No account or key is needed.
          </p>
          <Code>{CONNECTOR_URL}</Code>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">2. Ask for the widget</h2>
          <p className="text-ink-dim">
            In the Claude app on your phone, with the StreamETH connector on,
            ask:
          </p>
          <Code>{PROMPT}</Code>
          <p className="text-ink-dim">
            Claude builds a home-screen widget with today&apos;s talk:
            thumbnail, title, speaker and a line from the talk. It changes every
            day at midnight UTC, and tapping it opens the talk.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">More to ask</h2>
          <ul className="list-disc pl-5 text-ink-dim">
            <li>
              &ldquo;Find StreamETH talks about account abstraction.&rdquo;
            </li>
            <li>
              &ldquo;What&apos;s today&apos;s StreamETH talk of the day?&rdquo;
            </li>
          </ul>
          <p className="text-ink-dim">
            Building your own widget? Today&apos;s talk is public JSON at{" "}
            <a href={FEED_URL} className="text-accent hover:underline">
              /api/talk-of-the-day
            </a>
            . To read transcripts or report on events from Claude,{" "}
            <Link href="/connect" className="text-accent hover:underline">
              connect with your StreamETH account
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
