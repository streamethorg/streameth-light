import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "pull_youtube_videos", Path(__file__).with_name("pull-youtube-videos.py")
)
pull = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pull)


def video(vid, tab, published="2026-10-01T00:00:00Z"):
    return {"videoId": vid, "title": vid, "publishedAt": published, "tab": tab}


class MergeTabsTest(unittest.TestCase):
    def test_failed_tab_keeps_previous_entries(self):
        previous = [video("s1", "shorts"), video("v1", "videos")]
        merged = pull.merge_tabs(previous, {"videos": [video("v1", "videos")], "shorts": None, "streams": []})
        self.assertEqual({v["videoId"] for v in merged}, {"s1", "v1"})

    def test_entries_without_a_tab_count_as_videos(self):
        previous = [{"videoId": "old", "title": "old", "publishedAt": None}]
        merged = pull.merge_tabs(previous, {"videos": None, "shorts": [], "streams": []})
        self.assertEqual([v["videoId"] for v in merged], ["old"])

    def test_a_stream_listed_under_videos_too_stays_a_stream(self):
        fetched = {
            "streams": [video("x", "streams")],
            "shorts": [],
            "videos": [video("x", "videos"), video("y", "videos")],
        }
        merged = pull.merge_tabs([], fetched)
        self.assertEqual(sorted((v["videoId"], v["tab"]) for v in merged), [("x", "streams"), ("y", "videos")])

    def test_newest_first_with_undated_shorts_last(self):
        fetched = {
            "streams": [],
            "shorts": [video("s", "shorts", None)],
            "videos": [video("a", "videos", "2026-01-01T00:00:00Z"), video("b", "videos", "2026-09-01T00:00:00Z")],
        }
        self.assertEqual([v["videoId"] for v in pull.merge_tabs([], fetched)], ["b", "a", "s"])

    def test_video_no_tab_lists_any_more_is_kept(self):
        # Unlisted after the event: gone from every tab, still plays.
        previous = [video("talk", "videos"), video("kept", "videos")]
        fetched = {"streams": [], "shorts": [], "videos": [video("kept", "videos")]}
        merged = pull.merge_tabs(previous, fetched)
        self.assertEqual({v["videoId"] for v in merged}, {"talk", "kept"})
        self.assertEqual(pull.unlisted_ids(previous, fetched), ["talk"])

    def test_listed_video_gets_the_fresh_listing(self):
        previous = [video("x", "videos")]
        fresh = dict(video("x", "videos"), title="new title")
        merged = pull.merge_tabs(previous, {"streams": [], "shorts": [], "videos": [fresh]})
        self.assertEqual([v["title"] for v in merged], ["new title"])

    def test_gone_video_is_dropped(self):
        previous = [video("deleted", "videos"), video("unlisted", "videos")]
        fetched = {"streams": [], "shorts": [], "videos": []}
        merged = pull.merge_tabs(previous, fetched, gone={"deleted"})
        self.assertEqual([v["videoId"] for v in merged], ["unlisted"])

    def test_failed_tab_entries_are_not_gone_checked(self):
        previous = [video("s1", "shorts")]
        self.assertEqual(pull.unlisted_ids(previous, {"streams": [], "shorts": None, "videos": []}), [])

    def test_find_gone_keeps_everything_past_the_limit(self):
        self.assertEqual(pull.find_gone(["a", "b"], check=lambda v: v == "a", limit=5), {"a"})
        self.assertEqual(pull.find_gone(["a", "b", "c"], check=lambda v: True, limit=2), set())


class PinDatesTest(unittest.TestCase):
    def test_approximate_date_gives_way_to_exact_upload_date(self):
        videos = [video("a", "videos", "2025-12-13T00:00:00Z")]
        self.assertEqual(pull.pin_dates(videos, [], {"a": {"upload_date": "20250317"}}), 1)
        self.assertEqual(videos[0]["publishedAt"], "2025-03-17T00:00:00Z")

    def test_without_metadata_the_stored_date_stops_the_drift(self):
        videos = [video("a", "videos", "2025-12-13T00:00:00Z")]
        pull.pin_dates(videos, [video("a", "videos", "2025-12-12T00:00:00Z")], {})
        self.assertEqual(videos[0]["publishedAt"], "2025-12-12T00:00:00Z")

    def test_a_real_timestamp_is_kept(self):
        videos = [video("a", "streams", "2026-11-17T09:30:00Z")]
        self.assertEqual(pull.pin_dates(videos, [], {"a": {"upload_date": "20261118"}}), 0)
        self.assertEqual(videos[0]["publishedAt"], "2026-11-17T09:30:00Z")

    def test_undated_short_gets_its_upload_date(self):
        videos = [video("s", "shorts", None)]
        pull.pin_dates(videos, [], {"s": {"upload_date": "20261101"}})
        self.assertEqual(videos[0]["publishedAt"], "2026-11-01T00:00:00Z")


if __name__ == "__main__":
    unittest.main()
