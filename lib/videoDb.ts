import "server-only";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { lazy } from "./lazy";
import type { BrowseFilters, DurationBucket } from "./browseParams";
import type { VideoFormat } from "./videoFormat.mjs";
import { boilerplateKeys, cleanDescription } from "./descriptionCore.mjs";

export type { VideoFormat };
export type LiveStatus = "is_live" | "is_upcoming" | "was_live";

export interface UnifiedVideo {
  id: string;
  source: "streameth" | "youtube";
  title: string;
  description: string;
  orgName: string;
  orgSlug: string;
  /** StreamETH event `_id`; null for YouTube uploads. */
  eventId: string | null;
  eventName: string;
  publishedAt: number;
  durationSeconds: number | null;
  coverImage: string | null;
  watchUrl: string;
  speakers: string[];
  topics: string[];
  /** Transcript text lives in Supabase's transcript_chunks table, not here
   * — see lib/transcriptChunks.ts's getFullTranscript(). */
  hasTranscript: boolean;
  downloadUrl: string | null;
  /** Playable stream/file URL for StreamETH sessions; null for YouTube. */
  contentUrl: string | null;
  format: VideoFormat;
  /** The event page that plays it in its feed, when it belongs to a
   * season event; links prefer it over watchUrl (see videoLink). */
  feedUrl: string | null;
  /** Livestreams only: whether it's on air, scheduled, or a recording. */
  liveStatus: LiveStatus | null;
}

export interface OrgOption {
  slug: string;
  name: string;
}

interface VideoRow {
  id: string;
  source: "streameth" | "youtube";
  title: string;
  description: string;
  org_name: string;
  org_slug: string;
  event_id: string | null;
  event_name: string;
  published_at: number;
  duration_seconds: number | null;
  cover_image: string | null;
  watch_url: string;
  speakers: string;
  topics: string;
  has_transcript: number;
  download_url: string | null;
  content_url: string | null;
  format: VideoFormat;
  feed_url: string | null;
  live_status: LiveStatus | null;
}

function rowToVideo(row: VideoRow): UnifiedVideo {
  return {
    id: row.id,
    source: row.source,
    title: row.title,
    description: row.description,
    orgName: row.org_name,
    orgSlug: row.org_slug,
    eventId: row.event_id,
    eventName: row.event_name,
    publishedAt: row.published_at,
    durationSeconds: row.duration_seconds,
    coverImage: row.cover_image,
    watchUrl: row.watch_url,
    speakers: row.speakers ? row.speakers.split(", ").filter(Boolean) : [],
    topics: row.topics ? row.topics.split(", ").filter(Boolean) : [],
    hasTranscript: Boolean(row.has_transcript),
    downloadUrl: row.download_url,
    contentUrl: row.content_url,
    format: row.format,
    feedUrl: row.feed_url,
    liveStatus: row.live_status,
  };
}

const getDb = lazy(() => {
  const dbPath = join(process.cwd(), "data", "streameth.db");
  return new DatabaseSync(dbPath, { readOnly: true });
});

const boilerplateByChannel = new Map<string, Set<string>>();

/** A channel's repeated YouTube description paragraphs (promo, links
 * footer), computed once per channel per server instance (~25 ms for the
 * biggest, ETHGlobal's 3,177 uploads). */
function channelBoilerplate(orgSlug: string): Set<string> {
  let keys = boilerplateByChannel.get(orgSlug);
  if (!keys) {
    const rows = getDb()
      .prepare(`SELECT description FROM videos WHERE source = 'youtube' AND org_slug = ? AND description != ''`)
      .all(orgSlug) as { description: string }[];
    keys = boilerplateKeys(rows.map((r) => r.description));
    boilerplateByChannel.set(orgSlug, keys);
  }
  return keys;
}

/** The description search snippets, VideoObject and the video sitemap use:
 * for YouTube uploads, without the channel's boilerplate and raw links (see
 * lib/descriptionCore.mjs). StreamETH session descriptions are as written. */
export function seoDescription(video: { source: "streameth" | "youtube"; orgSlug: string; description: string }): string {
  if (video.source !== "youtube" || !video.description) return video.description;
  return cleanDescription(video.description, video.orgSlug ? channelBoilerplate(video.orgSlug) : undefined);
}

const DURATION_BOUNDS: Record<DurationBucket, [number, number]> = {
  short: [0, 4 * 60],
  medium: [4 * 60, 20 * 60],
  long: [20 * 60, Number.MAX_SAFE_INTEGER],
};

const MAX_RESULTS = 4000;

export function browseVideos(filters: BrowseFilters, limit = MAX_RESULTS): UnifiedVideo[] {
  const db = getDb();
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (filters.orgIds.length > 0) {
    where.push(`v.org_slug IN (${filters.orgIds.map(() => "?").join(",")})`);
    params.push(...filters.orgIds);
  }
  if (filters.eventIds.length > 0) {
    where.push(`v.event_id IN (${filters.eventIds.map(() => "?").join(",")})`);
    params.push(...filters.eventIds);
  }
  if (filters.speaker) {
    where.push("v.speakers LIKE ? COLLATE NOCASE");
    params.push(`%${filters.speaker}%`);
  }
  if (filters.topic) {
    where.push(
      "(v.topics LIKE ? COLLATE NOCASE OR v.id IN (SELECT video_id FROM video_topics WHERE topic_name = ? COLLATE NOCASE))"
    );
    params.push(`%${filters.topic}%`, filters.topic);
  }
  if (filters.duration) {
    const [min, max] = DURATION_BOUNDS[filters.duration];
    where.push("v.duration_seconds >= ? AND v.duration_seconds < ?");
    params.push(min, max);
  }
  if (filters.dateFrom) {
    where.push("v.published_at >= ?");
    params.push(new Date(filters.dateFrom).getTime());
  }
  if (filters.dateTo) {
    where.push("v.published_at < ?");
    params.push(new Date(filters.dateTo).getTime() + 24 * 60 * 60 * 1000);
  }

  const q = filters.q.trim();
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  if (q) {
    const rows = db
      .prepare(
        `SELECT v.* FROM videos_fts
         JOIN videos v ON v.rowid = videos_fts.rowid
         WHERE videos_fts MATCH ? ${where.length ? `AND ${where.join(" AND ")}` : ""}
         ORDER BY ${filters.sort === "newest" ? "v.published_at DESC" : filters.sort === "oldest" ? "v.published_at ASC" : "bm25(videos_fts)"}
         LIMIT ?`
      )
      .all(matchQuery(q), ...params, limit) as unknown as VideoRow[];
    return rows.map(rowToVideo);
  }

  const orderBy =
    filters.sort === "oldest"
      ? "v.published_at ASC"
      : filters.sort === "duration_desc"
      ? "v.duration_seconds DESC"
      : filters.sort === "duration_asc"
      ? "v.duration_seconds ASC"
      : "v.published_at DESC";

  const rows = db
    .prepare(`SELECT v.* FROM videos v ${whereSql} ORDER BY ${orderBy} LIMIT ?`)
    .all(...params, limit) as unknown as VideoRow[];
  return rows.map(rowToVideo);
}

/** FTS5 default syntax treats bare punctuation/quotes as query syntax — quote
 * each term so a plain user query like "vitalik's talk" doesn't throw. */
function matchQuery(q: string): string {
  return q
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => `"${term.replace(/"/g, '""')}"*`)
    .join(" ");
}

/** Video metadata for a set of ids, in no particular order — used to
 * hydrate chunk matches from lib/transcriptChunks.ts's matchChunks() with
 * title/speakers/event/etc. Missing ids are silently skipped. */
export function getVideosByIds(ids: string[]): UnifiedVideo[] {
  if (ids.length === 0) return [];
  const rows = getDb()
    .prepare(`SELECT * FROM videos WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as unknown as VideoRow[];
  return rows.map(rowToVideo);
}

/** YouTube uploads that credit speakers (matched in the title, or listed
 * under "Speakers:"/"Panelists:" in the description): their speaker pages. */
export function youtubeSpeakerCredits(): { id: string; speakers: string[] }[] {
  const rows = getDb()
    .prepare("SELECT id, speakers FROM videos WHERE source = 'youtube' AND speakers <> '' ORDER BY published_at DESC")
    .all() as unknown as { id: string; speakers: string }[];
  return rows.map((r) => ({ id: r.id, speakers: r.speakers.split(", ").filter(Boolean) }));
}

export function topTopics(limit = 16): string[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT topics FROM videos WHERE topics != ''")
    .all() as unknown as { topics: string }[];
  // Tags come from many uploaders with inconsistent casing ("ethereum" vs
  // "Ethereum"), so group case-insensitively and label each group with its
  // most common spelling — otherwise the chip row shows near-duplicates.
  const groups = new Map<string, { total: number; spellings: Map<string, number> }>();
  for (const row of rows) {
    for (const topic of row.topics.split(", ")) {
      if (!topic) continue;
      const key = topic.toLowerCase();
      const group = groups.get(key) ?? { total: 0, spellings: new Map<string, number>() };
      group.total += 1;
      group.spellings.set(topic, (group.spellings.get(topic) ?? 0) + 1);
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, limit)
    .map(({ spellings }) => [...spellings.entries()].sort((a, b) => b[1] - a[1])[0][0]);
}

export interface TopicSummary {
  name: string;
  slug: string;
  videoCount: number;
}

/** The curated topics (lib/topicVocabulary.mjs, scripts/build-db.mjs),
 * biggest first. */
export const listTopicSummaries = lazy((): TopicSummary[] => {
  const rows = getDb()
    .prepare(
      `SELECT topic_name AS name, topic_slug AS slug, COUNT(*) AS videoCount
       FROM video_topics GROUP BY topic_slug ORDER BY videoCount DESC, name ASC`
    )
    .all() as unknown as TopicSummary[];
  return rows.map((r) => ({ ...r }));
});

/** A topic's videos, newest first. */
export function topicVideos(slug: string, limit: number): UnifiedVideo[] {
  const rows = getDb()
    .prepare(
      `SELECT v.* FROM video_topics t JOIN videos v ON v.id = t.video_id
       WHERE t.topic_slug = ? ORDER BY v.published_at DESC LIMIT ?`
    )
    .all(slug, limit) as unknown as VideoRow[];
  return rows.map(rowToVideo);
}

/** The session page a YouTube copy of it redirects to (scripts/build-db.mjs). */
export function duplicateTarget(id: string): string | undefined {
  const row = getDb().prepare("SELECT target FROM youtube_duplicates WHERE id = ?").get(id) as
    | { target: string }
    | undefined;
  return row?.target;
}

/** Each talk's best quotable sentence, by video id (scripts/build-db.mjs,
 * lib/transcriptQuote.mjs); talks without one are absent. */
export const videoQuotes = lazy(() => {
  const rows = getDb().prepare("SELECT id, quote FROM video_quotes").all() as unknown as {
    id: string;
    quote: string;
  }[];
  return new Map(rows.map((r) => [r.id, r.quote]));
});

export function getVideoById(id: string): UnifiedVideo | undefined {
  const db = getDb();
  const row = db.prepare("SELECT * FROM videos WHERE id = ?").get(id) as
    | VideoRow
    | undefined;
  return row ? rowToVideo(row) : undefined;
}

/** Every video published at or after `since` (ms), newest first. */
export function videosPublishedSince(since: number): UnifiedVideo[] {
  const rows = getDb()
    .prepare("SELECT * FROM videos WHERE published_at >= ? ORDER BY published_at DESC")
    .all(since) as unknown as VideoRow[];
  return rows.map(rowToVideo);
}

export function relatedVideos(video: UnifiedVideo, limit = 12): UnifiedVideo[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM videos WHERE org_slug = ? AND id != ? ORDER BY published_at DESC LIMIT ?`
    )
    .all(video.orgSlug, video.id, limit) as unknown as VideoRow[];
  return rows.map(rowToVideo);
}

export function listChannelOptions(): OrgOption[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT DISTINCT org_slug as slug, org_name as name FROM videos WHERE org_slug != '' ORDER BY name"
    )
    .all() as unknown as OrgOption[];
  // node:sqlite rows are null-prototype objects, which RSC can't serialize
  // across the client-component boundary — copy into plain objects.
  return rows.map((r) => ({ slug: r.slug, name: r.name }));
}

export interface ChannelShelf {
  slug: string;
  name: string;
  total: number;
  /** Newest video's published_at (ms). */
  latest: number;
  videos: UnifiedVideo[];
}

/** Channels with their latest videos — the homepage's channel index.
 * Channels with only a handful of videos are skipped so a row is never a
 * lonely one-card strip. `order` picks the flagship conferences ("size") or
 * whoever published most recently ("recent"). */
export function channelShelves(
  shelves = 4,
  perShelf = 12,
  { minVideos = 12, order = "size" }: { minVideos?: number; order?: "size" | "recent" } = {}
): ChannelShelf[] {
  const db = getDb();
  const channels = db
    .prepare(
      `SELECT org_slug AS slug, org_name AS name, COUNT(*) AS total, MAX(published_at) AS latest
       FROM videos
       WHERE org_slug != ''
       GROUP BY org_slug
       HAVING SUM(cover_image IS NOT NULL) >= ?
       ORDER BY ${order === "recent" ? "latest" : "total"} DESC
       LIMIT ?`
    )
    .all(minVideos, shelves) as unknown as {
    slug: string;
    name: string;
    total: number;
    latest: number;
  }[];

  const latest = db.prepare(
    `SELECT * FROM videos WHERE org_slug = ? AND cover_image IS NOT NULL
     ORDER BY published_at DESC LIMIT ?`
  );

  return channels.map((c) => ({
    slug: c.slug,
    name: c.name,
    total: c.total,
    latest: c.latest,
    videos: (latest.all(c.slug, perShelf) as unknown as VideoRow[]).map(rowToVideo),
  }));
}

export function archiveStats(): { videos: number; channels: number; transcripts: number } {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT COUNT(*) AS videos, COUNT(DISTINCT org_slug) AS channels, SUM(has_transcript) AS transcripts FROM videos"
    )
    .get() as unknown as { videos: number; channels: number; transcripts: number };
  return { videos: row.videos, channels: row.channels, transcripts: row.transcripts ?? 0 };
}

/** A channel's videos, newest first, for its format tabs — optionally just
 * some formats (e.g. everything but Shorts for "Talks"). */
export function channelVideos(
  slug: string,
  limit: number,
  formats?: VideoFormat[]
): { videos: UnifiedVideo[]; total: number } {
  const db = getDb();
  const formatSql = formats?.length ? `AND format IN (${formats.map(() => "?").join(",")})` : "";
  const formatParams = formats ?? [];
  const rows = db
    .prepare(`SELECT * FROM videos WHERE org_slug = ? ${formatSql} ORDER BY published_at DESC LIMIT ?`)
    .all(slug, ...formatParams, limit) as unknown as VideoRow[];
  const { total } = db
    .prepare(`SELECT COUNT(*) AS total FROM videos WHERE org_slug = ? ${formatSql}`)
    .get(slug, ...formatParams) as unknown as { total: number };
  return { videos: rows.map(rowToVideo), total };
}

/** Videos from some channels published in [from, to) (ms), newest first —
 * an event's coverage while and after it runs. */
export function channelVideosBetween(
  slugs: string[],
  from: number,
  to: number,
  limit = 500
): UnifiedVideo[] {
  if (slugs.length === 0) return [];
  const rows = getDb()
    .prepare(
      `SELECT * FROM videos
       WHERE org_slug IN (${slugs.map(() => "?").join(",")}) AND published_at >= ? AND published_at < ?
       ORDER BY published_at DESC LIMIT ?`
    )
    .all(...slugs, from, to, limit) as unknown as VideoRow[];
  return rows.map(rowToVideo);
}

/** How many of a set of channels' videos per format, within [from, to). */
export function countFormatsBetween(slugs: string[], from: number, to: number): Record<VideoFormat, number> {
  const counts: Record<VideoFormat, number> = { talk: 0, clip: 0, short: 0, stream: 0 };
  if (slugs.length === 0) return counts;
  const rows = getDb()
    .prepare(
      `SELECT format, COUNT(*) AS n FROM videos
       WHERE org_slug IN (${slugs.map(() => "?").join(",")}) AND published_at >= ? AND published_at < ?
       GROUP BY format`
    )
    .all(...slugs, from, to) as unknown as { format: VideoFormat; n: number }[];
  for (const r of rows) counts[r.format] = r.n;
  return counts;
}

/** A channel's livestream that's on air right now, per the last pull. When
 * none was on air yet at the last pull (it runs hourly at best), one of its
 * scheduled streams, the main stage first: embedded by id, it plays once it
 * goes live, where YouTube's live_stream?channel= embed shows "unavailable"
 * while a channel has several streams scheduled. */
export function liveStreamForChannel(slug: string): UnifiedVideo | undefined {
  const row = getDb()
    .prepare(
      `SELECT * FROM videos WHERE org_slug = ? AND live_status IN ('is_live', 'is_upcoming')
       ORDER BY live_status = 'is_live' DESC, LOWER(title) LIKE '%main stage%' DESC, published_at DESC, id
       LIMIT 1`
    )
    .get(slug) as VideoRow | undefined;
  return row ? rowToVideo(row) : undefined;
}

export interface ChannelSummary {
  slug: string;
  name: string;
  videos: number;
  /** Newest video's published_at (ms). */
  latest: number;
}

/** Every channel with its archive size, biggest first. */
export function listChannelSummaries(): ChannelSummary[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT org_slug AS slug, org_name AS name, COUNT(*) AS videos, MAX(published_at) AS latest
       FROM videos WHERE org_slug != '' GROUP BY org_slug ORDER BY videos DESC`
    )
    .all() as unknown as ChannelSummary[];
  return rows.map((r) => ({ slug: r.slug, name: r.name, videos: r.videos, latest: r.latest }));
}

export interface SitemapVideo {
  id: string;
  source: "streameth" | "youtube";
  title: string;
  description: string;
  orgName: string;
  orgSlug: string;
  eventName: string;
  speakers: string[];
  topics: string[];
  publishedAt: number;
  durationSeconds: number | null;
  coverImage: string | null;
  contentUrl: string | null;
}

export function countVideos(): number {
  const { total } = getDb().prepare("SELECT COUNT(*) AS total FROM videos").get() as unknown as {
    total: number;
  };
  return total;
}

/** One page of the catalog in a stable order (oldest first, then id), for
 * the chunked video sitemaps. */
export function listVideosForSitemap(offset: number, limit: number): SitemapVideo[] {
  const rows = getDb()
    .prepare(
      `SELECT id, source, title, description, org_name, org_slug, event_name, speakers, topics,
              published_at, duration_seconds, cover_image, content_url
       FROM videos ORDER BY published_at ASC, id ASC LIMIT ? OFFSET ?`
    )
    .all(limit, offset) as unknown as (Omit<VideoRow, "watch_url" | "event_id" | "download_url" | "has_transcript">)[];
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    title: r.title,
    description: r.description,
    orgName: r.org_name,
    orgSlug: r.org_slug,
    eventName: r.event_name,
    speakers: r.speakers ? r.speakers.split(", ").filter(Boolean) : [],
    topics: r.topics ? r.topics.split(", ").filter(Boolean) : [],
    publishedAt: r.published_at,
    durationSeconds: r.duration_seconds,
    coverImage: r.cover_image,
    contentUrl: r.content_url,
  }));
}
