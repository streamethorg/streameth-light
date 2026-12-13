#!/usr/bin/env node
// Adds an event's official speaker list to content/event-speakers.json, for
// events whose schedule we can't pull and that have no recordings yet (their
// page would otherwise say "No speakers announced"). lib/season.ts merges
// these into eventSpeakers(); speakers already known from the schedule or a
// recording keep their richer entry.
//
//   node scripts/import-event-speakers.mjs <event key> <speakers.json> --source <url> [--fetched YYYY-MM-DD]
//
// <event key> is the SeasonEvent key ("mira:<id>"), not the URL slug: a
// yearly event can reuse its slug, and last year's lineup must not show up
// on next year's page. <speakers.json> is an array, or { speakers: [...] },
// of { name, title?, company? }. Re-running for the same key replaces it.
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";

const OUT = join(process.cwd(), "content", "event-speakers.json");

function arg(flag) {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const [key, file] = process.argv.slice(2);
const source = arg("--source");
if (!key || !file || !source || !/^(mira|streameth|youtube):/.test(key)) {
  console.error("usage: import-event-speakers.mjs <mira:id> <speakers.json> --source <url> [--fetched YYYY-MM-DD]");
  process.exit(1);
}

const raw = JSON.parse(readFileSync(file, "utf-8"));
const list = Array.isArray(raw) ? raw : raw.speakers;
if (!Array.isArray(list)) throw new Error(`${file}: no speakers array`);

const clean = (s) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
const seen = new Set();
const speakers = [];
for (const entry of list) {
  const name = clean(entry.name);
  if (name.length < 2 || seen.has(name.toLowerCase())) continue;
  seen.add(name.toLowerCase());
  const role = [clean(entry.title), clean(entry.company)].filter(Boolean).join(", ");
  speakers.push(role ? { name, role } : { name });
}

const all = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf-8")) : {};
all[key] = {
  source,
  fetched: arg("--fetched") ?? (typeof raw.fetched === "string" ? raw.fetched : new Date().toISOString().slice(0, 10)),
  speakers,
};
writeFileSync(OUT, `${JSON.stringify(all, null, 1)}\n`);
console.log(`${key}: ${speakers.length} speakers (${list.length - speakers.length} skipped) -> ${OUT}`);
