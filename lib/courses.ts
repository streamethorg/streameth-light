import "server-only";
import { getVideosByIds, type UnifiedVideo } from "./videoDb";

/** Curated playlists: a handful of talks from the archive, in the order a
 * newcomer should watch them. Courses live here rather than in Supabase
 * because the talks they point at come from the build-time video database
 * (data/streameth.db), so a course and its talks ship and get reviewed
 * together in one PR, and the pages prerender at build.
 *
 * Talk titles, lengths and covers come from the database; the speaker and
 * event are written here because YouTube uploads rarely credit either in a
 * way the database can read. A talk missing from the database is dropped
 * from its course rather than breaking the page. */

export interface CourseTalkEntry {
  /** Video id in data/streameth.db (`yt-` prefix for YouTube uploads). */
  id: string;
  speaker?: string;
  event: string;
  /** One line on why it's in the course, shown under the title. */
  note: string;
  /** Length in seconds, for a talk the database has no duration for. */
  lengthSeconds?: number;
}

export interface CourseEntry {
  slug: string;
  title: string;
  /** One sentence for cards and meta descriptions. */
  summary: string;
  /** A short paragraph for the course page. */
  description: string;
  talks: CourseTalkEntry[];
}

/** When the course list was last edited, for the sitemap. Bump it with any
 * change to a course. */
export const COURSES_UPDATED = "2026-12-14";

export const COURSES: CourseEntry[] = [
  {
    slug: "ethereum-staking",
    title: "Ethereum staking explained",
    summary: "How proof-of-stake validators secure Ethereum, and the ways to stake ETH yourself.",
    description:
      "Start with what staking is and what a validator actually does, then work through solo staking, withdrawals, liquid staking and distributed validators, and finish with where the protocol is heading.",
    talks: [
      { id: "yt-tpkpW031RCI", speaker: "Superphiz", event: "ETHGlobal", note: "A non-technical first look at staking on Ethereum." },
      { id: "yt-xF2N4uevTxg", speaker: "Hsiao-Wei Wang", event: "Taipei Ethereum Meetup", note: "What a beacon chain validator does, from deposit to exit." },
      { id: "yt-F-mlHOAtq2c", speaker: "Pol Lanski", event: "Devcon Bogotá", note: "What a solo staker needs to know to run their own validator." },
      { id: "yt-6FF5bmlIED8", event: "ETHDenver", note: "How staked ETH withdrawals work and the risks around them." },
      { id: "yt-AZzEX_tl4QU", speaker: "Vasiliy Shapovalov", event: "Devcon Bogotá", note: "Liquid staking: staking without locking up your ETH." },
      { id: "yt-Dymbi7Cup2M", speaker: "Max Sharewood", event: "Berlin Ethereum Meetup", note: "Distributed validator technology and why it matters." },
      { id: "yt-6VEEAemYaeI", speaker: "Francesco D'Amato", event: "Devcon SEA", note: "Single slot finality and what it means for stakers." },
    ],
  },
  {
    slug: "account-abstraction",
    title: "Account abstraction and smart accounts",
    summary: "Smart accounts, ERC-4337 and EIP-7702: how Ethereum wallets are getting better.",
    description:
      "Learn why plain Ethereum accounts are limiting, how ERC-4337 adds smart accounts without a hard fork, what building one looks like, and how EIP-7702 and session keys push wallet UX further.",
    talks: [
      { id: "yt-QuYZWJj65AY", speaker: "Liraz", event: "Devcon Bogotá", note: "Account abstraction explained from scratch." },
      { id: "yt-OwppworJGzs", event: "Devcon Bogotá", note: "What smart accounts unlock for apps and their users." },
      { id: "yt-xHWlJiL_iZA", speaker: "Yoav Weiss, Dror Tirosh", event: "ETHGlobal", note: "The authors of ERC-4337 build a wallet with it." },
      { id: "yt-qgrkOarhBzo", speaker: "Tom Teman", event: "Devcon SEA", note: "Who is actually using ERC-4337, and how." },
      { id: "yt-_k5fKlKBWV4", speaker: "lightclient", event: "Devcon SEA", note: "EIP-7702: giving existing accounts smart-account powers." },
      { id: "yt-GeYbDsOW4hQ", speaker: "Pedro Gomes", event: "Devcon SEA", note: "Session keys and permissions for smart accounts." },
      { id: "yt-63Wd5mPla-M", speaker: "Yoav Weiss", event: "Devcon SEA", note: "Where account abstraction goes next." },
    ],
  },
  {
    slug: "zero-knowledge-proofs",
    title: "Zero-knowledge proofs for beginners",
    summary: "Zero-knowledge proofs from the intuition to the maths to writing your first circuit.",
    description:
      "Build the intuition for zero-knowledge proofs first, then the maths behind them, then write circuits yourself, and finish with how ZK is used to prove Ethereum itself.",
    talks: [
      { id: "yt-O1Ysz1XPNDY", speaker: "Wanseob Lim", event: "Devcon Bogotá", note: "Zero knowledge explained like you're five." },
      { id: "yt-6DVJUfbZMYc", speaker: "Alessandro Mazza", event: "NapulETH", note: "Rebuild the idea of a ZK proof step by step." },
      { id: "yt-qAfprVCBhdQ", speaker: "gubsheep", event: "Devcon Bogotá", note: "Why ZK is part of a bigger shift to programmable cryptography." },
      { id: "yt-xWfXxb2BgNU", speaker: "Laurence Kirk", event: "NapulETH", note: "The essential maths behind ZK proofs." },
      { id: "yt-4wvwQ1RZcBw", speaker: "Jacob Caban-Tomski", event: "ETHBogotá", note: "Workshop: ZK basics and a first ZK dapp." },
      { id: "yt-H8lAEXW2hvc", event: "ETHGlobal Istanbul", note: "Workshop: write circuits in Noir." },
      { id: "yt-ettgm3ZVYOk", speaker: "Jon Stephens", event: "Devcon Bogotá", note: "How ZK circuits go wrong, and how to check yours." },
      { id: "yt-boSCLHs30tk", speaker: "Jordi Baylina", event: "Devcon SEA", note: "Proving Ethereum's history in real time." },
    ],
  },
  {
    slug: "eigenlayer-restaking",
    title: "EigenLayer and restaking",
    summary: "What restaking is, how EigenLayer works, and the risks of reusing staked ETH.",
    description:
      "Get the big picture of restaking, hear EigenLayer's founder on how it works and what can go wrong, dig into how much security a restaking service really needs, and see what's being built on top.",
    talks: [
      { id: "yt-d-a2Tnjgs6o", speaker: "Bojan Antunovic", event: "ETH Belgrade", note: "The state of restaking: an overview of the landscape." },
      { id: "yt-645IQmMVCsk", speaker: "Marijo Radman", event: "ETH Belgrade", note: "The moving parts of restaking and where the complexity lies." },
      { id: "yt-RwtUzLW7kvs", speaker: "Sreeram Kannan, Kartik Talwar", event: "Pragma Denver", note: "EigenLayer's founder on restaking and its risks." },
      { id: "yt-ikYZ2dMUTyw", speaker: "Tarun Chitra", event: "Devcon SEA", note: "How much security a restaking protocol really needs." },
      { id: "yt-rBIPzxH6TnE", speaker: "Miguel Prada", event: "ETHDam", note: "Why distributed validators matter for restaking." },
      { id: "yt-p7izKmTSOTA", speaker: "Mariano Cortesi", event: "ETHWarsaw", note: "EigenDA in practice: a rollup using restaked security." },
      { id: "yt-nvJFFJZ-9e8", speaker: "Sreeram Kannan, Jake Hartnell, Sydney Lai", event: "ETHDenver", note: "Panel: where restaking goes next." },
    ],
  },
  {
    slug: "ethereum-scaling-l2s",
    title: "Ethereum scaling and layer 2s",
    summary: "Rollups, blobs and data availability: how Ethereum scales with layer 2s.",
    description:
      "Go from zero to a working picture of layer 2s: what rollups are and how they really work, how blobs and data availability sampling make them cheaper, the honest state of L2s today, and based rollups.",
    talks: [
      { id: "yt-HDV-WoMb3U4", event: "Devcon SEA", note: "A beginner's guide to L2s, rollups and ZK." },
      { id: "yt-3MIa5A-GXnw", speaker: "Hubert Kotliński", event: "ETHWarsaw", note: "The types of L2 and how they differ." },
      { id: "yt-c1IbglrscSU", speaker: "Kelvin Fichter", event: "Devcon SEA", note: "How rollups really work, and common misconceptions." },
      { id: "yt-I-uRWwc3TA4", speaker: "Jordi Baylina", event: "ETHTaipei", note: "What EIP-4844 blobs change for rollups." },
      { id: "yt-toR2UKzE_zA", speaker: "Francesco D'Amato", event: "Devcon SEA", note: "Scaling blobs further with data availability sampling." },
      { id: "yt-ik2JxmHDmyw", speaker: "Bartek Kiepuszewski", event: "Devcon SEA", note: "L2BEAT's honest look at the state of L2s." },
      { id: "yt-7_F-TNZQyZs", speaker: "Piergiacomo Palmisani", event: "ETHWarsaw", note: "Based rollups: sequencing by Ethereum itself." },
      { id: "yt-9tLs0U-mp-c", speaker: "Ansgar Dietrichs, Barnabé Monnot", event: "Devconnect", note: "The protocol roadmap for scaling blobs." },
    ],
  },
  {
    slug: "mev",
    title: "MEV explained",
    summary: "Maximal extractable value: what it is, who captures it and how Ethereum is taming it.",
    description:
      "Understand what MEV is and why it exists, how block building and proposer-builder separation work after the Merge, who wins the builder auctions, and the open debates on fixing MEV.",
    talks: [
      { id: "yt-8qPpiMDz_hw", speaker: "sxysun", event: "Devcon Bogotá", note: "What MEV is, from the Flashbots researcher." },
      { id: "yt-oT0f0Mqp17s", speaker: "Joey Zacherl", event: "ETHDenver", note: "The past, present and future of MEV." },
      { id: "yt-KP5ppCRH0iM", speaker: "Alex Stokes", event: "Devcon Bogotá", note: "How blocks get built after the Merge." },
      { id: "yt-BFVSRSN5E_A", speaker: "Jolene Dunne", event: "Devcon Bogotá", note: "Early lessons from MEV-Boost and the builder market." },
      { id: "yt-fP9PFx1ooQE", speaker: "Burak Öz, Danning Sui", event: "Devcon SEA", note: "Who wins block building auctions, and why." },
      { id: "yt-4OJ1eCtEAVs", speaker: "Julian Ma", event: "Devcon SEA", note: "MEV versus censorship resistance." },
      { id: "yt-69IZIIsanvM", speaker: "Jonah Burian", event: "Devcon SEA", note: "Can MEV be fixed?" },
      { id: "yt-1xWq7gUXL_M", speaker: "Shea Ketsdever", event: "ETHGlobal", note: "Why there's reason to be optimistic about MEV." },
    ],
  },
  {
    slug: "ai-agents-ethereum",
    title: "AI agents on Ethereum",
    summary: "How AI agents get wallets, pay each other and earn trust onchain, and what AI changes for Ethereum security and builders.",
    description:
      "Start with why Ethereum suits AI and what decentralized AI should look like, watch an agent learn Ethereum and start transacting, then learn how agents pay with x402 and prove who they are with ERC-8004. Finish with how to keep agents with money safe, and how AI is changing smart contract security.",
    talks: [
      { id: "yt--8sIhzWzdOQ", speaker: "Davide Crapis", event: "ETHDenver", note: "The Ethereum Foundation's AI lead on why Ethereum is built for AI." },
      { id: "yt-96G6dos5lDE", speaker: "Vitalik Buterin", event: "ETHMumbai", note: "Why AI should be censorship resistant, open source, private and secure." },
      { id: "yt-0rIdqdWI3fo", speaker: "Austin Griffith", event: "Devcon Mumbai", note: "Teach an agent Ethereum, give it a wallet and watch what it builds.", lengthSeconds: 1543 },
      { id: "yt-i_0p3lOWbLk", speaker: "Erik Repp, Yuga Cohler", event: "ETHConf", note: "How agents pay for things over HTTP with x402, from Coinbase's developer platform." },
      { id: "yt-r3kMPuOt7fo", speaker: "Jake Hall", event: "ETHGlobal Lisbon", note: "Workshop: identity and reputation for agents with ERC-8004, plus x402 payments." },
      { id: "yt-MZ6yULk3reo", speaker: "Lena Hierzi", event: "Devcon Mumbai", note: "A real agent registers, gets paid and is put on trial on mainnet, live." },
      { id: "yt-_homqQ3JABA", speaker: "Dean Tribble", event: "ETHConf", note: "Enforceable guardrails so agents can hold money without going rogue." },
      { id: "yt-zQ3BEbvPPEU", speaker: "Krum Pashov", event: "ETHSofia", note: "How AI has reshaped smart contract auditing and Web3 security." },
    ],
  },
];

export interface CourseTalk extends CourseTalkEntry {
  video: UnifiedVideo;
}

export interface Course extends Omit<CourseEntry, "talks"> {
  talks: CourseTalk[];
  totalSeconds: number;
}

function hydrate(entry: CourseEntry): Course {
  const byId = new Map(getVideosByIds(entry.talks.map((t) => t.id)).map((v) => [v.id, v]));
  const talks = entry.talks.flatMap((t) => {
    const video = byId.get(t.id);
    if (!video) return [];
    return [{ ...t, video: video.durationSeconds == null && t.lengthSeconds ? { ...video, durationSeconds: t.lengthSeconds } : video }];
  });
  return {
    ...entry,
    talks,
    totalSeconds: talks.reduce((sum, t) => sum + (t.video.durationSeconds ?? 0), 0),
  };
}

export function listCourses(): Course[] {
  return COURSES.map(hydrate).filter((c) => c.talks.length > 0);
}

/** The courses a talk is part of, hydrated, for its watch page. */
export function coursesWithVideo(id: string): Course[] {
  return COURSES.filter((c) => c.talks.some((t) => t.id === id)).flatMap((c) => getCourse(c.slug) ?? []);
}

/** A talk's watch page, opened as part of a course: the page shows the
 * course's playlist instead of related videos. The canonical URL stays the
 * plain /watch/<id>. */
export function courseWatchPath(videoId: string, slug: string): string {
  return `/watch/${videoId}?course=${encodeURIComponent(slug)}`;
}

export function getCourse(slug: string): Course | undefined {
  const entry = COURSES.find((c) => c.slug === slug);
  if (!entry) return undefined;
  const course = hydrate(entry);
  return course.talks.length > 0 ? course : undefined;
}

/** "3h 20m" / "45m" — a course's total running time. */
export function formatCourseLength(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "8 talks, 3h 20m" */
export function courseStats(course: Course): string {
  return `${course.talks.length} talks, ${formatCourseLength(course.totalSeconds)}`;
}
