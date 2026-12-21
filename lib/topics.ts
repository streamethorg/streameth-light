import "server-only";
import { listTopicSummaries, topicVideos, type TopicSummary, type UnifiedVideo } from "./videoDb";
import { slugifyTopic } from "./topicVocabulary.mjs";

export { slugifyTopic };

// Topics are a curated list (lib/topicVocabulary.mjs) matched against every
// video's title at build time (scripts/build-db.mjs) and stored in the
// video_topics table.
export type Topic = TopicSummary;

/** Videos a topic page shows; bigger topics link to search for the rest. */
export const TOPIC_PAGE_LIMIT = 120;

export function listTopics(): Topic[] {
  return listTopicSummaries();
}

export function getTopicBySlug(slug: string): Topic | undefined {
  return listTopicSummaries().find((t) => t.slug === slug);
}

export function getTopicVideos(topic: Topic, limit = TOPIC_PAGE_LIMIT): UnifiedVideo[] {
  return topicVideos(topic.slug, limit);
}
