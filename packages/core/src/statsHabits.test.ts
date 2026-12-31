/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  chartCellAt,
  chartCellRect,
  habitDaysView,
  habitHourSongs,
  habitHourSpans,
  habitHoursView,
  habitPartName,
  habitRecordLines,
  habitStreakFacts,
  statsHabits,
  type HabitArtist,
  type HabitPlay,
} from "./index.ts";
import { inZone } from "./testZone.ts";

const MINUTE = 60_000;
// A Friday.
const NOW = new Date(2026, 11, 25, 20).getTime();
const at = (month: number, day: number, hour = 12, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).getTime();

let nextId = 1;
const heard = (startedAt: number, minutes = 3, songId: number | null = 1): HabitPlay => ({
  id: nextId++,
  startedAt,
  listenedMs: minutes * MINUTE,
  songId,
});
const ARTISTS: readonly HabitArtist[] = [
  { songId: 1, key: "bad omens", name: "Bad Omens" },
  { songId: 2, key: "erra", name: "ERRA" },
  { songId: 2, key: "bad omens", name: "Bad Omens" },
  { songId: 3, key: "erra", name: "ERRA" },
];
const habits = (plays: readonly HabitPlay[], now = NOW, runBefore = 0) =>
  statsHabits({ now, plays, artists: ARTISTS, runBefore });
/** Seven days with music, from Monday, November 30, at 9. */
const week = () => Array.from({ length: 7 }, (_, day) => heard(at(11, 30 + day, 9)));

test("the map says the hour listened most, and each hour how long and to whom", () => {
  const plays = [
    ...week(),
    heard(at(12, 11, 18, 5), 60, 3),
    heard(at(12, 11, 19, 59), 50, 2),
    heard(at(12, 18, 18), 45, 1),
  ];
  const { hours } = habits(plays);
  const en = habitHoursView(hours!, "en");
  const friday = 9 * 7 + 4;
  assert.equal(en.line, "Friday at 6 PM is your time.");
  assert.deepEqual(en.axis, ["12 AM", "6 AM", "12 PM", "6 PM"]);
  assert.deepEqual(en.weekdays, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assert.equal(en.cells.length, 12 * 7);
  assert.equal(en.cells[friday]?.said, "Friday, 6 PM to 8 PM: 2 h 35 min, mostly ERRA");
  assert.equal(en.cells[friday]?.when, "Friday, 6 PM to 8 PM");
  assert.equal(en.cells[friday]?.heard, "2 h 35 min · ERRA");
  assert.equal(en.cells[11 * 7 + 6]?.heard, "No music yet");
  assert.equal(habitHoursView(hours!, "pt-BR").cells[friday]?.when, "Sexta, das 18h às 20h");
  assert.equal(en.cells[friday]?.shade, 1);
  assert.equal(en.cells[11 * 7 + 6]?.said, "Sunday, 10 PM to 12 AM: no music yet");
  const quiet = en.cells[0]!.shade;
  assert.ok(en.cells[4 * 7]!.shade > quiet, "a little music stands apart from none");
  assert.equal(
    en.summary,
    "Time listened by weekday and hour. Most: Friday at 6 PM, 2 hours 35 minutes",
  );

  const pt = habitHoursView(hours!, "pt-BR");
  assert.equal(pt.line, "Sexta às 18h é a sua hora.");
  assert.deepEqual(pt.axis, ["0h", "6h", "12h", "18h"]);
  assert.deepEqual(pt.weekdays, ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"]);
  assert.equal(pt.cells[friday]?.said, "Sexta, das 18h às 20h: 2 h 35 min, mais ERRA");
});

test("the map waits for a week of days with music, and a play with no song counts its time", () => {
  assert.equal(habits(week().slice(1)).hours, null);
  const { hours } = habits([...week(), heard(at(12, 8, 23, 30), 90, null)]);
  assert.deepEqual(hours![11 * 7 + 1], { listenedMs: 90 * MINUTE, artist: null, songs: 0 });
});

test("in January the map still covers the last 12 months, and the rest of the page the year", () => {
  const now = new Date(2027, 0, 2, 20).getTime();
  const plays = [
    heard(new Date(2026, 0, 2, 19).getTime(), 500),
    heard(new Date(2026, 0, 2, 21).getTime(), 30, 2),
    ...week(),
    heard(new Date(2027, 0, 1, 9).getTime()),
  ];
  const page = habits(plays, now);
  // January 2, 2026 at 9 PM, a Friday, is within 12 months; two hours earlier isn't.
  assert.equal(page.hours![9 * 7 + 4]!.listenedMs, 0);
  assert.equal(page.hours![10 * 7 + 4]!.listenedMs, 30 * MINUTE);
  assert.equal(page.days.length, 2);
  assert.equal(page.records, null);
  assert.deepEqual(page.parts, []);
});

test("the calendar has a square for each day so far, in weeks from Monday", () => {
  const last = heard(at(8, 15, 22), 30);
  const plays = [heard(at(1, 1, 0, 0), 15), heard(at(8, 15, 9), 30), last, heard(at(12, 25))];
  const page = habits(plays);
  assert.equal(page.days.length, 359);
  const halves = habitDaysView(page, "pt-BR");
  assert.equal(halves.length, 2);
  const [first, second] = halves;
  assert.deepEqual(first!.axis, ["jan", "fev", "mar", "abr", "mai", "jun"]);
  assert.equal(first!.cells.length, 27 * 7);
  // January 1, 2026 is a Thursday.
  assert.deepEqual(
    first!.cells.slice(0, 4).map((cell) => cell === null),
    [true, true, true, false],
  );
  assert.equal(first!.cells[3]?.playId, plays[0]!.id);
  assert.equal(first!.cells.filter((cell) => cell !== null).length, 181);
  // July 1 is a Wednesday, and August 15 is 45 days later.
  assert.deepEqual(second!.cells[2 + 45], {
    shade: 1,
    playId: last.id,
    said: "Abrir 15 de agosto no Histórico de ouvidas, 1 hora",
  });
  assert.equal(second!.cells.filter((cell) => cell !== null).length, 178);
  assert.equal(
    second!.summary,
    "Tempo ouvido de 1 de julho a 25 de dezembro. Mais: 15 de agosto, 1 hora",
  );
});

test("the calendar shows the half of the year that hasn't begun only once it does", () => {
  const plays = [heard(at(3, 2))];
  assert.equal(habitDaysView(habits(plays, at(6, 30)), "en").length, 1);
  const halves = habitDaysView(habits(plays, at(7, 1)), "en");
  assert.equal(halves.length, 2);
  assert.equal(halves[1]!.summary, "No music from July 1 to July 1");
});

test("a year whose second half touches 28 weeks draws both over 28", () => {
  const now = new Date(2029, 11, 31).getTime();
  const halves = habitDaysView(habits([heard(new Date(2029, 6, 1).getTime())], now), "en");
  assert.deepEqual(
    halves.map(({ cells }) => cells.length),
    [28 * 7, 28 * 7],
  );
  assert.equal(halves[1]!.cells.filter((cell) => cell !== null).length, 184);
});

test("with nothing heard this year the page has nothing", () => {
  assert.deepEqual(habits([]), {
    year: 2026,
    hours: null,
    days: [],
    streaks: null,
    records: null,
    parts: [],
  });
});

test(
  "days and hours are the phone's, over a daylight saving change",
  inZone("America/New_York", () => {
    // Clocks go forward on March 8 and back on November 1.
    const plays = [
      heard(at(3, 7, 23, 30)),
      heard(at(3, 8, 0, 30)),
      heard(at(3, 8, 23, 30)),
      heard(at(11, 1, 23, 30)),
    ];
    const { days } = habits(plays, at(12, 25));
    assert.deepEqual(
      days
        .filter(({ playId }) => playId !== null)
        .map(({ start, listenedMs }) => [
          new Date(start).getMonth() + 1,
          new Date(start).getDate(),
          listenedMs / MINUTE,
        ]),
      [
        [3, 7, 3],
        [3, 8, 6],
        [11, 1, 3],
      ],
    );
    assert.equal(days.length, 359);
  }),
);

/** A play on each of [count] days, the last on December [day]. */
const run = (day: number, count: number) =>
  Array.from({ length: count }, (_, ago) => heard(at(12, day - ago, 9))).reverse();

test("the run going on counts to today, or to yesterday until today has music", () => {
  const long = Array.from({ length: 9 }, (_, day) => heard(at(3, 1 + day)));
  const today = habits([...long, ...run(25, 4)]).streaks;
  assert.deepEqual(today, { current: { days: 4, today: true }, longest: 9 });
  assert.deepEqual(
    habitStreakFacts(today!, "pt-BR").map(({ value, label }) => [value, label]),
    [
      ["4 dias", "Seguidos, até hoje"],
      ["9 dias", "Recorde"],
    ],
  );
  const yesterday = habits([...long, ...run(24, 3)]).streaks;
  assert.deepEqual(yesterday, { current: { days: 3, today: false }, longest: 9 });
  assert.equal(habitStreakFacts(yesterday!, "en")[0]?.label, "In a row, until yesterday");
});

test("a run that ended, or of one day, isn't going on", () => {
  assert.deepEqual(habits(run(23, 5)).streaks, { current: null, longest: 5 });
  assert.deepEqual(habits([...run(10, 5), heard(at(12, 25))]).streaks, {
    current: null,
    longest: 5,
  });
  assert.equal(habits([heard(at(12, 20)), heard(at(12, 22))]).streaks, null);
});

test("a run that began last year goes on at its full length", () => {
  const first = heard(at(1, 1));
  const onFirst = habits([first], at(1, 1, 20), 40);
  assert.deepEqual(onFirst.streaks, { current: { days: 41, today: true }, longest: 41 });
  // Too few days for the rest of the page, but not for the run.
  assert.equal(onFirst.records, null);
  assert.deepEqual(habits([first, heard(at(1, 2))], at(1, 2, 20), 40).streaks, {
    current: { days: 42, today: true },
    longest: 42,
  });
  assert.deepEqual(habits([first], at(1, 2, 20), 40).streaks, {
    current: { days: 41, today: false },
    longest: 41,
  });
  assert.deepEqual(habits([first, ...run(25, 4)], NOW, 40).streaks, {
    current: { days: 4, today: true },
    longest: 41,
  });
});

test("on January 1 last year's run still goes on, and with no music that day it is over", () => {
  const morning = habits([], at(1, 1, 8), 40);
  assert.deepEqual(morning.streaks, { current: { days: 40, today: false }, longest: 40 });
  assert.deepEqual(morning.days, []);
  assert.equal(habits([], at(1, 2, 8), 40).streaks, null);
  const later = habits([heard(at(1, 2)), heard(at(1, 3))], at(1, 3, 20), 40);
  assert.deepEqual(later.streaks, { current: { days: 2, today: true }, longest: 2 });
});

test(
  "a run of days survives both daylight saving changes",
  inZone("America/New_York", () => {
    // Late at night, so days counted as 24 hours would skip or repeat one.
    const spring = [6, 7, 8, 9, 10].map((day) => heard(at(3, day, 23, 45)));
    const autumn = [30, 31].map((day) => heard(at(10, day, 0, 10)));
    const november = [1, 2, 3].map((day) => heard(at(11, day, 0, 10)));
    assert.equal(habits(spring).streaks?.longest, 5);
    assert.equal(habits([...autumn, ...november]).streaks?.longest, 5);
  }),
);

test("the records are the day, the session and the artist heard most, with their days", () => {
  const plays = [
    ...Array.from({ length: 7 }, (_, day) => heard(at(2, 1 + day))),
    // Two sessions of a day: 100 minutes, then 90.
    heard(at(8, 15, 9), 100),
    heard(at(8, 15, 20), 90),
    // One session over midnight, its plays 29 minutes apart; 30 minutes make another.
    heard(at(10, 22, 22), 60),
    heard(at(10, 22, 23, 29), 60),
    heard(at(10, 23, 0, 59), 40),
    heard(at(10, 23, 1, 39 + 30), 20),
    ...Array.from({ length: 6 }, (_, play) => heard(at(11, 3, 8 + play), 2, 2)),
  ];
  const { records } = habits(plays);
  assert.deepEqual(
    habitRecordLines(records!, "en").map(({ value, label, day }) => [value, label, day]),
    [
      ["3 h 10 min", "Most music in a day", "Aug 15"],
      ["2 h", "Longest session", "Oct 22"],
      ["6×", "ERRA in a day", "Nov 3"],
    ],
  );
  const pt = habitRecordLines(records!, "pt-BR")[2]!;
  assert.deepEqual(
    [pt.value, pt.spoken, pt.label, pt.day, pt.daySpoken],
    ["6×", "6 reproduções", "ERRA num só dia", "3 nov", "3 de novembro"],
  );
});

test("a session goes on through a long play, whose end counts and not its start", () => {
  const plays = [...run(10, 7), heard(at(12, 20, 10), 50), heard(at(12, 20, 11, 15), 10)];
  assert.deepEqual(habits(plays).records?.session, {
    at: at(12, 20, 10),
    listenedMs: 60 * MINUTE,
  });
});

test("an artist's record takes 5 plays in a day, and records take a week of days with music", () => {
  const four = Array.from({ length: 4 }, (_, play) => heard(at(12, 20, 10, play * 5)));
  assert.equal(habits([...run(10, 7), ...four]).records?.artist, null);
  const { records, parts } = habits([...run(10, 5), ...four, ...four]);
  assert.equal(records, null);
  assert.deepEqual(parts, []);
});

test("each part of the day lists its five most played songs, and one with none is left out", () => {
  const plays = [
    ...run(10, 7),
    heard(at(12, 11, 5, 59), 3, 9),
    heard(at(12, 12, 6), 3, 9),
    ...Array.from({ length: 6 }, (_, song) =>
      Array.from({ length: song + 1 }, (_play, play) =>
        heard(at(12, 13 + play, 18, song), 3, song + 1),
      ),
    ).flat(),
    heard(at(12, 20, 23, 59), 3, null),
  ].sort((a, b) => a.startedAt - b.startedAt);
  assert.deepEqual(habits(plays).parts, [
    {
      id: "morning",
      songs: [
        { songId: 1, countedPlays: 7 },
        { songId: 9, countedPlays: 1 },
      ],
    },
    {
      id: "evening",
      songs: [6, 5, 4, 3, 2].map((songId) => ({ songId, countedPlays: songId })),
    },
    { id: "night", songs: [{ songId: 9, countedPlays: 1 }] },
  ]);
  assert.deepEqual(habitPartName("night", "en"), {
    label: "Night",
    spoken: "Night, 12 AM to 6 AM",
  });
  assert.equal(habitPartName("evening", "pt-BR").spoken, "Noite, das 18h às 0h");
});

test("a tap opens the square under the finger, else the nearest within reach", () => {
  // Three columns of two, 20 dp a square.
  const opens = [true, false, false, false, false, true];
  assert.equal(chartCellAt(opens, 2, 60, 40, 5, 5), 0);
  assert.equal(chartCellAt(opens, 2, 60, 40, 25, 5), 0);
  assert.equal(chartCellAt(opens, 2, 60, 40, 38, 30), 5);
  assert.equal(chartCellAt([true, ...Array<boolean>(9).fill(false)], 1, 200, 20, 100, 5), null);
  const all = opens.map(() => true);
  assert.equal(chartCellAt(all, 2, 60, 40, 25, 30), 3);
});

test("a cell's place leaves out the gaps, so what opens from it covers the square alone", () => {
  // Three columns of two, 20 by 14 dp each, 2 dp apart.
  assert.deepEqual(chartCellRect(0, 6, 2, 64, 30, 2), { left: 0, top: 0, right: 20, bottom: 14 });
  assert.deepEqual(chartCellRect(5, 6, 2, 64, 30, 2), {
    left: 44,
    top: 16,
    right: 64,
    bottom: 30,
  });
});

test("an hour's songs are ranked as Stats ranks songs, five at most", () => {
  const friday = (song: number | null, minutes = 3) => heard(at(12, 18, 18), minutes, song);
  const plays = [
    ...[1, 1, 2, 2, 3, 4, 5, 6].map((song) => friday(song, song === 2 ? 4 : 3)),
    friday(null),
  ];
  const songs = habitHourSongs(plays);
  assert.deepEqual(songs.slice(0, 2), [
    { songId: 2, countedPlays: 2 },
    { songId: 1, countedPlays: 2 },
  ]);
  assert.equal(songs.length, 5);
  assert.deepEqual(habitHourSongs([friday(null)]), []);
});

test("each hour of the map knows how many songs its card lists", () => {
  const hours = habits([
    ...week(),
    ...[1, 1, 2, null].map((song) => heard(at(12, 18, 18), 3, song)),
    ...[1, 2, 3, 4, 5, 6].map((song) => heard(at(12, 19, 20), 3, song)),
  ]).hours!;
  assert.equal(hours[9 * 7 + 4]?.songs, 2);
  assert.equal(hours[10 * 7 + 5]?.songs, 5);
  assert.equal(hours[0]?.songs, 0);
});

test("an hour's plays are looked up in its two hours of each week, within the map's 12 months", () => {
  // Friday from 6 PM to 8 PM, on a Friday at 8 PM.
  const spans = habitHourSpans(9 * 7 + 4, NOW);
  assert.deepEqual(spans[0], { start: at(12, 25, 18), end: at(12, 25, 20) });
  assert.deepEqual(spans[1], { start: at(12, 18, 18), end: at(12, 18, 20) });
  assert.ok(spans.length >= 52 && spans.length <= 53);
  assert.ok(spans.every(({ start, end }) => start < end && new Date(start).getDay() === 5));
  // The hour going on ends now, and one still to come begins a week ago.
  const going = habitHourSpans(9 * 7 + 4, at(12, 25, 19));
  assert.deepEqual(going[0], { start: at(12, 25, 18), end: at(12, 25, 19) + 1 });
  assert.equal(habitHourSpans(11 * 7 + 4, NOW)[0]?.start, at(12, 18, 22));
});

for (const zone of ["America/Sao_Paulo", "Europe/Berlin", "America/New_York", "Asia/Kolkata"])
  test(
    `every play of the map falls in its own square's spans and no other's (${zone})`,
    inZone(zone, () => {
      const now = new Date(2026, 11, 25, 20).getTime();
      const spans = Array.from({ length: 84 }, (_, cell) => habitHourSpans(cell, now));
      for (let time = now - 360 * 86_400_000; time <= now; time += 37 * MINUTE) {
        const date = new Date(time);
        const own = Math.floor(date.getHours() / 2) * 7 + ((date.getDay() + 6) % 7);
        const found = spans.flatMap((each, cell) =>
          each.some(({ start, end }) => time >= start && time < end) ? [cell] : [],
        );
        assert.deepEqual(found, [own], date.toString());
      }
    }),
  );
