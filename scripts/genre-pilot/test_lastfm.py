"""Synthetic full-credit cases for the offline Last.fm generator and audit."""
import unittest

from build_lastfm import make_index


class LastFmTest(unittest.TestCase):
    def test_only_unique_labels_survive_with_the_full_credit_and_version(self):
        index = make_index([
            ("Echo feat. Sky", "Blue (North Remix)", {"rap", "hip_hop"}),
            ("Echo", "Blue", {"rock"}),
            (" ECHO ", "blue", {"rock"}),
            ("Echo", "Red", {"hard_rock", "indie_rock"}),
            ("Echo", "Green", {"dance", "pop"}),
        ])
        self.assertEqual({key: label for key, (label, _) in index.items() if label},
                         {("echo feat. sky", "blue (north remix)"): "Hip-Hop"})

    def test_family_consensus_is_counted_only_as_an_empty_field_candidate(self):
        from audit_lastfm import audit

        index = make_index([
            ("Echo", "Blue", {"hard_rock", "indie_rock", "rock"}),
            ("Echo", "Red", {"dance", "electronic", "pop"}),
            ("Echo", "Gold", {"soul", "rnb", "pop"}),
            ("Echo", "Green", {"hard_rock", "indie_rock", "cover"}),
        ])
        songs = [("Echo", title, 2020, "") for title in ("Blue", "Red", "Gold", "Green")]
        report = audit(index, songs + [("Echo", "Blue", 2020, "Pop")])
        self.assertEqual(report["source"], {"family": 1, "mixed": 1, "lower conflict": 1, "cover": 1})
        self.assertEqual(report["empty"]["family"], 1)
        self.assertEqual(report["tagged"], {"family": 1})
        self.assertEqual(report["candidate fills"], 1)

    def test_lookalikes_and_ineligible_years_never_count_as_exact(self):
        from audit_lastfm import audit

        index = make_index([
            ("Echo", "Blue!", {"rock"}),
            ("Echo", "Blue?", {"pop"}),
            ("Echo feat. Sky", "Red", {"pop"}),
            ("Echo", "Gold (North Remix)", {"rock"}),
            ("Echo", "Green", {"rock"}),
            ("Echo", "Green", {"pop"}),
        ])
        songs = [
            ("Echo", "Blue", 2020, ""),
            ("Echo", "Red", 2020, ""),
            ("Echo", "Gold (South Remix)", 2020, ""),
            ("Other", "Blue!", 2020, ""),
            ("Echo", "Green", 2020, ""),
            ("Echo", "Blue!", None, ""),
            ("Echo", "Blue!", 2021, ""),
            ("Echo", "Blue!", 2020, "Pop"),
            ("Echo", "Blue!", 2020, "rock"),
        ]
        report = audit(index, songs)
        self.assertEqual(report["empty"], {"title absent": 3, "artist absent": 1,
                                           "duplicate": 1, "unknown year": 1, "newer": 1})
        self.assertEqual(report["folded collisions"], 1)
        self.assertEqual(report["folded empty"], {"collision": 1})
        self.assertEqual(report["exact replacements"], 1)
        self.assertEqual(report["candidate fills"], 0)
