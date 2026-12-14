import unittest
from blind_replay import replay


class Replay(unittest.TestCase):
    def test_normalization_is_only_for_scoring(self):
        case = (1000, "USAAA2400001", [("usaaa2400001", 1250, True)])
        result = replay([case], 250)
        self.assertEqual(
            (result["accepted"], result["literal"], result["correct"]), (1, 0, 1)
        )
        self.assertEqual(replay([case], 249)["accepted"], 0)

    def test_hidden_truth_cannot_resolve_a_tie(self):
        case = (
            1000,
            "USAAA2400001",
            [("USAAA2400001", 1000, True), ("USAAA2400002", 1000, True)],
        )
        result = replay([case], 1000)
        self.assertEqual(result["accepted"], 0)
        self.assertEqual(result["false_accepts"], 1)

    def test_incompatible_rivals_stay_in_the_denominator(self):
        case = (1000, "USAAA2400001", [("USAAA2400002", 1000, False)])
        result = replay([case], 1000)
        self.assertEqual(result["negatives"], 1)
        self.assertEqual(result["false_accepts"], 0)
