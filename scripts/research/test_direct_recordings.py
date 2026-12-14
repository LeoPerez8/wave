import unittest
from direct_recordings import video, classify


class Audit(unittest.TestCase):
    def test_url(self):
        for p in [
            "youtu.be/AbCd01234_-",
            "music.youtube.com/watch?list=x&v=AbCd01234_-",
            "www.youtube.com/shorts/AbCd01234_-",
        ]:
            self.assertEqual(video("https://" + p), "AbCd01234_-")
        for p in [
            "youtube.com.fake/watch?v=AbCd01234_-",
            "youtube.com/watch?v=AbCd01234_-&v=Other01234_",
            "youtube.com/playlist?list=AbCd01234_-",
            "youtu.be/short",
        ]:
            self.assertIsNone(video("https://" + p))

    def test_labels(self):
        a = (1, "free streaming", False, "f")
        code = "USAAA2400001"

        def label(es=[a], cs={code}, shared=set(), flag="f"):
            return classify(es, {1: cs}, shared, {1: flag})

        self.assertEqual(label([a, a]), "eligible")
        self.assertEqual(label([a, (2, *a[1:])]), "multiple recordings")
        self.assertEqual(label(flag="t"), "video recording")
        self.assertEqual(label([(1, "streaming", True, "f")]), "video attribute")
        self.assertEqual(label([(1, "streaming", False, "t")]), "no current stream")
        self.assertEqual(
            label([(1, "other databases", False, "f")]), "no current stream"
        )
        self.assertEqual(label(cs=set()), "no code")
        self.assertEqual(label(cs={code, "USAAA2400002"}), "multiple codes")
        self.assertEqual(label(cs={"bad"}), "invalid")
        self.assertEqual(label(shared={code}), "shared")
