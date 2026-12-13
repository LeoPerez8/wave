"""Silent public-flow tests for the owner style audit."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from style_audit import audit


class Audit(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        sheet = dict(frozen=True, rows=[dict(sampleId=str(i)) for i in range(3)])
        compact = json.dumps(sheet, separators=(",", ":"))
        self.key = dict(sampleSha256=hashlib.sha256(compact.encode()).hexdigest(),
                        rows=[dict(sampleId=str(i), filePath=f"private{i}.wav",
                                   modelOrigin="test", split="evaluation",
                                   predictedStyles=[["Rock---Grunge", .9], ["Rock---Punk", .1]])
                              for i in range(3)])
        (self.folder / "sample.json").write_text(compact)
        self.played = []

    def run_votes(self, answers):
        (self.folder / "answer-key.json").write_text(json.dumps(self.key))
        replies = iter(answers)
        def ask(prompt):
            self.assertNotIn("private", prompt)
            self.assertNotIn(".9", prompt)
            answer = next(replies, "q")
            if answer in ("Grunge", "Punk"):
                return "1" if answer in prompt.splitlines()[0] else "2"
            return answer
        return audit(self.folder, self.played.append, ask)

    def test_concealed_resume_preserves_denominator(self):
        self.assertEqual(self.run_votes(["p","Grunge"]), {"completed":1,"total":3})
        result = self.run_votes(["p","Punk","p","skip"])
        self.assertEqual(len(self.played),3)
        self.assertEqual(result["anyCorrect"],2)
        self.assertEqual(result["primaryCorrect"],1)
        self.assertEqual(result["extraCorrect"],1)
        self.assertEqual(result["abstained"],1)
        self.assertFalse(result["meetsSampleTarget"])
        self.assertEqual(self.run_votes([]),result)

    def test_changed_key_and_wrong_sample_fail_closed(self):
        self.run_votes(["p","none"])
        self.key["rows"][0]["filePath"]="other.wav"
        with self.assertRaises(ValueError):
            self.run_votes([])
        self.key["sampleSha256"]="bad"
        with self.assertRaises(ValueError):
            self.run_votes([])


if __name__ == "__main__":
    unittest.main()
