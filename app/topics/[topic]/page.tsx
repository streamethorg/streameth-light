import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import PageHero, { HeroLink } from "@/components/PageHero";
import UnifiedVideoCard from "@/components/UnifiedVideoCard";
import { listTopics, getTopicBySlug, getTopicVideos } from "@/lib/topics";
import { buildMetadata } from "@/lib/social";

export function generateStaticParams() {
  return listTopics().map((t) => ({ topic: t.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ topic: string }>;
}): Promise<Metadata> {
  const { topic: slug } = await params;
  const topic = getTopicBySlug(slug);
  if (!topic) return {};
  return buildMetadata({
    title: `${topic.name} — StreamETH`,
    description: `${topic.videoCount} ${topic.videoCount === 1 ? "talk" : "talks"} about ${topic.name} from Ethereum conferences and meetups in the StreamETH video archive.`,
    path: `/topics/${topic.slug}`,
  });
}

export default async function TopicPage({
  params,
}: {
  params: Promise<{ topic: string }>;
}) {
  const { topic: slug } = await params;
  const topic = getTopicBySlug(slug);
  if (!topic) notFound();

  const videos = getTopicVideos(topic);
  const searchHref = `/?topic=${encodeURIComponent(topic.name)}`;

  return (
    <div className="flex flex-1 flex-col">
      <PageHero
        back={{ href: "/topics", label: "All topics" }}
        title={topic.name}
        meta={`${topic.videoCount} ${topic.videoCount === 1 ? "talk" : "talks"}`}
        actions={
          <HeroLink href={searchHref}>
            Search within this topic
          </HeroLink>
        }
      />
      <div className="flex flex-1 flex-col px-4 py-6 sm:px-8">
        <div className="grid grid-cols-1 gap-x-4 gap-y-10 min-[560px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {videos.map((v) => (
            <UnifiedVideoCard key={v.id} video={v} />
          ))}
        </div>
        {topic.videoCount > videos.length && (
          <Link href={searchHref} className="mt-10 self-start font-medium text-accent hover:underline">
            See all {topic.videoCount} talks about {topic.name}
          </Link>
        )}
      </div>
    </div>
  );
}
