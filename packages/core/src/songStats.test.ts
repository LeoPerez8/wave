import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";

import { songStats, type AppLanguage, type SongPlay, type SongStatsInput } from "./index.ts";

const MINUTE = 60_000;
const NOW = new Date(2026, 11, 25, 18, 30).getTime();
const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const play = (at: Date, overrides: Partial<SongPlay> = {}): SongPlay => ({
  startedAt: at.getTime(),
  counted: true,
  ended: true,
  finished: true,
  ...overrides,
});
/** [count] plays on one day, an hour apart from [hour]. */
const day = (month: number, date: number, count: number, hour = 9, year = 2026) =>
  Array.from({ length: count }, (_, i) => play(new Date(year, month - 1, date, hour + i)));

const shown = (
  own: readonly SongPlay[],
  overrides: Partial<SongStatsInput> = {},
  language: AppLanguage = "en",
) => {
  const plays = own.filter((one) => one.counted).length;
  return songStats(
    { plays, listenedMs: plays * 3 * MINUTE, yearPlace: 1, own, now: NOW, ...overrides },
    language,
  );
};
const facts = (...of: Parameters<typeof shown>) =>
  shown(...of)?.facts.map(({ value, label }) => `${value} ${label}`);

describe("a song's figures", () => {
  const own = [...day(3, 8, 1), ...day(11, 3, 6), ...day(12, 25, 1)];

  test("are its plays, time, place this year, most plays in a day, first and last play", () => {
    assert.deepEqual(facts(own, { plays: 1081, listenedMs: 291 * MINUTE }), [
      "1,081× Plays",
      "4 h 51 min Time listened",
      "#1 In this year's ranking",
      "6× Most in a day, Nov 3",
      "Mar 8, 2026 First play",
      "Today Last play",
    ]);
  });

  test("are written in Portuguese as the language writes them", () => {
    assert.deepEqual(facts(own, { plays: 1081, listenedMs: 291 * MINUTE }, "pt-BR"), [
      "1.081× Reproduções",
      "4 h 51 min Tempo de audição",
      "#1 No ranking deste ano",
      "6× Recorde num dia, 3 nov",
      "8 mar 2026 Primeira vez",
      "Hoje Última vez",
    ]);
  });

  test("are said in full to a screen reader", () => {
    assert.deepEqual(
      shown(own, { plays: 1081, listenedMs: 291 * MINUTE })?.facts.map(({ spoken }) => spoken),
      ["1,081", "4 hours 51 minutes", "1", "6", "March 8, 2026", "Today"],
    );
  });

  test("leave out the place of a song not played this year, and date a past year's record", () => {
    assert.deepEqual(facts(day(11, 3, 2, 9, 2025), { yearPlace: null }), [
      "2× Plays",
      "6 min Time listened",
      "2× Most in a day, Nov 3, 2025",
      "Nov 3, 2025 First play",
      "Nov 3, 2025 Last play",
    ]);
  });

  test("leave out a record of one play a day", () => {
    assert.deepEqual(facts([...day(3, 8, 1), ...day(12, 24, 1)]), [
      "2× Plays",
      "6 min Time listened",
      "#1 In this year's ranking",
      "Mar 8, 2026 First play",
      "Yesterday Last play",
    ]);
  });

  test("a record matched again is its latest day's", () => {
    assert.ok(facts([...day(3, 8, 2), ...day(5, 1, 2)])?.includes("2× Most in a day, May 1"));
  });

  test("only imported plays give the total, with nothing about dates", () => {
    const view = shown([], { plays: 40, listenedMs: 120 * MINUTE, yearPlace: null });
    assert.deepEqual(
      view?.facts.map(({ value }) => value),
      ["40×", "2 h"],
    );
    assert.deepEqual([view?.months, view?.toTheEnd, view?.hours], [null, null, null]);
  });

  test("a song never played has nothing to show", () => {
    assert.equal(shown([]), null);
    assert.equal(shown([play(new Date(NOW), { counted: false, finished: false })]), null);
  });
});

describe("a song's plays by month", () => {
  test("cover the last 12 months, this one last", () => {
    const months = shown([
      ...day(12, 1, 3),
      ...day(1, 1, 2, 0),
      play(new Date(2025, 11, 31, 23, 59)),
    ])?.months;
    assert.deepEqual(months?.bars, [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3]);
    assert.equal(months?.axis.join(""), "JFMAMJJASOND");
  });

  test("read as one summary in both languages", () => {
    const own = [...day(6, 4, 4), ...day(12, 1, 1)];
    assert.equal(
      shown(own)?.months?.summary,
      "Plays by month, January 2026 to December 2026. Most: June 2026, 4 plays",
    );
    assert.equal(
      shown(own, {}, "pt-BR")?.months?.summary,
      "Reproduções por mês, de janeiro de 2026 a dezembro de 2026. Mais: junho de 2026, 4 reproduções",
    );
  });

  test("are left out under 5 plays, or when the plays are older", () => {
    assert.equal(shown(day(12, 1, 4))?.months, null);
    assert.notEqual(shown(day(12, 1, 5))?.months, null);
    assert.equal(shown(day(12, 1, 9, 9, 2024))?.months, null);
  });
});

describe("how often a song is heard to the end", () => {
  const plays = (count: number, how: Partial<SongPlay>) =>
    Array.from({ length: count }, () => play(new Date(2026, 5, 1, 9), how));
  const interrupted = { ended: false, finished: false };

  test("is the plays finished of those that ended, uncounted ones included", () => {
    const own = [
      ...plays(9, {}),
      ...plays(2, { finished: false }),
      ...plays(1, { finished: false, counted: false }),
      ...plays(20, interrupted),
    ];
    assert.deepEqual(shown(own)?.toTheEnd, { share: 0.75, line: "Heard in full 75% of the time" });
    assert.equal(shown(own, {}, "pt-BR")?.toTheEnd?.line, "Ouvida inteira em 75% das vezes");
  });

  test("is left out under 5 plays that ended", () => {
    assert.equal(shown([...plays(4, {}), ...plays(4, interrupted)])?.toTheEnd, null);
  });
});

describe("a song's hours", () => {
  test("have a bar an hour, written as each language writes them", () => {
    const own = [...day(6, 4, 3, 19), ...day(6, 5, 2, 19), ...day(6, 6, 1, 0)];
    const hours = shown(own)?.hours;
    assert.equal(hours?.bars.length, 24);
    assert.deepEqual([hours?.bars[0], hours?.bars[19], hours?.bars[20]], [1, 2, 2]);
    assert.deepEqual(hours?.axis, ["12 AM", "6 AM", "12 PM", "6 PM", "11 PM"]);
    assert.equal(hours?.summary, "Plays by hour of the day. Most: 7 PM, 2 plays");
    const pt = shown(own, {}, "pt-BR")?.hours;
    assert.deepEqual(pt?.axis, ["0h", "6h", "12h", "18h", "23h"]);
    assert.equal(pt?.summary, "Reproduções por hora do dia. Mais: 19h, 2 reproduções");
  });

  test("are left out under 5 plays", () => {
    assert.equal(shown(day(6, 4, 4))?.hours, null);
  });

  test("and days follow the phone's own clock", () => {
    // 02:30 UTC on 4 June: still 3 June, 23:30, in São Paulo.
    const own = Array.from({ length: 5 }, () => play(new Date(Date.UTC(2026, 5, 4, 2, 30))));
    process.env.TZ = "America/Sao_Paulo";
    assert.equal(shown(own)?.hours?.bars[23], 5);
    assert.ok(facts(own)?.includes("5× Most in a day, Jun 3"));
    process.env.TZ = "UTC";
    assert.equal(shown(own)?.hours?.bars[2], 5);
    assert.ok(facts(own)?.includes("5× Most in a day, Jun 4"));
  });
});
