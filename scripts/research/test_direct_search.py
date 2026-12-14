import unittest
from direct_search import queries, measure

track = dict(title="Song (feat. Guest)", artist="Band, Guest", duration_seconds=200)


def candidate(i, code):
    return dict(
        id=i,
        isrc=code,
        trackTitle="Song",
        artists=[{"name": "Band"}],
        durationMs=200000,
    )


code = "USAAA2400001"
other = "USAAA2400002"


class Search(unittest.TestCase):
    def test_query(self):
        self.assertEqual(
            queries(track),
            [("Song (feat. Guest)", "Band, Guest"), ("Song", "Band"), ("Song", None)],
        )

    def test_recovery(self):
        result = measure(
            [(track, code, [[], [candidate(1, code), candidate(2, code)]])]
        )
        self.assertEqual(result["initial"], 0)
        self.assertEqual(result["retrieved"], 1)
        self.assertEqual(result["uniqueCorrect"], 1)

    def test_ties(self):
        result = measure([(track, code, [[candidate(1, other), candidate(2, code)]])])
        self.assertEqual(result["retrieved"], 1)
        self.assertEqual(result["unique"], 0)
        self.assertEqual(result["ambiguous"], 1)
        self.assertEqual(result["withRivals"], 1)
        self.assertEqual(result["falseSingleton"], 1)

    def test_case_variants_are_removed_from_rivals(self):
        result = measure([(track, code, [[candidate(1, code.lower())]])])
        self.assertEqual(result["literalRetrieved"], 0)
        self.assertEqual(result["retrieved"], 1)
        self.assertEqual(result["withRivals"], 0)

    def test_empty(self):
        result = measure([(track, code, [[], [], []])])
        self.assertEqual(result["total"], 1)
        self.assertEqual(result["retrieved"], 0)
