import "server-only";
import { videosPublishedSince, type UnifiedVideo } from "./videoDb";
import { getFullTranscript } from "./transcriptChunks";
import { videoLink } from "./videoLink";
import { formatTimecode } from "./format";
import { SITE_URL } from "./social";

// One talk per UTC day, the same for every caller, computed from the
// archive (no table): each day ranks its candidates by a hash of the day and
// the video id and takes the first one not picked in the 7 days before —
// the Copywriter's "past highlights" rule. Days chain from ANCHOR_DAY, so
// "the 7 days before" is always the same list. A data refresh that adds a
// talk can change a future day's pick, never a past one's ranking.

const DAY_MS = 86_400_000;
/** 2026-12-01: the chain starts here (about a millisecond per day of it). */
const ANCHOR_DAY = Date.UTC(2026, 11, 1) / DAY_MS;
const NO_REPEAT_DAYS = 7;
const MIN_SECONDS = 5 * 60;
/** Prefer talks from the last 90 days; widen when there are too few. */
const WINDOWS_DAYS = [90, 365, 3650];
const MIN_POOL = 30;

/** FNV-1a: small, fast and stable across runtimes. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Recorded talks with a transcript and a thumbnail, at least 5 minutes
 * when the length is known; newest first. */
function candidates(): UnifiedVideo[] {
  const since = (ANCHOR_DAY - WINDOWS_DAYS[WINDOWS_DAYS.length - 1]) * DAY_MS;
  return videosPublishedSince(since).filter(
    (v) =>
      v.format === "talk" &&
      v.hasTranscript &&
      Boolean(v.coverImage) &&
      (v.liveStatus === null || v.liveStatus === "was_live") &&
      (v.durationSeconds === null || v.durationSeconds >= MIN_SECONDS)
  );
}

// Some uploads credit the topics their title lists ("Privacy Onchain: …,
// Zero-Knowledge Proofs and Financial Privacy") as speakers. A "name" made
// only of these words is a topic, not a person ("DeFi Dave" still counts).
const TOPIC_WORDS = new Set(
  ("privacy onchain on-chain proof proofs zero-knowledge zk financial finance " +
    "blockchain ethereum crypto defi web3 ai protocol protocols network security " +
    "data scaling layer governance identity smart contract contracts token tokens " +
    "infrastructure confidential transactions future summit panel keynote x").split(" ")
);

/** The talk's speakers, without topic phrases misread as names. */
export function talkSpeakers(v: UnifiedVideo): string[] {
  return v.speakers.filter(
    (name) => !name.split(/\s+/).every((w) => TOPIC_WORDS.has(w.toLowerCase()))
  );
}

/** Named speakers and a known length make a better widget. */
function complete(v: UnifiedVideo): boolean {
  return talkSpeakers(v).length > 0 && v.durationSeconds !== null;
}

/** A day's pool: talks published before it, from the narrowest recent
 * window that has enough of them — complete ones first. */
function poolFor(all: UnifiedVideo[], day: number): UnifiedVideo[] {
  const before = all.filter((v) => v.publishedAt < day * DAY_MS);
  for (const onlyComplete of [true, false]) {
    for (const days of WINDOWS_DAYS) {
      const pool = before.filter(
        (v) => v.publishedAt >= (day - days) * DAY_MS && (!onlyComplete || complete(v))
      );
      if (pool.length >= MIN_POOL) return pool;
    }
  }
  return before;
}

const picksByDay = new Map<number, UnifiedVideo | null>();

function pickForDay(day: number): UnifiedVideo | null {
  if (picksByDay.has(day)) return picksByDay.get(day)!;
  const all = candidates();
  const recent: string[] = [];
  let pick: UnifiedVideo | null = null;
  for (let d = Math.min(ANCHOR_DAY, day); d <= day; d++) {
    const exclude = new Set(recent.slice(-NO_REPEAT_DAYS));
    pick = null;
    let best = Infinity;
    for (const v of poolFor(all, d)) {
      if (exclude.has(v.id)) continue;
      const h = hash(`${d}:${v.id}`);
      if (h < best) [best, pick] = [h, v];
    }
    if (pick) recent.push(pick.id);
  }
  picksByDay.set(day, pick);
  return pick;
}

const FILLER = /\b(um+|uh+|you know|i mean|like,)\b/i;
const WEAK_START = /^(and|so|but|or|yeah|okay|ok|right|well|um|uh|because|which)\b/i;

/** One sentence from the middle of the transcript that reads well alone:
 * 60–180 characters, starts like a sentence, no filler words. */
export function pickQuote(transcript: string, seed: string): string | null {
  const sentences = transcript
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim());
  const start = Math.floor(sentences.length * 0.15);
  const end = Math.ceil(sentences.length * 0.85);
  let best: string | null = null;
  let bestHash = Infinity;
  for (let i = start; i < end; i++) {
    const s = sentences[i];
    if (s.length < 60 || s.length > 180) continue;
    if (!/^[A-Z]/.test(s) || !/[.!]$/.test(s)) continue;
    if (WEAK_START.test(s) || FILLER.test(s)) continue;
    const h = hash(`${seed}:${i}`);
    if (h < bestHash) [bestHash, best] = [h, s];
  }
  return best;
}

export interface TalkOfTheDay {
  date: string;
  id: string;
  title: string;
  speakers: string[];
  event: string;
  channel: string;
  publishedAt: string | null;
  thumbnail: string;
  quote: string | null;
  url: string;
  durationSeconds: number | null;
  duration: string | null;
}

export function utcDay(now = Date.now()): number {
  return Math.floor(now / DAY_MS);
}

/** Seconds until the next UTC midnight, when the pick changes. */
export function secondsUntilTomorrow(now = Date.now()): number {
  return Math.max(60, Math.ceil(((utcDay(now) + 1) * DAY_MS - now) / 1000));
}

/** Today's talk without the transcript quote (no network call): enough
 * for the homepage spot. */
export function talkOfTheDayVideo(now = Date.now()): UnifiedVideo | null {
  return pickForDay(utcDay(now));
}

export async function talkOfTheDay(now = Date.now()): Promise<TalkOfTheDay | null> {
  const day = utcDay(now);
  const v = pickForDay(day);
  if (!v) return null;
  const transcript = await getFullTranscript(v.id);
  const seconds = v.durationSeconds === null ? null : Math.round(v.durationSeconds);
  return {
    date: new Date(day * DAY_MS).toISOString().slice(0, 10),
    id: v.id,
    title: v.title,
    speakers: talkSpeakers(v),
    event: v.eventName || v.orgName,
    channel: v.orgName,
    publishedAt: v.publishedAt > 0 ? new Date(v.publishedAt).toISOString().slice(0, 10) : null,
    thumbnail: v.coverImage!,
    quote: transcript ? pickQuote(transcript, `${day}:${v.id}`) : null,
    url: new URL(videoLink(v), SITE_URL).toString(),
    durationSeconds: seconds,
    duration: seconds === null ? null : formatTimecode(seconds),
  };
}
