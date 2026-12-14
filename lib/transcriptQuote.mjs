// The one sentence of a talk worth quoting on its own: a claim or opinion
// of 12–35 words from the body of the talk, never small talk about the
// room, the slides or the speaker's laptop. Shared by the talk-of-the-day
// widget (lib/talkOfTheDay.ts) and the DB build (scripts/build-db.mjs),
// which stores it per video so picking a talk needs no transcript fetch.

const MIN_WORDS = 12;
const MAX_WORDS = 35;
/** Sentences this close to either end are intros, thanks and Q&A. */
const EDGE = 0.05;

// Filler and stage talk: about the talk itself rather than its subject.
const FILLER =
  /\b(um+|uh+|erm|hmm|you know|i mean|can you (see|hear)|my (screen|computer|laptop|slides?|mic|microphone|time)|(next|this|last|previous) slide|thank(s| you)|sorry|let me|go back|raise (your|a) hand|round of applause|kind of|sort of)\b/i;
// About the talk, the panel or the speaker rather than the subject.
const STAGE =
  /\b(going to (show|talk|walk|tell|give|share|start)|talk about|show you|today|my name|welcome|this (talk|session|presentation|panel)|presentation|screenshot|panel(ists?)?|moderat\w*|introduce|double click|over to|on stage|audience|everybody|everyone here|you guys|bird's)\b/i;
/** First person, so about the speaker or their company. */
const PERSONAL = /\b(i|i'm|i've|i'd|me|my|we|we're|we've|our|us)\b/i;
const WEAK_START =
  /^(and|so|but|or|yeah|yes|no|okay|ok|right|well|like|because|which|also|now|then|anyway|actually|basically|alright|oh|just|if|for|as|in|when|maybe|i|not|another|something|first|second|third|next|finally|therefore|of course|what's more|[a-z])\b/i;
/** A list item ("The second is …") that needs the list. */
const LIST_ITEM = /\bthe (first|second|third|fourth|other|next|last) (one|thing|is|are)\b/i;
/** Opens on a pronoun that needs the sentence before it. */
const DANGLING_START = /^(it|this|that|these|those|they|he|she|here|there)\b/i;
const CLAIM =
  /\b(is|are|will|won't|should|must|need to|needs to|can't|cannot|never|always|means|matters|the (reason|problem|key|point|goal|future|question|challenge|idea))\b/i;
const STRONG = /\b(the (reason|problem|key|point|goal|future|challenge)|should|must|important|fundamental|critical)\b/i;

/** FNV-1a, for a stable tie-break. */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** @param {string} s @returns {number} score, or -1 when it doesn't qualify */
export function quoteScore(s) {
  const words = s.split(" ").length;
  if (words < MIN_WORDS || words > MAX_WORDS) return -1;
  if (!/^[A-Z]/.test(s) || !/[.!]$/.test(s) || s.includes("?")) return -1;
  if (/[[\]♪"“”]/.test(s) || /\b(\w+) \1\b/i.test(s)) return -1;
  if (WEAK_START.test(s) || FILLER.test(s) || STAGE.test(s) || LIST_ITEM.test(s) || !CLAIM.test(s)) return -1;
  // English only: the widget and the site are in English.
  if ((s.match(/\b(the|to|of|and|is|that|it|in|for)\b/gi) ?? []).length < 2) return -1;
  let score = 2;
  if (STRONG.test(s)) score += 2;
  if (/\d/.test(s)) score += 1;
  if (words >= 16 && words <= 28) score += 1;
  if (!PERSONAL.test(s)) score += 2;
  if (/\blike\b/i.test(s)) score -= 2;
  if (DANGLING_START.test(s)) score -= 2;
  return score;
}

/**
 * The best quotable sentence in a transcript, or null when none qualifies
 * (auto-captions without punctuation never do).
 * @param {string | null | undefined} transcript
 * @returns {string | null}
 */
export function bestQuote(transcript) {
  if (!transcript) return null;
  const sentences = transcript
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim());
  const start = Math.ceil(sentences.length * EDGE);
  const end = Math.floor(sentences.length * (1 - EDGE));
  let best = null;
  let bestScore = 0;
  let bestHash = Infinity;
  for (let i = start; i < end; i++) {
    const score = quoteScore(sentences[i]);
    if (score <= 0) continue;
    const h = hash(sentences[i]);
    if (score > bestScore || (score === bestScore && h < bestHash)) {
      [best, bestScore, bestHash] = [sentences[i], score, h];
    }
  }
  return best;
}
