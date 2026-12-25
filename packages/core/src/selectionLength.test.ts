import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  createLibraryLengths,
  listLength,
  NO_LENGTH,
  selectionHeading as headingOf,
  selectionHeadingScale,
  songLength,
  sumLengths,
  UNKNOWN_LENGTH,
} from "./index.ts";
import type { DrawnTextSizes } from "./drawnTextSize.ts";
import { linesOf, textEm } from "./textFit.ts";

const MIN = 60_000;
const en = catalogueOf("en").library;
const pt = catalogueOf("pt-BR").library;

describe("selection length", () => {
  test("sums the songs' lengths", () => {
    const length = sumLengths([songLength(4 * MIN), songLength(27 * MIN)]);
    assert.deepEqual(length, { ms: 31 * MIN, partial: false });
  });

  test("a song without a length (none, 0, not a number) makes it partial", () => {
    for (const unknown of [null, undefined, 0, -5, Number.NaN]) {
      const length = sumLengths([songLength(31 * MIN), songLength(unknown)]);
      assert.deepEqual(length, { ms: 31 * MIN, partial: true });
    }
  });

  test("a list with songs of unknown length is partial; an item with none known adds nothing", () => {
    assert.deepEqual(listLength(10 * MIN, 0), { ms: 10 * MIN, partial: false });
    assert.deepEqual(listLength(10 * MIN, 2), { ms: 10 * MIN, partial: true });
    assert.deepEqual(sumLengths([listLength(10 * MIN, 0), UNKNOWN_LENGTH]), {
      ms: 10 * MIN,
      partial: true,
    });
    assert.deepEqual(sumLengths([]), NO_LENGTH);
  });
});

describe("selectionHeading", () => {
  // Spaces inside the count and inside the length don't break (see the test below); read plainly here.
  const plain = (heading: { text: string; label: string }) => ({
    ...heading,
    text: heading.text.replaceAll("\u00a0", " "),
  });
  const selectionHeading = (...args: Parameters<typeof headingOf>) => plain(headingOf(...args));

  test("adds the length to the count, shown and read", () => {
    const heading = selectionHeading("8 selected", songLength(31 * MIN), en);
    assert.deepEqual(heading, { text: "8 selected · 31 min", label: "8 selected, 31 minutes" });
  });

  test("a narrow heading wraps before the dot and never parts a length from its unit", () => {
    const length = sumLengths([songLength(102 * MIN), songLength(null)]);
    const { text } = headingOf("27 selecionadas", length, pt);
    assert.equal(text, "27 selecionadas \u00b7\u00a0pelo menos 1\u00a0h 42\u00a0min");
    assert.equal(
      headingOf("8 selected", songLength(4 * MIN), en).text,
      "8 selected \u00b7\u00a04\u00a0min",
    );
    // The count may wrap at its space: a long count breaks between number and word, not mid-word.
    assert.equal(headingOf("1.234 selecionadas", NO_LENGTH, pt).text, "1.234 selecionadas");
  });

  test("reads hours from an hour up", () => {
    const length = songLength(2 * 60 * MIN + 14 * MIN);
    assert.deepEqual(selectionHeading("3 albums", length, en), {
      text: "3 albums · 2 h 14 min",
      label: "3 albums, 2 hours 14 minutes",
    });
    assert.deepEqual(selectionHeading("1 album", songLength(60 * MIN), en), {
      text: "1 album · 1 h",
      label: "1 album, 1 hour",
    });
    assert.deepEqual(selectionHeading("3 álbuns", length, pt), {
      text: "3 álbuns · 2 h 14 min",
      label: "3 álbuns, 2 horas e 14 minutos",
    });
  });

  test("says at least when a song's length is unknown", () => {
    const length = sumLengths([songLength(31 * MIN), songLength(null)]);
    assert.deepEqual(selectionHeading("8 selected", length, en), {
      text: "8 selected · at least 31 min",
      label: "8 selected, at least 31 minutes",
    });
    assert.deepEqual(selectionHeading("8 selecionadas", length, pt), {
      text: "8 selecionadas · pelo menos 31 min",
      label: "8 selecionadas, pelo menos 31 minutos",
    });
  });

  test("is the count alone when no length is known", () => {
    assert.deepEqual(selectionHeading("2 selected", UNKNOWN_LENGTH, en), {
      text: "2 selected",
      label: "2 selected",
    });
    assert.deepEqual(selectionHeading("2 selected", NO_LENGTH, en), {
      text: "2 selected",
      label: "2 selected",
    });
  });
});

describe("createLibraryLengths", () => {
  const song = (id: number, durationMs: number, albumId: number, artistIds: readonly number[]) => ({
    id,
    durationMs,
    albumId,
    artistIds,
  });
  const rows = {
    songs: [
      song(1, 3 * MIN, 1, [10]),
      song(2, 4 * MIN, 1, [10, 11]),
      song(3, 0, 2, [11]),
      song(4, 5 * MIN, 3, [12]),
    ],
    // Album 3 is credited to artist 10, whose songs on it are theirs too.
    albums: [
      { id: 1, albumArtistIds: [10] },
      { id: 2, albumArtistIds: [11] },
      { id: 3, albumArtistIds: [12, 10] },
    ],
  };

  test("sums an album's and an artist's songs", () => {
    const lengths = createLibraryLengths(rows);
    assert.deepEqual(lengths.album(1), { ms: 7 * MIN, partial: false });
    assert.deepEqual(lengths.artist(10), { ms: 12 * MIN, partial: false });
  });

  test("a song read as 0 makes its album and artists partial", () => {
    const lengths = createLibraryLengths(rows);
    assert.deepEqual(lengths.album(2), { ms: 0, partial: true });
    assert.deepEqual(lengths.artist(11), { ms: 4 * MIN, partial: true });
  });

  test("sums the songs listed in several genres once each, one not in the rows unknown", () => {
    const lengths = createLibraryLengths(rows);
    assert.deepEqual(lengths.songs([1, 4, 4, 1]), { ms: 8 * MIN, partial: false });
    assert.deepEqual(lengths.songs([2, 3]), { ms: 4 * MIN, partial: true });
    assert.deepEqual(lengths.songs([2, 99]), { ms: 4 * MIN, partial: true });
  });

  test("is undefined for what the rows don't hold", () => {
    const lengths = createLibraryLengths(rows);
    assert.equal(lengths.album(99), undefined);
    assert.equal(lengths.artist(99), undefined);
  });
});

describe("the heading's size", () => {
  const at = (text: string, width: number, sizes: DrawnTextSizes, buttons = ["Tudo", "OK"]) =>
    selectionHeadingScale(text, { width: width - 48, buttons, gaps: 24, sizes });
  /** On a phone that enlarges every size alike. */
  const scaleOf = (text: string, width: number, fontScale: number, buttons?: string[]) =>
    at(text, width, [0, fontScale], buttons);
  const heading = (count: string, minutes: number, partial = false) =>
    headingOf(count, { ms: minutes * MIN, partial }, pt).text;

  test("one line grows with the font, as far as the header's row is tall", () => {
    assert.equal(scaleOf("3 selecionados", 412, 1.3), 1.3);
    assert.equal(scaleOf("3 selected", 360, 1.3, ["All", "Done"]), 1.3);
    assert.equal(scaleOf("3", 412, 2), 1.8);
    assert.equal(scaleOf("3", 412, 0.85), 0.85);
  });

  test("one line is as big as the phone draws it, beside buttons as big as it draws them (#2750)", () => {
    // Android 15 at font scale 2.0: Title 3 (20 sp) draws at 34 dp and Body (16 sp) at 28.
    const sizes = Array.from({ length: 21 }, (_, sp) =>
      sp <= 12 ? sp * 2 : sp <= 18 ? 12 + sp : 34,
    );
    assert.equal(at("3", 412, sizes), 1.7);
    // At 32 dp, twice their size, the buttons would leave this one no line.
    const text = "3 selected";
    const width = 24 + 48 + textEm(text) * 34 + (textEm("Tudo") + textEm("Done")) * 30;
    assert.equal(at(text, width, sizes, ["Tudo", "Done"]), 1.7);
    assert.equal(at(text, width, [0, 2], ["Tudo", "Done"]), 1);
  });

  test("two lines keep the size they have at font 1, whose height the header has", () => {
    for (const width of [360, 412])
      assert.equal(scaleOf(heading("3 selecionadas", 9), width, 1.3), 1);
    assert.equal(scaleOf(heading("3 selecionadas", 9), 360, 1), 1);
  });

  test("it never takes a third line", () => {
    const text = heading("1.227 selecionadas", 6942, true);
    for (const width of [360, 412])
      for (const fontScale of [1, 1.3]) {
        const scale = scaleOf(text, width, fontScale);
        assert.ok(scale < 1 && scale >= 0.7, `${width} ${fontScale}: ${scale}`);
        const room = width - 48 - 24 - Math.max(48, textEm("Tudo") * 16 * fontScale) - 48;
        assert.ok(linesOf(text, room, 20 * scale) <= 2, `${width} ${fontScale}: ${scale}`);
      }
  });
});
