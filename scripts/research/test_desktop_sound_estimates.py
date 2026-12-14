import json
import math
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile

from desktop_sound_estimates import (
    aggregate, analyze_file, estimate_manifest, fitted_estimates, lateness_summary, matching_ids, reference_values, split_for_artist,
)


class DesktopSoundEstimateTests(unittest.TestCase):
    def test_filling_every_missing_prediction_cannot_rescue_the_2155_ridge_results(self):
        # Synthetic pairs reproduce the published counts without private recordings.
        hits = {"energy": 61, "acousticness": 58, "valence": 33}
        rows = [
            {"id": str(i), "artist": "artist-2",
             "references": {field: 0.5 for field in hits if field != "energy" or i != 89},
             "estimates": {field: 0.6 if i < count else 0.8 for field, count in hits.items()} if i < 90 else {}}
            for i in range(99)
        ]
        fields = aggregate({"tracks": rows})["dimensions"]
        for field, deficit in (("energy", 29), ("acousticness", 32), ("valence", 57)):
            with self.subTest(field=field):
                self.assertFalse(fields[field]["qualified"])
                self.assertEqual(fields[field]["hitsShortOfTarget"], deficit)
                self.assertEqual(fields[field]["hitsShortWithPerfectMissingPredictions"], deficit - 9)

    def test_evaluation_accuracy_keeps_missing_estimates_in_denominator(self):
        artists = []
        index = 0
        while len(artists) < 5:
            artist = f"artist-{index}"
            index += 1
            if split_for_artist(artist) == "evaluation":
                artists.append(artist)
        rows = [
            {"id": "good", "artist": artists[0], "references": {"energy": 0.5}, "estimates": {"energy": 0.55}},
            {"id": "missing", "artist": artists[1], "references": {"energy": 0.5}, "estimates": {}},
            {"id": "bad", "artist": artists[2], "references": {"energy": 0.5}, "estimates": {"energy": 0.8}},
            {"id": "acoustic", "artist": artists[3], "references": {"acousticness": 0.9}, "estimates": {"acousticness": 0.9}},
            {"id": "valence", "artist": artists[4], "references": {"valence": 0.1}, "estimates": {"valence": 0.1}},
        ]
        result = aggregate({"tracks": rows})
        energy = result["dimensions"]["energy"]
        self.assertEqual(energy["evaluationDenominator"], 5)
        self.assertEqual(energy["paired"], 2)
        self.assertEqual(energy["withinTolerance"], 1)
        self.assertEqual(energy["withinToleranceShareOfEvaluation"], 0.2)
        self.assertFalse(energy["qualified"])

    def test_splits_are_stable_and_case_insensitive_by_artist(self):
        self.assertEqual(split_for_artist("Artist A"), split_for_artist(" artist a "))

    def test_duplicate_ids_and_invalid_values_do_not_become_pairs(self):
        with self.assertRaisesRegex(ValueError, "unique"):
            aggregate({"tracks": [
                {"id": "x", "artist": "a"},
                {"id": "x", "artist": "b"},
            ]})
        result = aggregate({"tracks": [
            {"id": "x", "artist": "a", "references": {"valence": 1.5}, "estimates": {"valence": 0.2}},
        ]})
        self.assertEqual(result["dimensions"]["valence"]["paired"], 0)


def rb_row(id, title, artists, seconds, isrc="X"):
    return {"id": id, "trackTitle": title, "artists": [{"name": a} for a in artists],
            "durationMs": int(seconds * 1000), "isrc": isrc}


class ReferenceMatchTests(unittest.TestCase):
    local = {"title": "We Own It (Fast & Furious)", "artist": "Wiz Khalifa, 2 Chainz",
             "duration_seconds": 227.9}

    def test_same_title_shared_artist_and_close_length_match(self):
        rows = [
            rb_row("cover", "We Own It (Fast & Furious)", ["Some Cover Band"], 228),
            rb_row("a", "We Own It (Fast & Furious)", ["2 Chainz", "Wiz Khalifa"], 229.5),
            rb_row("b", "We Own It (Fast and Furious)", ["2 Chainz"], 227.0),
        ]
        self.assertEqual(matching_ids(self.local, rows), ["a", "b"])

    def test_another_version_or_length_does_not_match(self):
        rows = [
            rb_row("live", "We Own It (Fast & Furious) - Live", ["2 Chainz"], 228),
            rb_row("remix", "We Own It (Fast & Furious) [Remix]", ["2 Chainz"], 228),
            rb_row("long", "We Own It (Fast & Furious)", ["2 Chainz"], 240),
        ]
        self.assertEqual(matching_ids(self.local, rows), [])

    def test_featured_credit_in_the_title_is_ignored(self):
        local = {"title": "Song (feat. Guest)", "artist": "Main", "duration_seconds": 200}
        rows = [rb_row("a", "Song", ["Main", "Guest"], 201)]
        self.assertEqual(matching_ids(local, rows), ["a"])


class ReferenceValueTests(unittest.TestCase):
    def test_reference_is_the_median_of_the_recordings_rows(self):
        rows = [{"energy": 0.2, "acousticness": 0.5, "valence": 0.4},
                {"energy": 0.3, "acousticness": 0.6, "valence": 0.5},
                {"energy": 0.25, "acousticness": 0.55, "valence": 0.45}]
        self.assertEqual(reference_values(rows), {"energy": 0.25, "acousticness": 0.55, "valence": 0.45})

    def test_rows_that_disagree_leave_that_dimension_unknown(self):
        rows = [{"energy": 0.2, "acousticness": 0.5, "valence": 0.1},
                {"energy": 0.22, "acousticness": 0.52, "valence": 0.9}]
        self.assertEqual(reference_values(rows), {"energy": 0.21, "acousticness": 0.51})

    def test_no_rows_give_no_reference(self):
        self.assertEqual(reference_values([]), {})


def write_wav(folder, name, samples, rate=16_000):
    path = Path(folder) / name
    soundfile.write(path, samples.astype(np.float32), rate)
    return path


def music_like(seconds, rate=16_000):
    t = np.arange(int(seconds * rate)) / rate
    beat = (np.sin(2 * np.pi * 2 * t) > 0.9).astype(float)
    return 0.3 * np.sin(2 * np.pi * 220 * t) + 0.2 * beat * np.random.default_rng(1).normal(size=t.size)


class AnalysisTests(unittest.TestCase):
    def test_long_file_ignores_sound_outside_the_middle_two_minutes(self):
        samples = np.zeros(124 * 16_000)
        samples[:16_000] = samples[-16_000:] = music_like(1)
        with tempfile.TemporaryDirectory() as folder:
            result = analyze_file(write_wav(folder, "bookends.wav", samples), 124)
        self.assertEqual(result["abstained"], "silent")

    def test_decoded_music_gives_finite_descriptors(self):
        with tempfile.TemporaryDirectory() as folder:
            result = analyze_file(write_wav(folder, "tone.wav", music_like(20)), 20.0)
        self.assertIsNone(result.get("abstained"))
        self.assertGreater(len(result["descriptors"]), 50)
        self.assertTrue(all(math.isfinite(v) for v in result["descriptors"]))

    def test_nonfinite_model_output_abstains(self):
        with tempfile.TemporaryDirectory() as folder:
            path = write_wav(folder, "tone.wav", music_like(6))
            self.assertEqual(analyze_file(path, 6, lambda _: [math.nan]).get("abstained"), "analysisFailed")

    def test_silence_abstains(self):
        with tempfile.TemporaryDirectory() as folder:
            result = analyze_file(write_wav(folder, "silence.wav", np.zeros(16_000 * 20)), 20.0)
        self.assertEqual(result["abstained"], "silent")

    def test_short_track_abstains(self):
        with tempfile.TemporaryDirectory() as folder:
            result = analyze_file(write_wav(folder, "short.wav", music_like(2)), 2.0)
        self.assertEqual(result["abstained"], "tooShort")

    def test_undecodable_file_abstains(self):
        with tempfile.TemporaryDirectory() as folder:
            broken = Path(folder) / "broken.m4a"
            broken.write_bytes(b"not audio at all" * 100)
            result = analyze_file(broken, 20.0)
        self.assertEqual(result["abstained"], "decodeFailed")


class InterruptionTests(unittest.TestCase):
    def test_a_rerun_after_interruption_analyzes_only_the_missing_files(self):
        with tempfile.TemporaryDirectory() as folder:
            tracks = [{"id": name, "path": str(write_wav(folder, f"{name}.wav", music_like(8))),
                       "artist": name, "duration_seconds": 8.0} for name in ("one", "two")]
            manifest = Path(folder) / "manifest.json"
            manifest.write_text(json.dumps({"tracks": tracks}))
            output = Path(folder) / "estimates.jsonl"
            # An earlier run finished "one" and was killed while writing "two".
            output.write_text(json.dumps({"id": "one", "abstained": "silent"}) + "\n" + '{"id": "tw')
            estimate_manifest(manifest, output, ids={"one", "two"})
            rows = [json.loads(line) for line in output.read_text().splitlines()]
        self.assertEqual([row["id"] for row in rows], ["one", "two"])
        self.assertEqual(rows[0]["abstained"], "silent")
        self.assertIsNone(rows[1].get("abstained"))


class FittedEstimateTests(unittest.TestCase):
    def rows(self):
        rng = np.random.default_rng(7)
        rows = []
        for index in range(400):
            energy = float(rng.uniform())
            rows.append({"id": f"t{index}", "artist": f"artist-{index // 2}",
                         "references": {"energy": energy, "valence": float(rng.uniform())},
                         "descriptors": [energy * 3 + 1, float(rng.normal())]})
        rows.append({"id": "silent", "artist": "artist-silent", "references": {"energy": 0.5}, "abstained": "silent"})
        return rows

    def test_estimates_come_only_from_other_artists(self):
        rows = fitted_estimates(self.rows(), "descriptors")
        held_out = [row for row in rows if row["split"] == "evaluation"]
        self.assertTrue(held_out)
        self.assertTrue(all("energy" in row["estimates"] for row in held_out if row["id"] != "silent"))
        self.assertTrue(all(row["estimates"] == {} for row in rows if row["split"] == "calibration"))

    def test_guest_on_a_held_out_song_is_excluded_from_training(self):
        credit = next(f"Alice & guest-{n}" for n in range(100) if split_for_artist(f"Alice & guest-{n}") == "evaluation")
        rows = [{"artist": "Alice", "id": str(n), "descriptors": [n], "references": {"energy": 0.5}}
                for n in range(12)]
        rows.append({"artist": credit, "id": "held", "descriptors": [1]})
        result = fitted_estimates(rows, "descriptors")
        self.assertEqual(next(r for r in result if r["id"] == "held")["estimates"], {})

    def test_a_learnable_dimension_qualifies_and_noise_does_not(self):
        result = aggregate({"tracks": fitted_estimates(self.rows(), "descriptors")})
        self.assertTrue(result["dimensions"]["energy"]["qualified"])
        self.assertFalse(result["dimensions"]["valence"]["qualified"])

    def test_the_kernel_regressor_learns_the_same_dimension(self):
        result = aggregate({"tracks": fitted_estimates(self.rows(), "descriptors", regressor="svr")})
        self.assertTrue(result["dimensions"]["energy"]["qualified"])

    def test_an_abstained_file_stays_a_miss(self):
        rows = fitted_estimates(self.rows(), "descriptors")
        silent = next(row for row in rows if row["id"] == "silent")
        self.assertEqual(silent["estimates"], {})


class PlaybackInterferenceTests(unittest.TestCase):
    def test_a_period_that_wakes_past_the_buffer_counts_as_an_underrun(self):
        summary = lateness_summary([0.001, 0.0005, 0.031, 0.002], buffer_seconds=0.02)
        self.assertEqual(summary["periods"], 4)
        self.assertEqual(summary["underruns"], 1)
        self.assertEqual(summary["maxMs"], 31.0)


if __name__ == "__main__":
    unittest.main()
