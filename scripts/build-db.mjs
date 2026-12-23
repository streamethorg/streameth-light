// Builds data/streameth.db — a single SQLite database unifying StreamETH
// sessions and tracked YouTube videos into one `videos` table with an FTS5
// full-text index, so the homepage feed and /search query one real index
// instead of two separate in-memory JS pipelines that don't agree with each
// other. Regenerated from the committed JSON exports; safe to delete and
// re-run (`pnpm build-db`) any time data/*.json changes.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { cleanAutoLabels } from "../lib/autoLabels.mjs";
import { videoFormat } from "../lib/videoFormat.mjs";
import { speakersFromDescription } from "../lib/descriptionSpeakers.mjs";
import { inCoverage } from "../lib/seasonCore.mjs";
import { bestQuote } from "../lib/transcriptQuote.mjs";
import { matchTopics, slugifyTopic, MIN_TOPIC_VIDEOS } from "../lib/topicVocabulary.mjs";
import { loadSeasonEvents } from "./seasonData.mjs";

const DATA_DIR = join(process.cwd(), "data");
const DB_PATH = join(DATA_DIR, "streameth.db");

function load(file) {
  return JSON.parse(readFileSync(join(DATA_DIR, file), "utf-8"));
}
function loadSource(file) {
  const path = join(DATA_DIR, "sources", file);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return null;
  }
}

// data/sources/youtube-transcripts/shard-NN.json (see scripts/transcript_shards.py)
// — the backfilled dataset outgrew a single committed file (~300MB at full
// backfill vs. GitHub's 100MB single-file push limit), so it's sharded by a
// hash of videoId into SHARD_COUNT files, read back here as one merged map.
const TRANSCRIPT_SHARD_COUNT = 10;
function loadTranscripts() {
  const result = { ...(loadSource("youtube-transcripts.json") ?? {}) };
  for (let i = 0; i < TRANSCRIPT_SHARD_COUNT; i++) {
    const shard = loadSource(`youtube-transcripts/shard-${String(i).padStart(2, "0")}.json`);
    if (shard) Object.assign(result, shard);
  }
  return result;
}

// lp-playback.com is the legacy short-link domain; vod-cdn.lp-playback.studio
// served every Livepeer asset (streams, thumbnails, downloads) until
// Livepeer Studio was retired in Dec 2026 — its DNS is gone and the
// playback API answers 410 "Livepeer Studio has been retired".
const DEAD_VIDEO_HOSTS = new Set(["lp-playback.com", "vod-cdn.lp-playback.studio"]);
function isDeadVideoHost(url) {
  try {
    return DEAD_VIDEO_HOSTS.has(new URL(url).hostname);
  } catch {
    return true;
  }
}
const liveUrl = (url) => (url && !isDeadVideoHost(url) ? url : null);

// The old StreamETH DigitalOcean Spaces bucket that hosted session cover
// images is gone for good (see lib/data.ts's cleanImageUrl) — strip it here
// too so the DB doesn't carry dead image URLs into the UI.
function cleanImageUrl(url) {
  if (!url || /digitaloceanspaces\.com/i.test(url)) return null;
  return liveUrl(url);
}

// Some orgs' YouTube channels re-upload the exact same recording that's
// already a StreamETH session (own Livepeer asset, own /watch page) — same
// talk, two catalog entries. Detected ~335/16.2k YouTube videos this way
// when auditing the data. Normalize + substring-match titles within the
// same org to catch it (YouTube titles are often "Talk Title - Speaker" or
// "Talk Title | EventName" rather than an exact match).
const MIN_TITLE_LEN = 12;
function normalizeTitle(t) {
  return (t || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const sessionTitlesByOrgSlug = new Map();
function isReuploadOfSession(orgSlug, rawTitle) {
  const titles = sessionTitlesByOrgSlug.get(orgSlug);
  if (!titles) return false;
  const nt = normalizeTitle(rawTitle);
  if (nt.length < MIN_TITLE_LEN) return false;
  for (const st of titles) {
    if (st.length < MIN_TITLE_LEN) continue;
    if (nt.includes(st) || st.includes(nt)) return true;
  }
  return false;
}

// Curated by hand while auditing data/organizations.json + data/sessions.json
// (2026-09) — test/dev tenants, personal test accounts, and content
// unrelated to the Ethereum ecosystem. Kept in sync by hand with the
// identical list in lib/curation.ts (this script runs via plain `node`, not
// the TS toolchain, so it can't import that file — see cleanImageUrl above
// for the same constraint).
const HIDDEN_ORG_SLUGS = new Set([
  "test",
  "pablo",
  "pablo_one",
  "pablo_test",
  "pablos_org",
  "pblvrt",
  "demo_org",
  "testy",
  "manad",
  "tanda_takon",
  "farmer",
  "supportvideos",
  "streameth_support_videos",
  "streameth",
  "letsgethai",
  "omotayo_wardaddy",
  "the_sound_of_the_crown",
  "grafica_directa_sl",
  "virtual_wingme",
  "virtual_wingmen",
  "hfdxgj",
  "pebels",
  "sebas",
  "john_pham",
  "ace_mansion",
  "scope_productions",
  "lost_laing",
  "nottv",
  "peregrinev2",
]);

function isJunkDescription(raw) {
  const d = (raw ?? "").trim().toLowerCase();
  if (!d) return true;
  if (["no description", "clip", "test", "few"].includes(d)) return true;
  if (/^video\+[a-z0-9]+$/i.test(d)) return true;
  return false;
}

const JUNK_WORDS = [
  "test", "testing", "demo", "sample", "untitled", "no name", "no title",
  "testung", "testy", "testcaps",
];
const SUFFIX_WORDS = "clip|demo|live|recording|prod|caps|bypass|export";
const JUNK_WHOLE_TITLE_RE = new RegExp(
  `^(${JUNK_WORDS.join("|")})([ _.-]+(${SUFFIX_WORDS}))?([ _.-]*\\d+)?$`,
  "i"
);

// See the identical (documented) version in lib/curation.ts.
function isJunkSession(s) {
  const t = (s.name ?? "").trim();
  if (!t) return true;
  if (/^\d+$/.test(t)) return true;
  if (/^video\+[a-z0-9]+$/i.test(t)) return true;
  if (/\.(mp4|mov|mkv|m4v)$/i.test(t)) return true;
  if (/^\d{3,5}(\s*\(\d+\))*\.[a-z0-9]+$/i.test(t)) return true;
  const bare = t.replace(/[\s_.-]+/g, " ").trim();
  if (JUNK_WHOLE_TITLE_RE.test(bare)) return true;
  if (/^test/i.test(t) && !t.includes(":") && t.split(/\s+/).length <= 6) {
    if (isJunkDescription(s.description)) return true;
  }
  if (/-Recording \d+$/i.test(t) && isJunkDescription(s.description)) return true;
  return false;
}

const organizationsRaw = load("organizations.json").filter(
  (o) => o.slug && !HIDDEN_ORG_SLUGS.has(o.slug)
);
const hiddenOrgIds = new Set(
  load("organizations.json")
    .filter((o) => o.slug && HIDDEN_ORG_SLUGS.has(o.slug))
    .map((o) => o._id)
);
const events = load("events.json").filter((e) => e.slug && !e.unlisted);
const sessions = load("sessions.json");
// Kept in its own file, keyed by session _id — see the identical note in
// lib/data.ts's getTranscripts.
const transcriptsById = load("transcripts.json");
const stages = load("stages.json");
const directory = load("directory.json").entries;
const livepeerResolved = loadSource("livepeer-resolved.json") ?? {};
const livepeerThumbnails = loadSource("livepeer-thumbnails.json") ?? {};
const livepeerDownloads = loadSource("livepeer-downloads.json") ?? {};
const youtubeVideosBySlug = loadSource("youtube-videos.json") ?? {};
const youtubeTranscripts = loadTranscripts();
// Built by scripts/extract-youtube-speakers.py — exact matches of a YouTube
// title against real speaker names already known from StreamETH's own
// sessions.json/speakers.json, not an inferred/invented name.
const youtubeSpeakersBySlug = loadSource("youtube-speakers.json") ?? {};
// pull-youtube-videos.py's --flat-playlist listing has no duration, real
// description, or tags — scripts/pull-youtube-metadata.py backfills those
// per-video via a heavier yt-dlp call, run separately (it's slow: one
// YouTube request per video) and still in progress as of writing, so this
// is partial coverage that improves as more of it finishes.
const youtubeMetadata = loadSource("youtube-metadata.json") ?? {};

function resolvedCoverImage(s) {
  const clean = cleanImageUrl(s.coverImage);
  if (clean) return clean;
  if (s.playbackId) return liveUrl(livepeerThumbnails[s.playbackId]);
  return null;
}

// The playable stream/file URL, resolved the same way as lib/data.ts's
// buildPlaybackSrc — what the video sitemap and VideoObject JSON-LD hand to
// search engines as `contentUrl`.
function resolvedContentUrl(s) {
  const videoUrl = s.videoUrl || s.playback?.videoUrl;
  if (videoUrl && !isDeadVideoHost(videoUrl)) return videoUrl;
  if (s.playbackId) return liveUrl(livepeerResolved[s.playbackId]);
  return null;
}

function resolvedDownloadUrl(s) {
  const videoUrl = s.videoUrl || s.playback?.videoUrl;
  if (videoUrl && !isDeadVideoHost(videoUrl) && videoUrl.endsWith(".mp4")) {
    return videoUrl;
  }
  if (s.playbackId) return liveUrl(livepeerDownloads[s.playbackId]);
  return null;
}

const orgById = new Map(organizationsRaw.map((o) => [o._id, o]));
const eventById = new Map(events.map((e) => [e._id, e]));
const stageById = new Map(stages.map((st) => [st._id, st]));
const directoryBySlug = new Map(directory.map((d) => [d.slug, d]));

// Literal upload-test recordings ("test", "test clip", "TEsting") — not real
// conference content, just noise left over from testing the recording setup.
const TEST_TITLE_RE = /^test(ing)?(\s+(clip|live))?$/i;
// A raw device/export filename with no real title ever set (e.g. "IMG_4887.MOV",
// "9M78AK.mp4", "1003 (1)(1).mp4") — unlike "Fund Tokenization.mp4" (a real
// title that just kept its extension), these have no recoverable talk name.
const RAW_FILENAME_RE = /^(img_\d+|[0-9a-z]{4,10}|\d+\s*(\(\d+\))*)\.(mp4|mov|mkv|m4v)$/i;

// An organizing team credited as if it were an individual speaker (e.g.
// "ETHBerlin Team", "Zuzalu Team", or the platform name "StreamETH" itself)
// — a real artifact in the source data, not a person.
function isPlaceholderSpeakerName(name) {
  const n = (name ?? "").trim();
  return /\bteam$/i.test(n) || /^streameth$/i.test(n);
}

function isJunkTitle(title) {
  const t = (title ?? "").trim();
  return TEST_TITLE_RE.test(t) || RAW_FILENAME_RE.test(t);
}

// A real title that just kept its file extension (e.g. "Fund Tokenization.mp4")
// — strip it so the display title reads like every other session's.
function cleanTitle(title) {
  const t = (title ?? "").trim();
  return t.replace(/\.(mp4|mov|mkv|m4v)$/i, "");
}

// Same fallback as lib/data.ts's sessionStart: a missing or near-zero
// start (a 1970 date) falls back to when the session record was created.
const MIN_PLAUSIBLE_START = Date.UTC(2000, 0, 1);
function sessionStart(s) {
  return s.start >= MIN_PLAUSIBLE_START ? s.start : Date.parse(s.createdAt ?? "") || s.start || 0;
}

function sessionHasVideo(s) {
  // `published: "private"` sessions are internal review copies, failed/pending
  // processing clips, or unlisted draft segments (e.g. Devcon 7 SEA alone has
  // 1,667 private sessions vs. 459 public ones, many sharing the exact same
  // generic talk title as their public counterpart) — never meant to be
  // browsable, so they're excluded regardless of whether a video URL resolved.
  if (s.published === "private") return false;
  if (isJunkTitle(s.name)) return false;
  return Boolean(resolvedContentUrl(s));
}

// A public, real talk whose only video was on a dead host (Livepeer Studio,
// above) — no longer listed, but its /watch page redirects to a YouTube
// copy of the same talk when there is one (see deadSessionRedirects).
function isDeadSession(s) {
  if (s.published === "private" || isJunkTitle(s.name) || sessionHasVideo(s)) return false;
  if (hiddenOrgIds.has(s.organizationId) || isJunkSession(s)) return false;
  return Boolean(s.videoUrl || s.playback?.videoUrl || s.playbackId);
}

if (existsSync(DB_PATH)) unlinkSync(DB_PATH);
const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE organizations (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    logo TEXT
  );

  CREATE TABLE videos (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL CHECK (source IN ('streameth','youtube')),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    org_id TEXT,
    org_name TEXT NOT NULL DEFAULT '',
    org_slug TEXT NOT NULL DEFAULT '',
    event_id TEXT,
    event_name TEXT NOT NULL DEFAULT '',
    published_at INTEGER NOT NULL DEFAULT 0,
    duration_seconds REAL,
    cover_image TEXT,
    watch_url TEXT NOT NULL,
    speakers TEXT NOT NULL DEFAULT '',
    topics TEXT NOT NULL DEFAULT '',
    has_transcript INTEGER NOT NULL DEFAULT 0,
    download_url TEXT,
    content_url TEXT,
    -- lib/videoFormat.mjs: 'short' | 'clip' | 'talk' | 'stream'
    format TEXT NOT NULL,
    -- The event page that plays it in its feed (/<channel>/<event>?v=<id>),
    -- when the video belongs to a season event; else NULL and links fall
    -- back to watch_url.
    feed_url TEXT,
    -- yt-dlp live_status for /streams entries: 'is_live' | 'is_upcoming' |
    -- 'was_live' | NULL
    live_status TEXT
  );

  CREATE INDEX idx_videos_org ON videos(org_id);
  CREATE INDEX idx_videos_event ON videos(event_id);
  CREATE INDEX idx_videos_published ON videos(published_at);
  CREATE INDEX idx_videos_duration ON videos(duration_seconds);
  CREATE INDEX idx_videos_format ON videos(format);
  CREATE INDEX idx_videos_org_slug_published ON videos(org_slug, published_at);

  -- Contentless (content=''): only the search index is stored, not a second
  -- copy of every column. Transcript text lives in Supabase's
  -- transcript_chunks table (see lib/transcriptChunks.ts) instead of here —
  -- storing it in this DB at all, even just for the FTS index, is what
  -- pushed it past Vercel's 250 MB function size limit as the backfill grew.
  -- Each row's rowid is its videos.rowid; queries join on that.
  CREATE VIRTUAL TABLE videos_fts USING fts5(
    title,
    description,
    speakers,
    topics,
    org_name,
    event_name,
    content=''
  );
`);

// Each talk's best quotable sentence (lib/transcriptQuote.mjs), for the
// talk-of-the-day widget: picked here, where the transcripts are, so the
// daily pick needs no transcript fetch. Talks with no good sentence have no row.
db.exec(`CREATE TABLE video_quotes (id TEXT PRIMARY KEY, quote TEXT NOT NULL)`);
const insertQuote = db.prepare("INSERT OR IGNORE INTO video_quotes (id, quote) VALUES (?, ?)");
function storeQuote(id, transcript) {
  const quote = bestQuote(transcript);
  if (quote) insertQuote.run(id, quote);
}

for (const o of organizationsRaw) {
  db.prepare(
    "INSERT INTO organizations (id, slug, name, logo) VALUES (?, ?, ?, ?)"
  ).run(o._id, o.slug, o.name, o.logo ?? null);
}

const insertVideo = db.prepare(`
  INSERT INTO videos (
    id, source, title, description, org_id, org_name, org_slug, event_id,
    event_name, published_at, duration_seconds, cover_image, watch_url,
    speakers, topics, has_transcript, download_url, content_url, format,
    feed_url, live_status
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertFts = db.prepare(`
  INSERT INTO videos_fts (rowid, title, description, speakers, topics, org_name, event_name)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

// Season events by channel, to send each recording to the event page whose
// feed it belongs to — same channel, uploaded within the event's coverage
// window (lib/seasonCore.mjs). The newest matching edition wins.
const seasonEventsByChannel = new Map();
for (const event of loadSeasonEvents().events) {
  if (!event.channelSlug || !event.href) continue;
  const list = seasonEventsByChannel.get(event.channelSlug) ?? [];
  list.push(event);
  seasonEventsByChannel.set(event.channelSlug, list);
}
for (const list of seasonEventsByChannel.values()) list.sort((a, b) => b.from - a.from);
// Recordings pinned to an event (data/event-video-pins.json, uploaded
// outside its coverage window) play in that event's feed.
const pinnedHref = new Map();
{
  const pinsPath = join(process.cwd(), "data", "event-video-pins.json");
  const pins = existsSync(pinsPath) ? JSON.parse(readFileSync(pinsPath, "utf-8")) : {};
  const hrefByKey = new Map(loadSeasonEvents().events.filter((e) => e.href).map((e) => [e.key, e.href]));
  for (const [key, ids] of Object.entries(pins)) {
    const href = hrefByKey.get(key);
    if (!href || !Array.isArray(ids)) continue;
    for (const id of ids) pinnedHref.set(id, href);
  }
}
let feedLinkedCount = 0;
function feedUrlFor(channelSlug, publishedAt, id) {
  const pinned = pinnedHref.get(id);
  if (pinned) {
    feedLinkedCount++;
    return `${pinned}?v=${encodeURIComponent(id)}`;
  }
  if (!channelSlug || !publishedAt) return null;
  const event = seasonEventsByChannel.get(channelSlug)?.find((e) => inCoverage(e, publishedAt));
  if (!event) return null;
  feedLinkedCount++;
  return `${event.href}?v=${encodeURIComponent(id)}`;
}

let streamethCount = 0;
const seenIds = new Set();
for (const s of sessions) {
  if (!sessionHasVideo(s)) continue;
  if (hiddenOrgIds.has(s.organizationId) || isJunkSession(s)) continue;
  if (seenIds.has(s._id)) {
    console.warn(`Skipping duplicate session id: ${s._id}`);
    continue;
  }
  seenIds.add(s._id);
  const event = eventById.get(s.eventId);
  const org = event ? orgById.get(event.organizationId) : orgById.get(s.organizationId);
  const stage = stageById.get(s.stageId);
  const speakerList = (s.speakers ?? []).filter((sp) => !isPlaceholderSpeakerName(sp.name));

  if (org?.slug && s.name) {
    const list = sessionTitlesByOrgSlug.get(org.slug) ?? [];
    list.push(normalizeTitle(s.name));
    sessionTitlesByOrgSlug.set(org.slug, list);
  }

  // Display columns stay clean (just names / autoLabels) — the FTS index
  // below is separately enriched with everything else we know how to
  // extract (speaker bios, track/talk type, stage, event & org context) so
  // a query can match on it without it cluttering the video card/detail UI.
  const speakerNames = speakerList.map((sp) => sp.name).filter(Boolean).join(", ");
  const topicsDisplay = cleanAutoLabels(s.autoLabels).join(", ");
  const description = [s.description, s.aiDescription].filter(Boolean).join(" ");
  const duration =
    s.playback?.duration ??
    (s.start && s.end && s.end > s.start ? (s.end - s.start) / 1000 : null);
  const transcript = transcriptsById[s._id]?.text ?? "";

  const speakerSearchText = speakerList
    .map((sp) => [sp.name, sp.company, sp.bio].filter(Boolean).join(" — "))
    .join(" | ");
  const track = Array.isArray(s.track) ? s.track.join(", ") : s.track;
  const topicsSearchText = [topicsDisplay, track, s.talkType, stage?.name]
    .filter(Boolean)
    .join(", ");
  const descriptionSearchText = [
    description,
    event?.description,
    event?.location,
    org?.description,
    org?.location,
  ]
    .filter(Boolean)
    .join(" ");

  const { lastInsertRowid: streamethRowid } = insertVideo.run(
    s._id,
    "streameth",
    cleanTitle(s.name),
    description,
    org?._id ?? null,
    org?.name ?? "",
    org?.slug ?? "",
    event?._id ?? null,
    event?.name ?? s.eventSlug ?? "",
    sessionStart(s),
    duration,
    resolvedCoverImage(s),
    `/watch/${s._id}`,
    speakerNames,
    topicsDisplay,
    transcript ? 1 : 0,
    resolvedDownloadUrl(s),
    resolvedContentUrl(s),
    videoFormat({ source: "streameth" }),
    feedUrlFor(org?.slug ?? "", sessionStart(s), s._id),
    null
  );
  insertFts.run(
    streamethRowid,
    cleanTitle(s.name),
    descriptionSearchText,
    speakerSearchText,
    topicsSearchText,
    org?.name ?? "",
    event?.name ?? ""
  );
  storeQuote(s._id, transcript);
  streamethCount++;
}

// meta.upload_date is "YYYYMMDD" — the only date a /shorts listing entry gets.
function uploadDateMs(meta) {
  const d = meta?.upload_date;
  if (!d || !/^\d{8}$/.test(d)) return 0;
  return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));
}

const formatCounts = {};
let youtubeCount = 0;
let youtubeDupeCount = 0;
let youtubeReuploadCount = 0;
let youtubeCrossOrgCount = 0;

// The same recording on another org's channel (the "devcon" YouTube channel
// re-uploads Devcon 7 talks that are StreamETH sessions under devcon_7_sea):
// an exact title and a duration within 30s. Its /watch/yt-<id> page split
// search signals with the session's page, so it redirects there instead
// (youtube_duplicates; app/watch/[id]/page.tsx).
db.exec(`CREATE TABLE youtube_duplicates (id TEXT PRIMARY KEY, target TEXT NOT NULL)`);
const insertDuplicate = db.prepare("INSERT OR IGNORE INTO youtube_duplicates (id, target) VALUES (?, ?)");
const sessionsByExactTitle = new Map();
for (const r of db.prepare("SELECT title, duration_seconds, watch_url FROM videos WHERE source = 'streameth'").all()) {
  const t = normalizeTitle(r.title);
  if (t.length < 20 || !r.duration_seconds) continue;
  if (!sessionsByExactTitle.has(t)) sessionsByExactTitle.set(t, []);
  sessionsByExactTitle.get(t).push(r);
}
function crossOrgSessionCopy(title, duration) {
  if (!duration) return undefined;
  return sessionsByExactTitle.get(normalizeTitle(title))?.find((r) => Math.abs(r.duration_seconds - duration) <= 30);
}
// The same talk uploaded twice as two YouTube videos (the "devcon" channel
// has 2wRdNrWMcuc and B1oh1WrU-7g, Chainlink has 6jI8BAE-Nww and
// IAQdM3TcYkI): two /watch/yt-<id> pages with one title split clicks and
// links, and Google indexes neither well ("ticket crypto": 159 impressions
// across the pair, 0 clicks). Same exact title and the same length (within
// 2s for clips under 5 minutes, 30s otherwise) is one recording; the copy
// with a transcript, else more views, else the first listed keeps the page
// and the others redirect to it (youtube_duplicates).
const sameRecording = (a, b) => Math.abs(a - b) <= (Math.min(a, b) < 300 ? 2 : 30);
const youtubeCopyKeeper = new Map();
{
  const seen = new Set();
  const byTitle = new Map();
  for (const [channelSlug, videos] of Object.entries(youtubeVideosBySlug)) {
    for (const v of videos) {
      if (seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      const duration = youtubeMetadata[v.videoId]?.duration ?? v.duration;
      const title = normalizeTitle(v.title);
      if (!duration || title.length < 20) continue;
      if (isReuploadOfSession(channelSlug, v.title) || crossOrgSessionCopy(v.title, duration)) continue;
      if (!byTitle.has(title)) byTitle.set(title, []);
      byTitle.get(title).push({ videoId: v.videoId, duration });
    }
  }
  const rank = (c) => [youtubeTranscripts[c.videoId] ? 1 : 0, youtubeMetadata[c.videoId]?.view_count ?? 0];
  const better = (a, b) => {
    const [ra, rb] = [rank(a), rank(b)];
    return ra[0] !== rb[0] ? ra[0] > rb[0] : ra[1] > rb[1];
  };
  for (const copies of byTitle.values()) {
    const clusters = [];
    for (const c of copies) {
      const cluster = clusters.find((k) => sameRecording(k[0].duration, c.duration));
      if (cluster) cluster.push(c);
      else clusters.push([c]);
    }
    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      const keeper = cluster.reduce((best, c) => (better(c, best) ? c : best));
      for (const c of cluster) if (c !== keeper) youtubeCopyKeeper.set(c.videoId, keeper.videoId);
    }
  }
}
let youtubeSameTalkCount = 0;
// The same video occasionally turns up under more than one discovered
// channel slug (shared/cross-posted uploads) — keep the first occurrence.
const seenVideoIds = new Set();
for (const [channelSlug, videos] of Object.entries(youtubeVideosBySlug)) {
  const entry = directoryBySlug.get(channelSlug);
  const orgName = entry?.name ?? channelSlug;
  for (const v of videos) {
    if (seenVideoIds.has(v.videoId)) {
      youtubeDupeCount++;
      continue;
    }
    if (isReuploadOfSession(channelSlug, v.title)) {
      youtubeReuploadCount++;
      continue;
    }
    const copyOf = crossOrgSessionCopy(v.title, youtubeMetadata[v.videoId]?.duration ?? v.duration);
    if (copyOf) {
      insertDuplicate.run(`yt-${v.videoId}`, copyOf.watch_url);
      seenVideoIds.add(v.videoId);
      youtubeCrossOrgCount++;
      continue;
    }
    const keeper = youtubeCopyKeeper.get(v.videoId);
    if (keeper) {
      insertDuplicate.run(`yt-${v.videoId}`, `/watch/yt-${keeper}`);
      seenVideoIds.add(v.videoId);
      youtubeSameTalkCount++;
      continue;
    }
    seenVideoIds.add(v.videoId);
    const meta = youtubeMetadata[v.videoId];
    const transcript = youtubeTranscripts[v.videoId] ?? "";
    // A midnight-UTC listing date is yt-dlp's "N years ago" approximation
    // (it moved forward a day on every refresh); the exact upload date wins.
    const listedAt = v.publishedAt ? new Date(v.publishedAt).getTime() : 0;
    const publishedAt = (listedAt % 86_400_000 === 0 && uploadDateMs(meta)) || listedAt;
    const id = `yt-${v.videoId}`;
    const description = meta?.description || v.description || "";
    const duration = meta?.duration ?? v.duration ?? null;
    const format = videoFormat({
      source: "youtube",
      tab: v.tab,
      liveStatus: v.liveStatus,
      durationSeconds: duration,
    });
    formatCounts[format] = (formatCounts[format] ?? 0) + 1;
    const topics = [...(meta?.tags ?? []), ...(meta?.categories ?? [])].join(", ");
    const descriptionSearchText = [description, entry?.location].filter(Boolean).join(" ");
    // Known speakers matched in the title first; otherwise the names the
    // description lists under a "Speakers:"/"Panelists:" label.
    const matchedSpeakers = youtubeSpeakersBySlug[channelSlug]?.[v.videoId] ?? [];
    const speakerNames = (matchedSpeakers.length ? matchedSpeakers : speakersFromDescription(description)).join(", ");

    const { lastInsertRowid: youtubeRowid } = insertVideo.run(
      id,
      "youtube",
      v.title ?? "",
      description,
      null,
      orgName,
      channelSlug,
      null,
      "",
      publishedAt,
      duration,
      v.thumbnail ?? null,
      `/watch/${id}`,
      speakerNames,
      topics,
      transcript ? 1 : 0,
      null,
      null,
      format,
      feedUrlFor(channelSlug, publishedAt, id),
      v.liveStatus ?? null
    );
    insertFts.run(youtubeRowid, v.title ?? "", descriptionSearchText, speakerNames, topics, orgName, "");
    storeQuote(id, transcript);
    youtubeCount++;
  }
}

// Talks that only lived on Livepeer Studio (isDeadSession) aren't listed,
// but their old /watch/<id> links redirect to the talk's YouTube upload when
// one is unambiguous: same channel and title (isReuploadOfSession's rule),
// or the same exact title on another channel; when both lengths are known
// they must also match (sameRecording). Stored with the YouTube duplicates,
// which app/watch/[id]/page.tsx already follows.
const youtubeByOrg = new Map();
const youtubeByExactTitle = new Map();
for (const r of db.prepare("SELECT id, title, org_slug, duration_seconds FROM videos WHERE source = 'youtube'").all()) {
  const v = { id: r.id, title: normalizeTitle(r.title), duration: r.duration_seconds };
  if (!youtubeByOrg.has(r.org_slug)) youtubeByOrg.set(r.org_slug, []);
  youtubeByOrg.get(r.org_slug).push(v);
  if (!youtubeByExactTitle.has(v.title)) youtubeByExactTitle.set(v.title, []);
  youtubeByExactTitle.get(v.title).push(v);
}
function youtubeCopyOfDeadSession(s, orgSlug) {
  const title = normalizeTitle(s.name);
  if (title.length < MIN_TITLE_LEN) return undefined;
  const duration = s.playback?.duration ?? (s.start && s.end && s.end > s.start ? (s.end - s.start) / 1000 : null);
  const fits = (v) => !duration || !v.duration || sameRecording(duration, v.duration);
  const sameOrg = (youtubeByOrg.get(orgSlug) ?? []).filter(
    (v) => v.title.length >= MIN_TITLE_LEN && (v.title.includes(title) || title.includes(v.title)) && fits(v)
  );
  const exact = sameOrg.filter((v) => v.title === title);
  if (exact.length === 1) return exact[0].id;
  if (sameOrg.length === 1) return sameOrg[0].id;
  if (sameOrg.length) return undefined;
  if (title.length < 20 || !duration) return undefined;
  const elsewhere = (youtubeByExactTitle.get(title) ?? []).filter((v) => v.duration && sameRecording(duration, v.duration));
  return elsewhere.length === 1 ? elsewhere[0].id : undefined;
}
let deadSessionCount = 0;
let deadSessionRedirectCount = 0;
for (const s of sessions) {
  if (!isDeadSession(s) || seenIds.has(s._id)) continue;
  seenIds.add(s._id);
  deadSessionCount++;
  const event = eventById.get(s.eventId);
  const org = event ? orgById.get(event.organizationId) : orgById.get(s.organizationId);
  const copy = youtubeCopyOfDeadSession(s, org?.slug ?? "");
  if (!copy) continue;
  insertDuplicate.run(s._id, `/watch/${copy}`);
  deadSessionRedirectCount++;
}

// /topics: each listed video's curated topics (lib/topicVocabulary.mjs),
// matched from its title. Topics with too few videos are left out.
db.exec(`
  CREATE TABLE video_topics (topic_slug TEXT NOT NULL, topic_name TEXT NOT NULL, video_id TEXT NOT NULL);
  CREATE INDEX idx_video_topics_slug ON video_topics(topic_slug);
  CREATE INDEX idx_video_topics_video ON video_topics(video_id);
`);
const videosByTopic = new Map();
for (const r of db.prepare("SELECT id, title FROM videos").all()) {
  for (const name of matchTopics(r.title)) {
    if (!videosByTopic.has(name)) videosByTopic.set(name, []);
    videosByTopic.get(name).push(r.id);
  }
}
const insertTopic = db.prepare("INSERT INTO video_topics (topic_slug, topic_name, video_id) VALUES (?, ?, ?)");
let topicCount = 0;
for (const [name, ids] of videosByTopic) {
  if (ids.length < MIN_TOPIC_VIDEOS) continue;
  topicCount++;
  for (const id of ids) insertTopic.run(slugifyTopic(name), name, id);
}

db.exec("PRAGMA optimize;");
db.close();

console.log(`Built ${DB_PATH}`);
console.log(`  streameth videos: ${streamethCount}`);
console.log(
  `  youtube videos:   ${youtubeCount} (skipped ${youtubeDupeCount} cross-channel dupes, ${youtubeReuploadCount} re-uploads of a StreamETH session, ${youtubeCrossOrgCount} copies of another org's session, ${youtubeSameTalkCount} second uploads of the same talk)`
);
console.log(`  total:            ${streamethCount + youtubeCount}`);
console.log(`  topics:           ${topicCount}`);
console.log(
  `  dead-host talks:  ${deadSessionCount} unlisted, ${deadSessionRedirectCount} redirect to a YouTube copy`
);
console.log(`  in an event feed: ${feedLinkedCount}`);
console.log(
  `  youtube formats:  ${Object.entries(formatCounts)
    .map(([f, n]) => `${n} ${f}`)
    .join(", ")}`
);
