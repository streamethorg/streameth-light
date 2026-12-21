// Pure helpers for speaker page titles, shared with lib/speakerCore.test.mjs.

const ROLE =
  /\b(?:co-?\s?founder|cofounder|founder|creator|ceo|cto|coo|cso|cfo|vp|president|director|head|lead|leading|engineer|researcher|research|scientist|cryptographer|developer|dev|devrel|advisor|partner|professor|manager|maintainer|contributor|team|fellow|bd|product|growth|operations|marketing)\b/i;
const WORDS = String.raw`([\p{Lu}\d][\p{L}\p{N}_.&'’-]*(?:\s+(?:of\s+)?[\p{Lu}\d][\p{L}\p{N}_.&'’-]*){0,2})`;
// Case-insensitive title words while the org itself must stay capitalized.
const ci = (word) => word.replace(/\\.|[a-z]/g, (ch) => (ch.length > 1 ? ch : `[${ch}${ch.toUpperCase()}]`));
const EXEC = ["co-?\\s?founder", "cofounder", "founder", "creator", "ceo", "cto", "coo", "cfo", "president"].map(ci).join("|");
// "engineer at the Broad Institute" -> "Broad Institute"; "Head of Growth at
// Ethena Labs" -> "Ethena Labs", so "at" wins over "of".
const AT_ORG = new RegExp(String.raw`(?:\bat|@)\s*(?:the\s+)?${WORDS}`, "u");
// "of" only after a founder/executive title: "Co-founder of 0xPARC", not
// "Head of Partnerships" or "Trail of Bits".
const OF_ORG = new RegExp(String.raw`\b(?:${EXEC})\s+(?:and\s+\S+\s+)?of\s+(?:the\s+)?${WORDS}`, "u");
const NOT_ORG = new Set(["ethereum", "web3", "crypto", "blockchain", "defi", "the", "a", "an", "i", "it", "this", "tbd", "tba", "n/a", "na", "none", "no description", "independent", "self", "freelance", "-"]);

function cleanOrg(org) {
  const o = org?.trim().replace(/[.,'’-]+$/, "");
  if (!o || o.length < 2 || o.length > 30 || NOT_ORG.has(o.toLowerCase())) return undefined;
  // A lone job word ("Research", "Product", "CTO") is a role, not an org.
  if (!/\s/.test(o) && ROLE.test(o)) return undefined;
  // "of Business Development", "of Legal Affairs": a department, not an org.
  if (/\b(?:development|operations|partnerships|growth|marketing|engineering|research|strategy|product|affairs|relations|solutions|communications|ecosystem)$/i.test(o)) return undefined;
  return o;
}

/** Where the speaker works, for "Name (Org)" in titles: the CMS company, else
 * the org named next to a role in the bio's first sentence, else a bio that is
 * only an org or "Role, Org" ("OP Labs", "Co-Founder, Optimism"). Undefined
 * when unsure; a missing org beats a wrong one. */
export function speakerOrg(company, bio) {
  const c = cleanOrg(company);
  if (c) return c;
  const text = bio?.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  const first = text.split(/\.\s+(?=[A-Z])|\s[-–—/]\s|;|\(|,\s(?:a|an|the|which|where|focused)\s/)[0];
  for (const re of [AT_ORG, OF_ORG]) {
    const m = first.match(re);
    if (!m) continue;
    // "Privacy and Scaling Explorations" or "Université Libre de Bruxelles"
    // would be cut short.
    if (/^\s*(?:and|for|de|du|des|di|der|von|van|la|le|del)\s+\p{Lu}/u.test(first.slice(m.index + m[0].length))) return undefined;
    if (re === AT_ORG && !ROLE.test(first.slice(0, m.index))) continue;
    return cleanOrg(m[1]);
  }
  if (text.length <= 30) {
    const parts = text.replace(/\.$/, "").split(/,\s*/);
    if (parts.length === 2 && ROLE.test(parts[0])) return cleanOrg(parts[1]);
    if (parts.length === 1 && /^[A-Z0-9][\w.&'’-]*(?:\s+[A-Z0-9][\w.&'’-]*){0,2}$/.test(text) && !ROLE.test(text)) return cleanOrg(text);
  }
  return undefined;
}

/** Drops an event name that another one already says: "Devcon 7 SEA and
 * Devcon" reads as one event twice (/speakers/alina-chan). */
export function dedupeVenues(venues) {
  const lower = venues.map((v) => v.toLowerCase());
  return venues.filter((v, i) => !lower.some((o, j) => j !== i && o !== lower[i] && o.startsWith(`${lower[i]} `)));
}

const talkKey = (title) => title.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");

/** Uploads that aren't the same talk as one of the sessions. A session's
 * YouTube upload ("<talk> by <Speaker> | Devcon SEA") listed next to the
 * session doubled the talk count and hid the topic from the title
 * (/speakers/alina-chan: "2 talks at Devcon 7 SEA", 923 impressions at
 * position 3.5, 0 clicks). Short session names never match, to avoid
 * dropping a different talk that happens to start the same way.
 * @template {{ title?: string }} V
 * @param {string[]} sessionNames
 * @param {V[]} videos
 * @returns {V[]} */
export function dropSessionUploads(sessionNames, videos) {
  const keys = sessionNames.map((n) => talkKey(n ?? "")).filter((k) => k.length >= 12);
  if (keys.length === 0) return videos;
  return videos.filter((v) => {
    const key = talkKey(v.title ?? "");
    return !keys.some((k) => key.startsWith(k));
  });
}
