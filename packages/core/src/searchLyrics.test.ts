import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  findLyricMatch,
  lyricJumpStart,
  lyricSearchWordsText,
  lyricSnippetStart,
  lyricsIndexText,
  parseLyrics,
} from "./index.ts";

describe("findLyricMatch", () => {
  test("matches ordered contiguous words across punctuation, case and accents", () => {
    assert.deepEqual(findLyricMatch("[00:01.00]Trem-Balá!", "trem bala"), {
      line: "Trem-Balá!",
      ranges: [
        { start: 0, end: 4 },
        { start: 5, end: 9 },
      ],
      lineIndex: 0,
      timeMs: 1000,
    });
  });

  test("does not match reordered or separated query words", () => {
    assert.equal(findLyricMatch("Bala trem", "trem bala"), null);
    assert.equal(findLyricMatch("trem, and then bala", "trem bala"), null);
  });

  test("apostrophes do not split a lyric search word", () => {
    assert.deepEqual(findLyricMatch("Don't stop!", "dont stop"), {
      line: "Don't stop!",
      ranges: [
        { start: 0, end: 5 },
        { start: 6, end: 10 },
      ],
      lineIndex: 0,
      timeMs: null,
    });
  });
});

describe("findLyricMatch with decomposed accents", () => {
  test("a line written with combining accents matches the folded word the index holds", () => {
    const line = "Na\u0303o sei";
    assert.deepEqual(findLyricMatch(line, "nao sei"), {
      line,
      ranges: [
        { start: 0, end: 4 },
        { start: 5, end: 8 },
      ],
      lineIndex: 0,
      timeMs: null,
    });
  });

  test("a character the index splits into two words matches both and highlights itself once", () => {
    assert.deepEqual(findLyricMatch("Take \u00bd now", "take 1 2 now"), {
      line: "Take \u00bd now",
      ranges: [
        { start: 0, end: 4 },
        { start: 5, end: 6 },
        { start: 7, end: 10 },
      ],
      lineIndex: 0,
      timeMs: null,
    });
  });
});

describe("the found line's time", () => {
  const lrc = [
    "[00:12.40]Oh, a tarde cai",
    "[01:42.15]Que amar é um deserto",
    "[02:30.00]Que amar é um deserto",
  ].join("\n");

  test("synced lyrics give the time of the first line that matches", () => {
    const match = findLyricMatch(lrc, "amar é um deserto");
    assert.equal(match?.lineIndex, 1);
    assert.equal(match?.timeMs, 102_150);
  });

  test("plain lyrics find the line without a time", () => {
    const match = findLyricMatch("Oh, a tarde cai\nQue amar é um deserto", "amar e um deserto");
    assert.equal(match?.lineIndex, 1);
    assert.equal(match?.timeMs, null);
  });

  test("a found line without a time gives null, and one sung at 0:00 gives 0", () => {
    assert.equal(findLyricMatch("Untimed line\nAnother", "untimed line")?.timeMs, null);
    assert.equal(findLyricMatch("[00:00.00]From the top", "from the top")?.timeMs, 0);
  });

  test("a repeated refrain gives the time it is first sung", () => {
    const refrain = "[00:30.00]Hold on\n[01:10.50]Hold on\n[00:50.00]Something else";
    assert.equal(findLyricMatch(refrain, "hold on")?.timeMs, 30_000);
  });

  test("playing from a line starts 2 s before it, never before 0:00", () => {
    assert.equal(lyricJumpStart(102_150), 100_150);
    assert.equal(lyricJumpStart(1_000), 0);
    assert.equal(lyricJumpStart(2_000), 0);
  });
});

describe("the found line's snippet", () => {
  const line = "I'd sacrifice it all to guide you, never have to battle alone";
  const never = [{ start: 35, end: 40 }];

  test("a match that already fits starts the snippet at the line's start", () => {
    assert.equal(lyricSnippetStart(line, never, 40), 0);
  });

  test("a match past the budget keeps as many whole words before it as fit", () => {
    const start = lyricSnippetStart(line, never, 30);
    assert.equal(start, 14);
    assert.equal(line.slice(start, 40), "it all to guide you, never");
  });

  test("a match longer than the budget starts the snippet at the match", () => {
    const ranges = [
      { start: 35, end: 40 },
      { start: 55, end: 61 },
    ];
    assert.equal(lyricSnippetStart(line, ranges, 20), 35);
  });

  test("no match starts at the line's start", () => {
    assert.equal(lyricSnippetStart(line, [], 10), 0);
  });
});

describe("the lyrics index text", () => {
  test("synced lyrics are kept as LRC that reads back with the same lines and times", () => {
    const read = parseLyrics(
      "[ar:Someone]\n[offset:+500]\n[00:12.40]Oh, a <00:12.90>tarde cai\n[01:42.15][02:30.00]Que amar é um deserto\n[01:42.15]e o resto",
    );
    const text = lyricsIndexText(read);
    assert.ok(text !== null);
    const lines = (lyrics: ReturnType<typeof parseLyrics>) =>
      lyrics.kind === "synced" ? lyrics.lines.map(({ timeMs, text }) => ({ timeMs, text })) : [];
    assert.deepEqual(lines(parseLyrics(text)), lines(read));
    assert.equal(lines(read).length, 3);
    assert.equal(findLyricMatch(text, "e o resto")?.timeMs, 101_650);
  });

  test("plain lyrics are kept as their lines, and no lyrics as nothing", () => {
    assert.equal(lyricsIndexText(parseLyrics("One\n\nTwo")), "One\n\nTwo");
    assert.equal(lyricsIndexText(parseLyrics("  ")), null);
  });

  test("the words the index holds are the lines without times", () => {
    const synced = lyricsIndexText(parseLyrics("[00:01.00]Hold on\n[00:02.00]to me"))!;
    assert.equal(lyricSearchWordsText(synced), "Hold on\nto me");
    assert.equal(lyricSearchWordsText("Hold on\nto me"), "Hold on\nto me");
  });
});
