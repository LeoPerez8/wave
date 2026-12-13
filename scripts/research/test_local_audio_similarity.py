import importlib.util
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
SCRIPT = Path(__file__).with_name("local_audio_similarity.py")
SPEC = importlib.util.spec_from_file_location("local_audio_similarity", SCRIPT)
pilot = importlib.util.module_from_spec(SPEC)
assert SPEC.loader
SPEC.loader.exec_module(pilot)


class ArtistSplitTests(unittest.TestCase):
    def test_every_recording_by_one_artist_stays_in_the_same_split(self):
        rows = pilot.artist_holdout([
            {"artist": "Artist A", "id": "one"},
            {"artist": " artist a ", "id": "two"},
        ])
        self.assertEqual(rows[0]["split"], rows[1]["split"])


class ExcerptTests(unittest.TestCase):
    def test_uses_beginning_middle_and_end_ten_second_windows(self):
        self.assertEqual(pilot.excerpt_offsets(50), (0, 20, 40))

    def test_short_or_invalid_tracks_abstain(self):
        self.assertIsNone(pilot.excerpt_offsets(29.99))
        self.assertIsNone(pilot.excerpt_offsets(float("nan")))

    def test_genre_stratified_sample_prefers_distinct_artists_and_is_stable(self):
        rows = [
            {"id": "a", "artist": "one", "metadata_style": "Rock"},
            {"id": "b", "artist": "one", "metadata_style": "Pop"},
            {"id": "c", "artist": "two", "metadata_style": "Rock"},
            {"id": "d", "artist": "three", "metadata_style": "Pop"},
        ]
        sample = pilot.stratified_sample(rows, 3)
        self.assertEqual([row["id"] for row in sample], ["b", "c", "d"])
        self.assertEqual(len({row["artist"] for row in sample}), 3)


class SimilarityEvaluationTests(unittest.TestCase):
    def test_zero_vectors_do_not_create_a_similarity(self):
        self.assertIsNone(pilot.cosine([0, 0], [1, 0]))
        self.assertIsNone(pilot.cosine([1], [1, 0]))

    def test_calibration_threshold_and_held_out_boundary_metrics_are_aggregated(self):
        rows = [
            {"id": "c1", "split": "calibration", "truth": "Rock", "prediction": "Rock", "confidence": 0.9, "whole": [1, 0], "excerpts": [[1, 0], [1, 0], [0, 1]]},
            {"id": "c2", "split": "calibration", "truth": "Rock", "prediction": "Pop", "confidence": 0.4, "whole": [1, 0], "excerpts": [[1, 0], [1, 0], [0, 1]]},
            {"id": "e1", "split": "evaluation", "truth": "Rock", "prediction": "Rock", "confidence": 0.9, "whole": [1, 0], "excerpts": [[1, 0], [1, 0], [0, 1]]},
            {"id": "e2", "split": "evaluation", "truth": "Pop", "prediction": "Rock", "confidence": 0.4, "whole": [0, 1], "excerpts": [[1, 0], [1, 0], [1, 0]]},
        ]
        result = pilot.evaluate(rows, [{"from": "e1", "to": "e2"}])
        self.assertEqual(result["styleConfidenceThreshold"], 0.9)
        self.assertEqual(result["namedStylePrecision"], 1.0)
        self.assertEqual(result["namedStyleAbstentions"], 1)
        self.assertEqual(result["evaluationPairs"], 1)
        self.assertEqual(result["meanWholeTrackCosine"], 0.0)
        self.assertEqual(result["meanBoundaryCosine"], 0.0)
        self.assertIsNone(result["blindPreference"])

    def test_unlabeled_evaluation_does_not_misreport_zero_abstentions_as_success(self):
        result = pilot.evaluate([
            {"id": "e1", "split": "evaluation", "truth": None, "prediction": "Rock", "confidence": 0.8,
             "artist": "Artist A", "whole": [1, 0], "excerpts": [[1, 0], [1, 0], [0, 1]]},
            {"id": "e2", "split": "evaluation", "truth": None, "prediction": "Pop", "confidence": 0.7,
             "artist": "Artist B", "whole": [0, 1], "excerpts": [[1, 0], [1, 0], [1, 0]]},
        ], [])
        self.assertIsNone(result["namedStylePrecision"])
        self.assertIsNone(result["namedStyleAbstentions"])
        self.assertEqual(result["pairComparisonMode"], "allHeldOutCrossArtistPairs")
        self.assertEqual(result["wholeTrackPairCoverage"], 1.0)


if __name__ == "__main__":
    unittest.main()
