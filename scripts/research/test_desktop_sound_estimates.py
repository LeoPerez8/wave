import unittest

from desktop_sound_estimates import aggregate, split_for_artist


class DesktopSoundEstimateTests(unittest.TestCase):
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


if __name__ == "__main__":
    unittest.main()
