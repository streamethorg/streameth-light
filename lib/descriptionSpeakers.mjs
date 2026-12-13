// Speaker names a YouTube description states outright, under a "Speaker:",
// "Speakers:" or "Panelists:" label (940 talks with no matched speaker, e.g.
// the unStable Summit panel with Samrat Lekhak, whose name gets search
// impressions but had no page). Only labelled names, never guessed ones.

const LABEL = /^[ \t]*(?:[^\w\n]{0,3}[ \t]*)?(speakers?|panelists?|panel|moderators?|moderated by|host(?:ed by)?|presented by)[ \t]*[:\-–—][ \t]*(.*)$/gim;
const URL = /https?:\/\/[^\s,]+|www\.[^\s,]+|@\w+/g;
const ROLE = /^(founder|co-?founder|ceo|cto|coo|cfo|cmo|head|director|manager|partner|lead|researcher|engineer|developer|analyst|president|vp|chair(?:man|woman)?|advisor|professor|principal|investor|moderator|host|executive|chief|general|senior|associate|member|ambassador|editor|journalist|author)$/i;
const ORG_WORD = /^(games|ventures|capital|labs?|foundation|protocol|network|finance|financial|group|markets|credit|dao|inc|ltd|llc|ag|gmbh|partners|fund|bank|exchange|wallet|summit|conference|week|university|institute|association|alliance|council|ministry|commission|studio|studios|media|digital|global|technologies|tech|solutions|systems|assets|chain|money|pay|club|team|project|edition)\.?$/i;
const FIRST_WORD_STOP = /^(can|when|how|what|why|who|is|are|will|does|do|did|should|could|would|irl|ai|web3|defi|dao|nft|ethereum|bitcoin|crypto|blockchain|building|making|beyond|inside|into|from|future|state|panel|keynote|fireside|workshop|opening|closing|welcome|intro|introduction|day|track|stage|main|live|session|talk|q&a)$/i;
const NAME_WORD = /^(?:[A-ZÀ-ÖØ-Þ][\p{L}'’.\-]*|de|da|van|von|der|den|del|la|le|bin|al|dos|du|di)$/u;
const STOP = /^(the|and|with|from|of|for|in|at|on|event|keywords?|title|topic|track|stage|day|date|time|location|session|talk|watch|follow|subscribe|join|about|panel|tba|tbd|n\/a)$/i;

function cleanCandidate(raw) {
  // A link ends the name ("Samrat Lekhak https://twitter.com/…, Growth …").
  const link = raw.search(/https?:\/\/|www\.|@\w/);
  let s = (link >= 0 ? raw.slice(0, link) : raw).replace(URL, " ").replace(/\(.*?\)|\[.*?\]/g, " ");
  // "Name, Role, Company" / "Name - Role" / "Name | Company": keep the name.
  s = s.split(/\s+[-–—|]\s+|\s*\|\s*|,|:/)[0];
  s = s.replace(/[“”"*_•·]/g, " ").replace(/\s+/g, " ").trim().replace(/[.;]+$/, "");
  // "Chris Spadafora Founder": stop at the first role word.
  const words = s.split(" ");
  const role = words.findIndex((w, i) => i >= 2 && ROLE.test(w.replace(/[^\p{L}-]/gu, "")));
  return (role > 0 ? words.slice(0, role) : words).join(" ");
}

function isName(s) {
  if (s.length < 4 || s.length > 40 || /\d/.test(s)) return false;
  const words = s.split(" ");
  if (words.length < 2 || words.length > 5) return false;
  if (STOP.test(words[0]) || FIRST_WORD_STOP.test(words[0])) return false;
  if (words.some((w) => STOP.test(w) && !/^(de|da|van|von|der|den|del|la|le|bin|al|dos|du|di)$/.test(w))) return false;
  if (!/^[A-ZÀ-ÖØ-Þ]/u.test(words[0]) || !/^[A-ZÀ-ÖØ-Þ]/u.test(words[words.length - 1])) return false;
  if (ORG_WORD.test(words[words.length - 1])) return false;
  return words.every((w) => NAME_WORD.test(w));
}

/** Names listed under speaker/panelist labels, in order, de-duplicated. */
export function speakersFromDescription(description) {
  if (!description) return [];
  const lines = description.split("\n");
  const names = [];
  const add = (raw) => {
    const n = cleanCandidate(raw);
    if (isName(n) && !names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
  };
  for (let i = 0; i < lines.length; i++) {
    LABEL.lastIndex = 0;
    const m = LABEL.exec(lines[i]);
    if (!m || /presented by|hosted by|^host$/i.test(m[1])) continue;
    const rest = m[2].trim();
    if (rest) {
      // Same line: "A, B and C" or "A & B" — unless it's one "Name, Role, Co".
      const parts = rest.replace(URL, " ").split(/\s*(?:,|;|\band\b|&|\+)\s*/);
      const asList = parts.filter((p) => isName(cleanCandidate(p)));
      if (asList.length >= 2 && asList.length === parts.filter((p) => p.trim()).length) asList.forEach(add);
      else add(rest);
    } else {
      // Label alone: one person per following line until a blank line.
      for (let j = i + 1; j < lines.length && j <= i + 12 && lines[j].trim(); j++) add(lines[j]);
    }
  }
  return names.slice(0, 8);
}
