import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  statsSongLine,
  statsSongLists,
  type StatsSongListKind,
  type StatsSongPlays,
  type StatsSongReason,
} from "./index.ts";

const NOW = new Date(2026, 11, 25, 20).getTime();
const on = (month: number, day: number, hour = 12, year = 2026): number =>
  new Date(year, month - 1, day, hour).getTime();
const times = <T>(count: number, make: (at: number) => T): T[] =>
  Array.from({ length: count }, (_, at) => make(at));

const song = (songId: number, plays: Partial<StatsSongPlays>): StatsSongPlays => ({
  songId,
  ended: 0,
  skipped: 0,
  finished: 0,
  countedAt: [],
  ...plays,
});

/** What [kind]'s list says, song by song, in both languages; undefined when it's left out. */
const lines = (plays: readonly StatsSongPlays[], kind: StatsSongListKind) =>
  statsSongLists(plays, NOW)
    .find((list) => list.kind === kind)
    ?.songs.map(({ songId, reason }) => [
      songId,
      statsSongLine(reason, "en"),
      statsSongLine(reason, "pt-BR"),
    ]);

test("a screen reader hears plays in full", () => {
  const spoken = (reason: StatsSongReason) =>
    (["en", "pt-BR"] as const).map((language) => statsSongLine(reason, language, "spoken"));
  assert.deepEqual(spoken({ kind: "repeat", plays: 14, day: on(11, 3) }), [
    "14 plays on November 3",
    "14 reproduções em 3 de novembro",
  ]);
  const dropped = (from: number, to: number) =>
    spoken({ kind: "dropped", plays: 74, from: on(from, 5), to: on(to, 5) });
  assert.deepEqual(dropped(4, 4), ["74 plays in April", "74 reproduções em abril"]);
  assert.deepEqual(dropped(4, 5), ["74 plays in April and May", "74 reproduções em abril e maio"]);
  assert.deepEqual(dropped(4, 6), [
    "74 plays from April to June",
    "74 reproduções de abril a junho",
  ]);
  assert.deepEqual(spoken({ kind: "skipped", times: 9, of: 11 }), [
    "Skipped 9 of 11 times",
    "Pulada 9 de 11 vezes",
  ]);
});

describe("Most skipped", () => {
  test("lists songs skipped half of 5 plays or more, the most often skipped first", () => {
    assert.deepEqual(
      lines(
        [
          song(1, { ended: 12, skipped: 7 }),
          song(2, { ended: 11, skipped: 9 }),
          song(3, { ended: 10, skipped: 5 }),
          song(4, { ended: 10, skipped: 4 }),
          song(5, { ended: 4, skipped: 4 }),
        ],
        "skipped",
      ),
      [
        [2, "Skipped 9 of 11 times", "Pulada 9 de 11 vezes"],
        [1, "Skipped 7 of 12 times", "Pulada 7 de 12 vezes"],
        [3, "Skipped 5 of 10 times", "Pulada 5 de 10 vezes"],
      ],
    );
  });

  test("puts the song with more plays first among equal rates, and shows five", () => {
    const plays = times(7, (at) => song(at, { ended: 6 + at * 2, skipped: 3 + at }));
    assert.deepEqual(
      lines(plays, "skipped")?.map(([id]) => id),
      [6, 5, 4, 3, 2],
    );
  });
});

test("Heard to the end takes 10 plays or more, 90% of them finished", () => {
  assert.deepEqual(
    lines(
      [
        song(1, { ended: 10, finished: 9 }),
        song(2, { ended: 31, finished: 31 }),
        song(3, { ended: 9, finished: 9 }),
        song(4, { ended: 20, finished: 17 }),
      ],
      "finished",
    ),
    [
      [2, "31 of 31 times", "31 de 31 vezes"],
      [1, "9 of 10 times", "9 de 10 vezes"],
    ],
  );
});

describe("On repeat", () => {
  test("gives a song's day with the most plays, by the phone's calendar", () => {
    const evening = times(4, (at) => on(11, 3, 20 + at));
    assert.deepEqual(
      lines(
        [
          // In any order, with fewer plays on another day.
          song(1, { countedAt: [on(8, 19), ...evening, on(11, 3, 0)] }),
          // Five within a few hours, on both sides of midnight.
          song(2, { countedAt: [...evening, on(11, 4, 0)] }),
        ],
        "repeat",
      ),
      [[1, "5× on November 3", "5× em 3 de novembro"]],
    );
  });

  test("gives the latest of two equal days", () => {
    const countedAt = [3, 9].flatMap((day) => times(6, (at) => on(11, day, 10 + at)));
    assert.deepEqual(lines([song(1, { countedAt })], "repeat")?.[0]?.[1], "6× on November 9");
  });
});

describe("Old flames", () => {
  test("lists songs played 10 times in 60 days and never in the last 90, and says when", () => {
    assert.deepEqual(
      lines(
        [
          song(1, { countedAt: times(12, (at) => on(4, 20 + at * 2)) }),
          song(2, { countedAt: times(10, (at) => on(2, 1 + at)) }),
          song(3, { countedAt: times(11, (at) => on(4, 25 + at * 5)) }),
        ],
        "dropped",
      ),
      [
        [1, "12× in April and May", "12× em abril e maio"],
        [3, "11× from April to June", "11× de abril a junho"],
        [2, "10× in February", "10× em fevereiro"],
      ],
    );
  });

  test("leaves out a song still played, or whose plays are spread thin", () => {
    const loved = times(12, (at) => on(4, 1 + at));
    assert.equal(lines([song(1, { countedAt: [...loved, on(11, 1)] })], "dropped"), undefined);
    assert.equal(
      lines([song(2, { countedAt: times(12, (at) => on(1, 5 + at * 14)) })], "dropped"),
      undefined,
    );
  });

  test("counts only its best 60 days, over the new year too", () => {
    const countedAt = [...times(10, (at) => on(12, 27 + at, 12, 2025)), on(7, 1)];
    assert.deepEqual(
      lines([song(1, { countedAt })], "dropped")?.[0]?.[1],
      "10× in December and January",
    );
  });
});

test("Personal classics are the songs played in 6 different months or more", () => {
  const monthly = (months: number) => times(months, (at) => on(12 - at, 10));
  assert.deepEqual(
    lines(
      [
        song(1, { countedAt: monthly(6) }),
        song(2, { countedAt: monthly(5) }),
        // Both ends of the 12 months fall in December: one month, not a thirteenth.
        song(3, { countedAt: [...monthly(12), on(12, 28, 12, 2025)] }),
      ],
      "classic",
    ),
    [
      [3, "Played in 12 different months", "Tocou em 12 meses diferentes"],
      [1, "Played in 6 different months", "Tocou em 6 meses diferentes"],
    ],
  );
});

test("a list with no song over its threshold is left out, the others keep their order", () => {
  assert.deepEqual(statsSongLists([], NOW), []);
  assert.deepEqual(
    statsSongLists(
      [song(1, { countedAt: times(6, (at) => on(12 - at, 1)) }), song(2, { ended: 6, skipped: 6 })],
      NOW,
    ).map((list) => list.kind),
    ["skipped", "classic"],
  );
});
