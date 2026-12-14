import json
import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from stream_search import collect_streams
from stable_local import stable_local

CODE = "USAAA2400001"
OTHER = "USAAA2400002"


def candidate(video):
    song = dict(videoId=video, title="Song", artists=["Band"], durationMs=200000)
    return dict(
        trackId="yt:" + video,
        recordingId=video,
        snapshot=dict(source="stream", song=song),
    )


def match(i, code):
    return dict(
        id=i,
        isrc=code,
        trackTitle="Song",
        artists=[{"name": "Band"}],
        durationMs=200000,
    )


def response(*rows, status=200, **headers):
    return SimpleNamespace(
        status_code=status, headers=headers, json=lambda: {"content": rows}
    )


class StreamSearch(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.desktop = Path(temp.name)
        self.cache = self.desktop / "private"
        self.cache.mkdir()
        self.db = sqlite3.connect(self.desktop / "wave.db")
        self.addCleanup(self.db.close)
        self.db.execute(
            "CREATE TABLE desktop_synced_preferences (key TEXT, value TEXT)"
        )
        captures = self.desktop / "queue-captures"
        captures.mkdir()
        rows = [
            dict(
                kind="sampled-library-seed",
                platform="desktop",
                seed=dict(id="local"),
                playableTail="local",
                cohort="development",
                settings={"silent": True},
                phase="start",
                candidates=[
                    candidate("a"),
                    candidate("b"),
                    dict(trackId="local", snapshot=dict(source="local")),
                ],
                accepted=["yt:a", "local"],
            ),
            dict(
                kind="sampled-library-seed",
                cohort="development",
                settings={"silent": False},
                phase="start",
                candidates=[candidate("z")],
                accepted=["yt:z"],
            ),
            dict(
                kind="sampled-library-seed",
                cohort="evaluation",
                candidates=[candidate("c")],
                accepted=["yt:c"],
            ),
        ]
        (captures / "development.jsonl").write_text(
            "".join(json.dumps(r) + "\n" for r in rows)
        )
        (captures / "sessions.jsonl").write_text("not for research")
        self.calls = []
        self.waits = []

    def collect(self, *responses, limit=20, sleep=None, all_candidates=False):
        replies = iter(responses)

        def get(url, *, params, timeout, allow_redirects):
            self.assertFalse(allow_redirects)
            self.assertEqual(timeout, 18)
            self.calls.append((url.split("/")[-1], params))
            return next(replies)

        return collect_streams(
            self.desktop,
            self.cache,
            get,
            limit,
            sleep=sleep or self.waits.append,
            all_candidates=all_candidates,
        )

    def read(self, name):
        return list(map(json.loads, (self.cache / name).read_text().splitlines()))

    def starts(self):
        path = self.desktop / "queue-captures/development.jsonl"
        start = json.loads(path.read_text().splitlines()[0])
        return path, [dict(start, sessionId=str(i)) for i in range(50)]

    def test_expansion_includes_rejected_songs_and_preserves_accepted_cache(self):
        path, rows = self.starts()
        path.write_text("\n".join(map(json.dumps, rows)))
        self.collect(response(match(1, CODE)), response(dict(isrc=CODE)))
        baseline = {p.name: p.read_bytes() for p in self.cache.iterdir()}
        self.assertEqual(
            self.collect(all_candidates=True), dict(requests=0, complete=True)
        )
        self.collect(all_candidates=True)
        self.assertEqual(
            [r["id"] for r in self.read("all-candidates/stream-check.jsonl")],
            ["a", "b"],
        )
        for name, data in baseline.items():
            self.assertEqual((self.cache / name).read_bytes(), data)
        rows[0]["sessionId"] = "replacement"
        path.write_text("\n".join(map(json.dumps, rows)))
        with self.assertRaisesRegex(ValueError, "sample changed"):
            self.collect(all_candidates=True)

    def test_expansion_checks_every_start_before_sending_anything(self):
        for change in (
            dict(sessionId="0"),
            dict(platform="mobile"),
            dict(kind="ordinary"),
            dict(cohort="evaluation"),
            dict(settings=dict(silent=False)),
            dict(phase="append"),
            dict(playableTail="different"),
            dict(candidates=[dict(candidate("b"), recordingId="a")]),
        ):
            with self.subTest(change=change):
                path, rows = self.starts()
                rows[-1].update(change)
                path.write_text("\n".join(map(json.dumps, rows)))
                with self.assertRaises(ValueError):
                    self.collect(all_candidates=True)
        path.write_text("\n".join(map(json.dumps, rows[:49])))
        with self.assertRaises(ValueError):
            self.collect(all_candidates=True)
        self.assertEqual(self.calls, [])

    def test_stable_bindings_exclude_reused_ids_and_changed_files(self):
        path, rows = self.starts()
        for row in rows:
            row["capturedAt"] = 9999999999999
            row["candidates"] = [
                dict(
                    trackId=i,
                    recordingId=i,
                    snapshot=dict(source="library", trackId=i),
                )
                for i in ["1", "2", "3", "4", "5"]
            ]
        path.write_text("\n".join(map(json.dumps, rows)))
        self.db.execute(
            "CREATE TABLE tracks (id, video_id, path, title, artist_credit, "
            "duration_ms, added_at, size_bytes, modified_at, recording_key)"
        )
        with self.db:
            self.db.executemany(
                "INSERT INTO tracks VALUES (?, ?, 'same', 'Song', 'Artist', "
                "200000, 1, 50, 2, 'recording')",
                [(1, "stable"), (2, "old"), (3, "changed"), (4, None)],
            )
        before = self.desktop / "before.db"
        shutil.copyfile(self.desktop / "wave.db", before)
        with self.db:
            self.db.execute("UPDATE tracks SET video_id='new' WHERE id=2")
            self.db.execute("UPDATE tracks SET modified_at=3 WHERE id=3")
        self.assertEqual(stable_local(self.desktop, before), {"1": "stable"})
        rows[0]["capturedAt"] = 1
        path.write_text("\n".join(map(json.dumps, rows)))
        with self.assertRaises(ValueError):
            stable_local(self.desktop, before)

    def test_only_accepted_development_streams_and_no_choice_between_codes(self):
        self.collect(response(match(1, CODE.lower()), match(2, OTHER)))
        self.assertEqual(
            self.calls, [("search", dict(searchText="Song", size=50, artist="Band"))]
        )
        self.assertEqual(
            self.read("stream-check.jsonl"),
            [dict(id="a", matched=2, pages=1, codes=[CODE, OTHER])],
        )

    def test_resume_partial_search_and_fetch_only_the_confirmed_code(self):
        self.collect(response(), limit=1)
        self.assertFalse((self.cache / "stream-check.jsonl").exists())
        self.collect(
            response(match(1, CODE.lower()), match(2, CODE)),
            response(dict(isrc=CODE.lower(), energy=0.5), dict(isrc=OTHER)),
        )
        self.collect()
        self.assertEqual(
            self.calls[1:],
            [
                ("search", dict(searchText="Song", size=50)),
                ("audio-features", dict(ids=CODE)),
            ],
        )
        self.assertEqual(self.waits, [1.4, 1.4, 5])
        self.assertEqual(len(self.read("search-pages.jsonl")), 2)
        self.assertEqual(
            self.read("stream-check.jsonl"),
            [dict(id="a", matched=2, pages=2, codes=[CODE])],
        )
        (page,) = self.read("stream-features.jsonl")
        self.assertEqual(page["asked"], [CODE])
        self.assertEqual(page["rows"], [dict(isrc=CODE, energy=0.5)])

    def test_backoff_then_recheck_toggle_before_retry(self):
        def wait(seconds):
            self.waits.append(seconds)
            if seconds == 31:
                with self.db:
                    self.db.execute(
                        "INSERT INTO desktop_synced_preferences VALUES "
                        "('settings.findLyricsAndGenre', 'off')"
                    )

        with self.assertRaisesRegex(RuntimeError, "disabled"):
            self.collect(response(status=429, **{"Retry-After": "31"}), sleep=wait)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.waits, [1.4, 31, 1.4])
        self.assertFalse((self.cache / "search-pages.jsonl").exists())

    def test_resume_after_rejected_query_with_one_request_per_run(self):
        self.assertEqual(
            self.collect(response(status=400), limit=1),
            dict(requests=1, complete=False),
        )
        self.assertEqual(
            self.collect(response(), limit=1), dict(requests=1, complete=True)
        )
        self.assertEqual(self.calls[-1], ("search", dict(searchText="Song", size=50)))

    def test_existing_feature_pages_and_stale_streams_need_no_requests(self):
        checks = self.cache / "stream-check.jsonl"
        checks.write_text(
            json.dumps(dict(id="a", codes=[CODE]))
            + "\n"
            + json.dumps(dict(id="outside", codes=[OTHER]))
            + "\n"
        )
        for name in ["feature-pages.jsonl", "expanded-features.jsonl"]:
            with self.subTest(name=name):
                page = self.cache / name
                page.write_text(json.dumps(dict(asked=[CODE.lower()], rows=[])) + "\n")
                self.assertEqual(self.collect(), dict(requests=0, complete=True))
                self.assertEqual(self.read("stream-features.jsonl"), [])
                page.unlink()

    def test_resume_rejected_feature_batch_with_one_request_per_run(self):
        path = self.desktop / "queue-captures/development.jsonl"
        start = json.loads(path.read_text().splitlines()[0])
        start["accepted"].append("yt:b")
        path.write_text(json.dumps(start))
        (self.cache / "stream-check.jsonl").write_text(
            "".join(
                json.dumps(dict(id=i, codes=[c])) + "\n"
                for i, c in zip("ab", [CODE, OTHER])
            )
        )
        self.assertFalse(self.collect(response(status=400), limit=1)["complete"])
        self.assertFalse(self.collect(response(status=400), limit=1)["complete"])
        self.assertTrue(self.collect(response(), limit=1)["complete"])
        self.collect()
        self.assertEqual(
            [q["ids"] for _, q in self.calls], [CODE + "," + OTHER, CODE, OTHER]
        )

    def test_rejections_do_not_count_as_misses_or_block_the_next_code(self):
        self.collect(response(status=400), response(status=400))
        self.assertEqual(self.read("stream-check.jsonl"), [])
        self.assertFalse((self.cache / "search-pages.jsonl").exists())
        self.collect()
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(len(self.read("stream-rejections.jsonl")), 2)

    def test_outage_stops_after_three_tries_without_persisting_failure(self):
        with self.assertRaisesRegex(RuntimeError, "unavailable"):
            self.collect(*[response(status=500) for _ in range(3)])
        self.assertEqual(self.waits, [1.4, 5, 1.4, 10, 1.4])
        self.assertFalse((self.cache / "search-pages.jsonl").exists())
