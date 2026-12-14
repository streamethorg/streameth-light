import "server-only";
import editorPicks from "@/data/digest-picks.json";
import { newTalksSince, type NewTalksGroup } from "./events";
import { upcomingEvents, type SeasonEvent } from "./season";
import { listRecentStories, type Story } from "./stories";
import { SITE_NAME } from "./social";
import { absolute, emailLayout, escapeHtml } from "./email";
import { getVideoById, type UnifiedVideo } from "./videoDb";
import { videoLink } from "./videoLink";

/** One issue of the weekly digest: the editor's picks (data/digest-picks.json,
 * written each week by the newsletter editor), the Reporter's stories, what's
 * coming up, and a line per event for everything else. Weeks without an
 * editor's file fall back to picks made from the week's uploads. */

const DAY = 24 * 60 * 60 * 1000;
const MAX_PICKS = 6;
const AUTO_PICKS_PER_EVENT = 2;
const MAX_STORIES = 3;
const MAX_UPCOMING = 4;
const UPCOMING_WINDOW = 45 * DAY;
const MAX_MORE_EVENTS = 8;

interface EditorFile {
  /** Monday the issue belongs to, "YYYY-MM-DD"; used for the 7 days after. */
  week: string;
  subject?: string;
  intro?: string;
  picks: { videoId: string; why: string }[];
}

export interface Pick {
  video: UnifiedVideo;
  why: string;
}

export interface DigestIssue {
  subject: string;
  intro: string;
  picks: Pick[];
  stories: Story[];
  upcoming: SeasonEvent[];
  more: NewTalksGroup[];
  talks: number;
  editorPicked: boolean;
}

function currentEditorFile(now: number): EditorFile | null {
  const file = editorPicks as EditorFile;
  const start = Date.parse(`${file.week}T00:00:00Z`);
  if (!Number.isFinite(start) || now < start || now >= start + 7 * DAY) return null;
  return file;
}

function firstSentence(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l.length > 40 && !/^https?:\/\//.test(l)) ?? "";
  const sentence = line.match(/^.{40,200}?[.!?](\s|$)/)?.[0].trim() ?? (line.length <= 200 ? line : "");
  return sentence;
}

/** Without an editor: real talks (not shorts or full-day streams) with named
 * speakers first, at most two per event, so one busy channel can't fill the issue. */
function autoPicks(groups: NewTalksGroup[]): Pick[] {
  const ranked = groups.flatMap((g) =>
    g.videos
      .filter((v) => v.format === "talk")
      .sort((a, b) => Number(b.speakers.length > 0) - Number(a.speakers.length > 0) || Number(b.hasTranscript) - Number(a.hasTranscript))
      .slice(0, AUTO_PICKS_PER_EVENT)
  );
  ranked.sort((a, b) => Number(b.speakers.length > 0) - Number(a.speakers.length > 0) || b.publishedAt - a.publishedAt);
  return ranked.slice(0, MAX_PICKS).map((video) => ({ video, why: firstSentence(video.description) }));
}

export async function buildIssue(now = Date.now()): Promise<DigestIssue> {
  const since = now - 7 * DAY;
  const groups = newTalksSince(since);
  const talks = groups.reduce((n, g) => n + g.videos.length, 0);

  const editor = currentEditorFile(now);
  const picks: Pick[] = editor
    ? editor.picks.flatMap((p) => {
        const video = getVideoById(p.videoId);
        return video ? [{ video, why: p.why }] : [];
      })
    : autoPicks(groups);

  // A failed stories read shouldn't hold up the issue.
  const stories = (await listRecentStories(12).catch((err) => (console.error("[digest] stories read failed:", err), [] as Story[])))
    .filter((s) => Date.parse(s.writtenAt) >= since)
    .slice(0, MAX_STORIES);
  const upcoming = upcomingEvents(now, 20)
    .filter((e) => e.from < now + UPCOMING_WINDOW)
    .slice(0, MAX_UPCOMING);
  const pickedIds = new Set(picks.map((p) => p.video.id));
  const more = groups
    .filter((g) => g.videos.some((v) => v.format === "talk" && !pickedIds.has(v.id)))
    .slice(0, MAX_MORE_EVENTS);

  const lead = picks[0] && displayTitle(picks[0].video);
  const subject =
    editor?.subject ??
    (lead ? `${lead.length > 70 ? `${lead.slice(0, 67)}…` : lead} and this week's best talks` : `This week on ${SITE_NAME}`);
  const intro =
    editor?.intro ??
    (picks.length
      ? `${talks} new ${talks === 1 ? "talk" : "talks"} landed on ${SITE_NAME} this week. Here are the ones worth your time.`
      : `A quiet week for uploads; here's what our newsroom wrote and what's coming up.`);

  return { subject, intro, picks, stories, upcoming, more, talks, editorPicked: Boolean(editor) };
}

/** True when there's something to send: picks, or at least a story. */
export function issueHasContent(issue: DigestIssue): boolean {
  return issue.picks.length > 0 || issue.stories.length > 0;
}

// ── Rendering ───────────────────────────────────────────────────────────

const INK = "#140f2e";
const DIM = "#55516b";
const FAINT = "#827e97";
const ACCENT = "#6426ef";
const LINE = "#e6e4ee";

function section(title: string, body: string): string {
  return `<div style="padding:20px 0 4px;border-top:1px solid ${LINE};margin-top:12px">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${ACCENT}">${title}</p>
${body}</div>`;
}

function eventDates(e: SeasonEvent): string {
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  if (e.start === e.end) return fmt(e.start, { day: "numeric", month: "short" });
  return e.start.slice(0, 7) === e.end.slice(0, 7)
    ? `${fmt(e.start, { day: "numeric" })}–${fmt(e.end, { day: "numeric", month: "short" })}`
    : `${fmt(e.start, { day: "numeric", month: "short" })} – ${fmt(e.end, { day: "numeric", month: "short" })}`;
}

// YouTube titles often end "| Speaker" or "| Event": show the talk's own
// title, and the rest in the byline when there are no speaker credits.
function titleParts(v: UnifiedVideo): { title: string; suffix: string } {
  const [title, ...rest] = v.title.split(" | ");
  return { title, suffix: rest.join(" · ") };
}

function displayTitle(v: UnifiedVideo): string {
  return titleParts(v).title;
}

function byline(v: UnifiedVideo): string {
  const who = v.speakers.length ? v.speakers.join(", ") : titleParts(v).suffix;
  return [who, v.eventName || v.orgName].filter(Boolean).join(" · ");
}

export function renderIssue(issue: DigestIssue, unsubscribeUrl: string) {
  const [lead, ...rest] = issue.picks;

  const leadHtml = lead
    ? `<a href="${absolute(videoLink(lead.video))}" style="text-decoration:none;color:${INK}">
${lead.video.coverImage ? `<img src="${escapeHtml(lead.video.coverImage)}" width="544" alt="" style="display:block;width:100%;max-width:544px;height:auto;border-radius:8px;margin:0 0 12px">` : ""}
<span style="display:block;font-size:18px;font-weight:700;line-height:1.3">${escapeHtml(displayTitle(lead.video))}</span></a>
<p style="margin:4px 0 0;font-size:13px;color:${ACCENT}">${escapeHtml(byline(lead.video))}</p>
${lead.why ? `<p style="margin:6px 0 0;color:${DIM}">${escapeHtml(lead.why)}</p>` : ""}`
    : "";

  const restHtml = rest
    .map(
      (p) => `<div style="padding:12px 0 0">
<a href="${absolute(videoLink(p.video))}" style="font-weight:600;color:${INK};text-decoration:none">${escapeHtml(displayTitle(p.video))}</a>
<div style="font-size:13px;color:${ACCENT}">${escapeHtml(byline(p.video))}</div>
${p.why ? `<div style="font-size:14px;color:${DIM};margin-top:2px">${escapeHtml(p.why)}</div>` : ""}
</div>`
    )
    .join("");

  const storiesHtml = issue.stories
    .map(
      (s) => `<div style="padding:6px 0 10px">
<a href="${absolute(`/stories/${s.slug}`)}" style="font-weight:600;color:${INK};text-decoration:none">${escapeHtml(s.headline)}</a>
<div style="font-size:14px;color:${DIM};margin-top:2px">${escapeHtml(s.standfirst)}</div>
</div>`
    )
    .join("");

  const upcomingHtml = issue.upcoming
    .map((e) => {
      const where = [e.city, e.country].filter(Boolean).join(", ");
      const href = e.href ? absolute(e.href) : e.website;
      const name = href
        ? `<a href="${escapeHtml(href)}" style="font-weight:600;color:${INK};text-decoration:none">${escapeHtml(e.name)}</a>`
        : `<span style="font-weight:600">${escapeHtml(e.name)}</span>`;
      return `<div style="padding:4px 0">${name} <span style="font-size:13px;color:${FAINT}">· ${eventDates(e)}${where ? ` · ${escapeHtml(where)}` : ""}</span></div>`;
    })
    .join("");

  const moreHtml = issue.more
    .map(
      (g) =>
        `<div style="padding:3px 0"><a href="${absolute(g.href)}" style="color:${INK};text-decoration:none">${escapeHtml(g.name)}</a> <span style="font-size:13px;color:${FAINT}">· ${g.videos.length} new</span></div>`
    )
    .join("");

  const html = emailLayout(
    `<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(issue.intro)}</div>
<p style="margin:0 0 4px;font-size:22px;font-weight:700;line-height:1.25">${issue.picks.length ? "This week's picks" : "This week"}</p>
<p style="margin:0 0 16px;color:${DIM}">${escapeHtml(issue.intro)}</p>
${leadHtml}${restHtml}
${storiesHtml ? section("From the newsroom", storiesHtml) : ""}
${upcomingHtml ? section("Coming up", upcomingHtml) : ""}
${moreHtml ? section("Also new this week", moreHtml) : ""}
<p style="margin:20px 0 0;font-size:14px;color:${DIM}">Looking for something specific? <a href="${absolute("/")}" style="color:${ACCENT}">Ask the archive</a> — every talk is searchable by what was said.</p>`,
    `You're getting this because you subscribed to the ${SITE_NAME} weekly digest. One email a week, on Mondays. <a href="${unsubscribeUrl}" style="color:${FAINT}">Unsubscribe</a>.`
  );

  const text = [
    "This week's picks",
    issue.intro,
    "",
    ...issue.picks.flatMap((p) => [displayTitle(p.video), `  ${byline(p.video)}`, ...(p.why ? [`  ${p.why}`] : []), `  ${absolute(videoLink(p.video))}`, ""]),
    ...(issue.stories.length
      ? ["FROM THE NEWSROOM", ...issue.stories.flatMap((s) => [s.headline, `  ${absolute(`/stories/${s.slug}`)}`]), ""]
      : []),
    ...(issue.upcoming.length
      ? ["COMING UP", ...issue.upcoming.map((e) => `${e.name} · ${eventDates(e)}${e.city ? ` · ${e.city}` : ""}`), ""]
      : []),
    ...(issue.more.length ? ["ALSO NEW THIS WEEK", ...issue.more.map((g) => `${g.name} (${g.videos.length} new) — ${absolute(g.href)}`), ""] : []),
    `Unsubscribe: ${unsubscribeUrl}`,
  ].join("\n");

  return { subject: issue.subject, html, text };
}
