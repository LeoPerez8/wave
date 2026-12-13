"""End-to-end ballots with synthetic clips and no audio device."""
import tempfile
import unittest
from pathlib import Path

import wave
import io
from blind_listening import listen, render


def trials():
    return [dict(session=i, seed="seed", baseline=[f"x{i}", f"y{i}"],
                 proposed=[f"y{i}", f"x{i}"]) for i in range(100)]


class ListeningTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "progress.sqlite"
        self.played = []
        self.sample = trials()

    def run_session(self, answers):
        replies = iter(answers)
        return listen(self.sample, self.path, self.played.append,
                      lambda prompt: next(replies, "q"))

    def test_pause_resume_keeps_assignment_and_hides_scores(self):
        self.assertEqual(self.run_session(["a", "b", "v", "A", "tie"]), {"completed": 1})
        first = self.played[:]
        self.assertEqual(first[0][0], "seed")
        self.assertCountEqual(first[0][1:], first[1][1:])
        self.assertNotEqual(first[0], first[1])
        self.assertEqual(self.run_session(["a", "b"]), {"completed": 1})
        self.assertEqual(self.run_session(["a", "b"]), {"completed": 1})
        self.assertEqual(self.played[2:4], self.played[4:6])


    def test_invalid_sample_never_starts(self):
        for bad in (trials()[:-1], trials()+trials()[:1],
                    [dict(trials()[0], session=1)] + trials()[1:],
                    [dict(trials()[0], session=100)] + trials()[:99],
                    [dict(trials()[0], proposed=["z", "w"])] + trials()[1:]):
            self.sample = bad
            with self.assertRaises(ValueError):
                self.run_session([])
        self.assertFalse(self.path.exists())

    def test_invalid_response_and_interrupted_vote_are_not_saved(self):
        self.assertEqual(self.run_session(["v", "a", "b", "v", "invalid", "A", "q"]),
                         {"completed": 0})
        self.sample.reverse()
        with self.assertRaises(ValueError):
            self.run_session([])

    def test_frozen_thresholds_and_final_resume(self):
        for wins, fit_loss, passes in [(64, False, False), (65, False, True), (65, True, False)]:
            path = self.path.with_name(f"{wins}-{fit_loss}.sqlite")
            clips = []
            def vote(prompt):
                i, step = divmod(len(self.played), 5)
                self.played.append(prompt)
                if step < 3:
                    return ["a", "b", "v"][step]
                proposed = "A" if clips[-2][1].startswith("y") else "B"
                if step == 3:
                    return proposed if i < wins else "tie"
                return ("B" if proposed == "A" else "A") if fit_loss else "tie"
            self.played.clear()
            result = listen(self.sample, path, clips.append, vote)
            self.assertEqual(result["listeningPassed"], passes)
            self.assertEqual(result["smoothness"], dict(wins=wins, losses=0, ties=100-wins))
            self.assertEqual(listen(self.sample, path, self.fail, self.fail), result)

    def test_render_uses_equal_pcm_windows_without_metadata(self):
        for name, value in [("seed", 1), ("x", 2), ("y", 3)]:
            with wave.open(str(self.path.parent / (name+".wav")), "wb") as out:
                out.setparams((2, 2, 44100, 0, "NONE", ""))
                out.writeframes(bytes([value])*44100*4)
        audio = render(self.path.parent, ["seed", "y", "x"], 1)
        with wave.open(io.BytesIO(audio)) as read:
            self.assertEqual(read.getnframes(), 3*44100)
            self.assertEqual([read.readframes(44100)[0] for _ in range(3)], [1, 3, 2])
        with self.assertRaises(ValueError):
            render(self.path.parent, ["seed"], 2)
        with self.assertRaises(ValueError):
            render(self.path.parent, ["../x"], 1)

if __name__ == "__main__":
    unittest.main()
