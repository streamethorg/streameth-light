import importlib.util
import os
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "pull_youtube_transcripts", Path(__file__).with_name("pull-youtube-transcripts.py")
)
pull = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pull)


class SelectTodoTest(unittest.TestCase):
    published = {"a": "2026-12-09", "b": "2026-12-01", "c": "2026-11-01", "n1": "2026-12-10"}

    def test_scoped_run_retries_missing_backlog_newest_first(self):
        new, backlog = pull.select_todo(["c", "a", "b", "n1", "done"], {"done"}, {"n1"}, self.published, 2000, 10)
        self.assertEqual(new, ["n1"])
        self.assertEqual(backlog, ["a", "b", "c"])

    def test_backlog_is_capped(self):
        _, backlog = pull.select_todo(["c", "a", "b"], set(), set(), self.published, 2000, 2)
        self.assertEqual(backlog, ["a", "b"])

    def test_confirmed_no_captions_is_not_retried(self):
        # a key present with a null value means "confirmed no captions"
        new, backlog = pull.select_todo(["a", "b"], {"a"}, set(), self.published, 2000, 10)
        self.assertEqual((new, backlog), ([], ["b"]))

    def test_undated_videos_go_last(self):
        _, backlog = pull.select_todo(["x", "c"], set(), set(), self.published, 2000, 10)
        self.assertEqual(backlog, ["c", "x"])

    def test_unscoped_run_uses_batch_limit(self):
        new, backlog = pull.select_todo(["a", "b", "c"], {"b"}, None, self.published, 1, 10)
        self.assertEqual((new, backlog), (["a"], []))


class AuthArgsTest(unittest.TestCase):
    KEYS = ("YT_COOKIES", "YT_COOKIES_FILE", "YT_PROXY", "YT_PLAYER_CLIENT")

    def setUp(self):
        self.saved = {k: os.environ.pop(k, None) for k in self.KEYS}
        pull._COOKIES_PATH = None

    def tearDown(self):
        for k, v in self.saved.items():
            os.environ.pop(k, None)
            if v is not None:
                os.environ[k] = v

    def test_unset_secrets_add_nothing(self):
        os.environ["YT_COOKIES"] = ""
        self.assertEqual(pull.yt_auth_args(), [])
        self.assertEqual(pull.player_client(), "android")

    def test_cookies_and_proxy(self):
        os.environ["YT_COOKIES"] = "# Netscape HTTP Cookie File"
        os.environ["YT_PROXY"] = "http://proxy:8080"
        args = pull.yt_auth_args()
        self.assertEqual(args[0], "--cookies")
        self.assertTrue(Path(args[1]).read_text().endswith("\n"))
        self.assertEqual(args[2:], ["--proxy", "http://proxy:8080"])


if __name__ == "__main__":
    unittest.main()
