/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  chartCellAt,
  habitDaysView,
  habitHoursView,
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
const habits = (plays: readonly HabitPlay[], now = NOW) =>
  statsHabits({ now, plays, artists: ARTISTS });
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
  assert.deepEqual(hours![11 * 7 + 1], { listenedMs: 90 * MINUTE, artist: null });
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
  assert.deepEqual(habits([]), { year: 2026, hours: null, days: [] });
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
