#!/usr/bin/env python3
"""
Pulls YouTube auto-caption transcripts for every video in
data/sources/youtube-videos.json via yt-dlp, cleans the rolling-caption VTT
format into plain continuous text, and writes data/sources/youtube-transcripts.json
keyed by videoId. Writes incrementally so a partial/interrupted run isn't lost.

Only a *confirmed* absence of captions (yt-dlp succeeded but wrote no .vtt
file) is persisted as null — a failed/blocked/timed-out request is left out
of the output entirely so the next run retries it, the same guarantee
pull-youtube-metadata.py already makes. Getting this wrong is a real data
corruption risk: `existing`/`todo` below treats any key present — including
null — as permanently resolved, so persisting a transient failure as null
would silently and irreversibly mark a video as caption-less forever. This
bit in CI on 2026-09-29: the default "web" yt-dlp client hits YouTube's
"Sign in to confirm you're not a bot" wall after a few hundred requests in a
session (the exact issue pull-youtube-metadata.py already worked around with
`player_client=android`), and nearly every request after that point was
misrecorded as "no captions" before this fix.

Writes to data/sources/youtube-transcripts/shard-NN.json (see
transcript_shards.py) instead of one file — the full backfilled dataset is
~300MB of transcript text, over GitHub's 100MB single-file push limit.

If data/sources/new-video-ids.json exists (pull-youtube-videos.py writes it
every run, listing just the video IDs that run discovered as new), this
only processes those — so the daily action can run this safely every day,
backfilling transcripts for today's new videos without re-scanning the
entire tracked catalog. Without that file (e.g. a manual one-off run), it
falls back to the full catalog, capped to BATCH_LIMIT videos per invocation
(env var, default 2000), and bails out early if the first 30 requests are
mostly failures — same reasoning as pull-youtube-metadata.py: the calling
workflow only commits after this step finishes, so an uncapped run against
a 10,000+ video cold backlog that gets killed by the job timeout saves
nothing, and hammering a blocked/rate-limited session harder doesn't
unblock it.

On those scoped runs it also retries up to BACKLOG_LIMIT (env, default 150)
older tracked videos that still have no entry, newest first, so a fetch that
failed on discovery day is retried on later runs instead of being dropped.

Optional env (all skipped when unset/empty): YT_COOKIES (cookies.txt
contents, e.g. from a repo secret), YT_COOKIES_FILE (path), YT_PROXY,
YT_PLAYER_CLIENT (default "android").

Run with: python3 scripts/pull-youtube-transcripts.py
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import transcript_shards as shards

REPO = Path(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA_DIR = REPO / "data"
VIDEOS_PATH = DATA_DIR / "sources" / "youtube-videos.json"
NEW_IDS_PATH = DATA_DIR / "sources" / "new-video-ids.json"
CONCURRENCY = 2
TIMEOUT_S = 45
MAX_ATTEMPTS = 3
RETRY_BACKOFF_S = 5
BATCH_LIMIT = int(os.environ.get("BATCH_LIMIT", "2000"))
# Backlog retry: on a scoped (new-video-ids.json) run, also retry up to this
# many already-tracked videos that still have no transcript entry at all
# (newest first). Without this, a video whose caption fetch failed on the day
# it was discovered was never retried: the next run's new-video-ids.json no
# longer lists it, so "left for next run" silently meant "left forever".
BACKLOG_LIMIT = int(os.environ.get("BACKLOG_LIMIT", "150"))
CIRCUIT_BREAKER_AFTER = 30
CIRCUIT_BREAKER_FAIL_RATE = 0.8


class FetchFailed(Exception):
    """The request itself failed/was blocked — distinct from a confirmed
    absence of captions. Never persisted; the video stays eligible for the
    next run."""


_COOKIES_PATH: str | None = None


def yt_auth_args() -> list[str]:
    """Optional yt-dlp auth/network flags from the environment.

    YT_COOKIES       Netscape cookies.txt *contents* (e.g. a repo secret)
    YT_COOKIES_FILE  path to a cookies.txt file (local runs)
    YT_PROXY         proxy URL passed to --proxy
    YT_PLAYER_CLIENT overrides the youtube player_client extractor arg

    Unset or empty variables are skipped, so the script behaves exactly as
    before when no secret is configured.
    """
    global _COOKIES_PATH
    args: list[str] = []
    cookies_file = os.environ.get("YT_COOKIES_FILE", "").strip()
    cookies = os.environ.get("YT_COOKIES", "")
    if cookies_file and os.path.exists(cookies_file):
        args += ["--cookies", cookies_file]
    elif cookies.strip():
        if _COOKIES_PATH is None:
            fd, _COOKIES_PATH = tempfile.mkstemp(prefix="yt-cookies-", suffix=".txt")
            with os.fdopen(fd, "w") as f:
                f.write(cookies if cookies.endswith("\n") else cookies + "\n")
            os.chmod(_COOKIES_PATH, 0o600)
        args += ["--cookies", _COOKIES_PATH]
    proxy = os.environ.get("YT_PROXY", "").strip()
    if proxy:
        args += ["--proxy", proxy]
    return args


def player_client() -> str:
    return os.environ.get("YT_PLAYER_CLIENT", "").strip() or "android"


def select_todo(all_ids, existing_keys, new_only, published, batch_limit, backlog_limit):
    """Pick this run's video ids.

    Scoped run (new_only is a set): every new id without an entry, then up to
    backlog_limit older tracked ids that still have no entry (failed earlier
    or never fetched), newest first. Unscoped run: the whole catalog's missing
    ids, capped to batch_limit. Ids with a null entry (confirmed no captions)
    count as done and are never retried.
    """
    missing = [vid for vid in all_ids if vid not in existing_keys]
    if new_only is None:
        return missing[:batch_limit], []
    new = [vid for vid in missing if vid in new_only]
    backlog = [vid for vid in missing if vid not in new_only]
    backlog.sort(key=lambda vid: published.get(vid) or "", reverse=True)
    return new, backlog[:max(0, backlog_limit)]


def clean_vtt(path: str) -> str:
    with open(path, "r", encoding="utf-8") as f:
        raw = f.read()

    # strip header + cue metadata lines, keep only cue text blocks
    blocks = re.split(r"\n\n+", raw)
    prev = ""
    pieces = []
    for block in blocks:
        lines = block.strip().splitlines()
        lines = [l for l in lines if "-->" not in l and l.strip() and not l.startswith("WEBVTT") and not l.startswith("Kind:") and not l.startswith("Language:")]
        if not lines:
            continue
        text = " ".join(lines)
        text = re.sub(r"<[^>]+>", "", text)  # strip word-level timing tags
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            continue
        if text.startswith(prev) and len(text) > len(prev):
            pieces.append(text[len(prev):].strip())
        elif text not in prev:
            pieces.append(text)
        prev = text

    full = " ".join(p for p in pieces if p)
    full = re.sub(r"\s+", " ", full).strip()
    return full


def fetch_transcript_once(video_id: str) -> str | None:
    with tempfile.TemporaryDirectory() as tmp:
        out_template = os.path.join(tmp, "sub")
        try:
            proc = subprocess.run(
                [
                    "yt-dlp",
                    "--write-auto-sub",
                    "--sub-lang", "en",
                    "--skip-download",
                    "--sub-format", "vtt",
                    "--no-warnings",
                    "--sleep-requests", "1.5",
                    # see module docstring — the default "web" client hits a
                    # bot-check wall after enough requests in a session.
                    "--extractor-args", f"youtube:player_client={player_client()}",
                    *yt_auth_args(),
                    f"https://www.youtube.com/watch?v={video_id}",
                    "-o", out_template,
                ],
                capture_output=True,
                text=True,
                timeout=TIMEOUT_S,
            )
        except subprocess.TimeoutExpired:
            raise FetchFailed("timeout")

        if proc.returncode != 0:
            raise FetchFailed(proc.stderr.strip()[:200])

        vtt_path = out_template + ".en.vtt"
        if not os.path.exists(vtt_path):
            return None  # confirmed: request succeeded, no captions exist
        text = clean_vtt(vtt_path)
        return text if text else None


def fetch_transcript(video_id: str) -> str | None:
    last_error: FetchFailed | None = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            return fetch_transcript_once(video_id)
        except FetchFailed as e:
            last_error = e
            if attempt < MAX_ATTEMPTS:
                time.sleep(RETRY_BACKOFF_S * attempt)
    raise last_error


def main():
    videos = json.load(open(VIDEOS_PATH))
    all_ids = []
    published: dict[str, str] = {}
    for slug, vids in videos.items():
        for v in vids:
            if v.get("videoId"):
                all_ids.append(v["videoId"])
                if v.get("publishedAt") and v["videoId"] not in published:
                    published[v["videoId"]] = v["publishedAt"]
    all_ids = list(dict.fromkeys(all_ids))  # dedupe, preserve order

    shard_data = [shards.load_shard(DATA_DIR, i) for i in range(shards.SHARD_COUNT)]
    dirty: set[int] = set()

    # One-time migration: fold the old single-file dataset into shards, then
    # it's never read again (pull-youtube-videos.py etc. only look at the
    # sharded directory going forward).
    legacy_path = DATA_DIR / "sources" / "youtube-transcripts.json"
    if legacy_path.exists():
        legacy = json.loads(legacy_path.read_text())
        for vid, text in legacy.items():
            s = shards.shard_for(vid)
            if vid not in shard_data[s]:
                shard_data[s][vid] = text
                dirty.add(s)
        print(f"Migrated {len(legacy)} entries from the legacy single-file dataset into shards")

    existing_keys = set()
    for sd in shard_data:
        existing_keys.update(sd.keys())

    new_only = None
    if os.path.exists(NEW_IDS_PATH):
        new_only = set(json.load(open(NEW_IDS_PATH)))

    new, backlog = select_todo(all_ids, existing_keys, new_only, published, BATCH_LIMIT, BACKLOG_LIMIT)
    todo = new + backlog
    if new_only is not None:
        missing_total = sum(1 for vid in all_ids if vid not in existing_keys)
        print(
            f"{len(new_only)} newly-discovered videos this run ({len(new)} still need a transcript); "
            f"{missing_total - len(new)} older tracked videos still missing one, retrying {len(backlog)} "
            f"newest this run (BACKLOG_LIMIT={BACKLOG_LIMIT}); processing {len(todo)} this run"
        )
    else:
        print(
            f"{len(all_ids)} total videos, {len(existing_keys)} already done, "
            f"processing {len(todo)} this run (BATCH_LIMIT={BATCH_LIMIT})"
        )
    if any(a == "--cookies" for a in yt_auth_args()):
        print("using YouTube cookies from YT_COOKIES/YT_COOKIES_FILE")
    if os.environ.get("YT_PROXY", "").strip():
        print("using proxy from YT_PROXY")

    done_count = 0
    ok_count = 0
    failed_count = 0
    breaker_tripped = False
    # Sliding window, not just the first N — a session can look fine at the
    # start of a batch and only get rate-limited partway through (confirmed
    # in practice: a batch ran 3+ hours grinding through retries after the
    # first 30 requests looked healthy), and the one-shot check at
    # done_count==CIRCUIT_BREAKER_AFTER never catches that.
    recent = deque(maxlen=CIRCUIT_BREAKER_AFTER)

    def save():
        for i in dirty:
            shards.save_shard(DATA_DIR, i, shard_data[i])
        dirty.clear()
        if legacy_path.exists():
            legacy_path.unlink()

    def record(vid: str, text: str | None):
        s = shards.shard_for(vid)
        shard_data[s][vid] = text
        dirty.add(s)

    with ThreadPoolExecutor(max_workers=CONCURRENCY) as pool:
        futures = {pool.submit(fetch_transcript, vid): vid for vid in todo}
        for fut in as_completed(futures):
            # Requests the circuit breaker below cancelled still come back
            # through as_completed — fut.result() would raise CancelledError
            # and crash the run (and the rest of the daily workflow) instead
            # of leaving them for the next run as intended.
            if fut.cancelled():
                continue
            vid = futures[fut]
            done_count += 1
            try:
                text = fut.result()
            except FetchFailed as e:
                failed_count += 1
                recent.append(False)
                print(f"[{done_count}/{len(todo)}] {vid} FAILED, left for next run: {e}")
            else:
                recent.append(True)
                if text:
                    record(vid, text)
                    ok_count += 1
                    print(f"[{done_count}/{len(todo)}] {vid} OK ({len(text)} chars)")
                else:
                    record(vid, None)
                    print(f"[{done_count}/{len(todo)}] {vid} no captions")
            if done_count % 10 == 0:
                save()
            if (
                not breaker_tripped
                and len(recent) == CIRCUIT_BREAKER_AFTER
                and (1 - sum(recent) / len(recent)) >= CIRCUIT_BREAKER_FAIL_RATE
            ):
                breaker_tripped = True
                cancelled = sum(1 for f in futures if f.cancel())
                print(
                    f"{failed_count}/{done_count} failed overall, last {CIRCUIT_BREAKER_AFTER} mostly failing — "
                    f"session looks blocked/rate-limited, not going to recover by retrying harder. "
                    f"Cancelled {cancelled} not-yet-started requests; leaving them for the next run."
                )

    save()
    print(f"done: {ok_count}/{len(todo)} fetched with real transcript text, {failed_count} failed (left for next run)")


if __name__ == "__main__":
    main()
