import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  homeListeningWeek,
  listeningReadouts,
  listeningSpans,
  statsListening,
  statsTimeListened,
  type AppLanguage,
  type ListeningSpan,
  type StatsPeriod,
} from "./index.ts";
import { inZone } from "./testZone.ts";

const MINUTE = 60_000;
const NOW = new Date(2026, 11, 25, 18, 30).getTime();

/** What Stats shows for [plays] ([start, minutes]) of Wave's own, and the total given. */
const shown = (
  period: StatsPeriod,
  plays: readonly (readonly [Date, number])[],
  {
    language = "en" as AppLanguage,
    now = NOW,
    total = undefined as { plays: number; listenedMs: number } | undefined,
  } = {},
) => {
  const oldest = plays.length === 0 ? null : Math.min(...plays.map(([at]) => at.getTime()));
  const spans = listeningSpans(period, now, oldest).map((span: ListeningSpan) => {
    const inside = plays.flatMap(([at, minutes], id) =>
      at.getTime() >= span.start && at.getTime() < span.end ? [{ id, at, minutes }] : [],
    );
    return {
      ...span,
      listenedMs: inside.reduce((sum, { minutes }) => sum + minutes * MINUTE, 0),
      latestPlayId: inside.toSorted((a, b) => b.at.getTime() - a.at.getTime())[0]?.id ?? null,
    };
  });
  return statsListening(
    {
      period,
      plays: total?.plays ?? plays.length,
      listenedMs: total?.listenedMs ?? plays.reduce((sum, [, m]) => sum + m * MINUTE, 0),
      spans,
    },
    language,
  );
};

describe("Stats' total", () => {
  test("is the period's time listened and counted plays", () => {
    const total = { plays: 1812, listenedMs: (48 * 60 + 37) * MINUTE };
    const day = new Date(2026, 11, 24, 12);
    assert.deepEqual(shown("month", [[day, 3]], { total })?.facts, [
      { value: "48 h 37 min", spoken: "48 hours 37 minutes", label: "Time listened" },
      { value: "1,812", spoken: "1,812", label: "Plays" },
    ]);
    assert.deepEqual(
      shown("month", [[day, 3]], { total, language: "pt-BR" })?.facts.map(({ value, label }) => [
        value,
        label,
      ]),
      [
        ["48 h 37 min", "Tempo de audição"],
        ["1.812", "Reproduções"],
      ],
    );
  });

  test("nothing played shows nothing", () => {
    assert.equal(shown("week", []), null);
  });

  test("only imported plays show the total with no chart", () => {
    const view = shown("all", [], { total: { plays: 40, listenedMs: 120 * MINUTE } });
    assert.equal(view?.facts[0]?.value, "2 h");
    assert.equal(view?.chart, null);
  });
});

describe("Stats' chart of time listened", () => {
  test("has a bar a day for 7 days, today last, each named by its weekday", () => {
    const chart = shown("week", [
      [new Date(2026, 11, 25, 9), 30],
      [new Date(2026, 11, 25, 10), 40],
      [new Date(2026, 11, 19, 0), 12],
      [new Date(2026, 11, 18, 23, 59), 50],
    ])?.chart;
    assert.deepEqual(
      chart?.bars.map((bar) => bar.value / MINUTE),
      [12, 0, 0, 0, 0, 0, 70],
    );
    assert.deepEqual(chart?.axis, ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"]);
  });

  test("has a bar a day for 30 days, with the first, a middle and the last day named", () => {
    const plays = [[new Date(2026, 11, 24, 9), 184]] as const;
    const chart = shown("month", plays)?.chart;
    assert.equal(chart?.bars.length, 30);
    assert.deepEqual(chart?.axis, ["Nov 26", "Dec 10", "Dec 25"]);
    assert.deepEqual(shown("month", plays, { language: "pt-BR" })?.chart?.axis, [
      "26 nov",
      "10 dez",
      "25 dez",
    ]);
  });

  test("has a bar a month for 12 months, this month last", () => {
    const chart = shown("year", [
      [new Date(2026, 0, 1), 5],
      [new Date(2025, 11, 31, 23, 59), 9],
      [new Date(2026, 11, 1), 7],
    ])?.chart;
    assert.deepEqual(
      chart?.bars.map((bar) => bar.value / MINUTE),
      [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7],
    );
    assert.equal(chart?.axis.join(""), "JFMAMJJASOND");
  });

  test("has a bar a year for all time, from the first play with Wave", () => {
    const chart = shown("all", [
      [new Date(2024, 5, 1), 5],
      [new Date(2026, 5, 1), 9],
    ])?.chart;
    assert.deepEqual(chart?.axis, ["2024", "2025", "2026"]);
    assert.deepEqual(
      chart?.bars.map((bar) => bar.value / MINUTE),
      [5, 0, 9],
    );
  });

  test("is left out of all time while there is a single year to show", () => {
    const view = shown("all", [[new Date(2026, 5, 1), 9]]);
    assert.notEqual(view, null);
    assert.equal(view?.chart, null);
  });

  test("opens each bar at its latest play, by name, and an empty one nowhere", () => {
    const plays = [
      [new Date(2026, 11, 25, 9), 30],
      [new Date(2026, 11, 25, 11), 40],
      [new Date(2026, 11, 25, 10), 10],
    ] as const;
    const bars = shown("week", plays)?.chart?.bars;
    assert.deepEqual(bars?.at(-1), {
      value: 80 * MINUTE,
      playId: 1,
      openLabel: "Open December 25 in Listening History, 1 hour 20 minutes",
    });
    assert.equal(bars?.[0]?.openLabel, undefined);
    assert.equal(bars?.[0]?.playId, null);
  });

  test("reads as one summary, in both languages, naming days, months or years", () => {
    const plays = [
      [new Date(2026, 11, 12, 9), 184],
      [new Date(2025, 10, 12, 9), 20],
    ] as const;
    const summary = (period: StatsPeriod, language: AppLanguage) =>
      shown(period, plays, { language })?.chart?.summary;
    assert.equal(
      summary("month", "en"),
      "Time listened from November 26 to December 25. Most: December 12, 3 hours 4 minutes",
    );
    assert.equal(
      summary("month", "pt-BR"),
      "Tempo ouvido de 26 de novembro a 25 de dezembro. Mais: 12 de dezembro, 3 horas e 4 minutos",
    );
    assert.equal(
      summary("year", "pt-BR"),
      "Tempo ouvido de janeiro de 2026 a dezembro de 2026. Mais: dezembro de 2026, 3 horas e 4 minutos",
    );
    assert.equal(
      summary("all", "en"),
      "Time listened from 2025 to 2026. Most: 2026, 3 hours 4 minutes",
    );
  });
});

describe("the Time listened page", () => {
  /** What the page shows for [listened], minutes in each bar of [period], the last one today's. */
  const page = (
    period: StatsPeriod,
    listened: readonly number[],
    language: AppLanguage = "en",
    oldest: number | null = null,
    { firstPlay }: { readonly firstPlay: number | undefined } = { firstPlay: 0 },
  ) => {
    const spans = listeningSpans(period, NOW, oldest);
    return statsTimeListened(
      {
        period,
        plays: 9,
        listenedMs: 600 * MINUTE,
        spans: spans.map((span, index) => {
          const minutes = listened[index - spans.length + listened.length] ?? 0;
          return {
            ...span,
            listenedMs: minutes * MINUTE,
            latestPlayId: minutes === 0 ? null : index,
          };
        }),
      },
      firstPlay,
      language,
    );
  };

  test("averages the bars since the first play ever, silent ones included", () => {
    const average = (firstPlay: number | undefined, period: StatsPeriod = "week") =>
      page(period, [210], "en", null, { firstPlay })?.facts[1]?.value;
    const day = (date: number, hour = 12) => new Date(2026, 11, date, hour).getTime();
    assert.equal(average(new Date(2024, 0, 1).getTime()), "30 min", "played before the week");
    assert.equal(average(day(19, 0)), "30 min", "on its first day");
    assert.equal(average(day(24)), "1 h 45 min", "only the days before Wave are left out");
    assert.equal(average(day(25)), "3 h 30 min");
    assert.equal(average(new Date(2026, 10, 30).getTime(), "year"), "1 h 45 min");
    assert.equal(average(undefined), undefined, "no average until the first play is read");
  });

  test("lists the five with most music", () => {
    const week = page("week", [30, 0, 60, 90, 60, 120], "en", null, {
      firstPlay: new Date(2026, 11, 20).getTime(),
    });
    assert.deepEqual(week?.facts, [
      { value: "10 h", spoken: "10 hours", label: "Time listened" },
      { value: "1 h", spoken: "1 hour", label: "Average a day" },
    ]);
    assert.deepEqual(
      week?.most.map(({ name, time, playId }) => [name, time, playId]),
      [
        ["December 25", "2 h", 6],
        ["December 23", "1 h 30 min", 4],
        // Alike, so the later one first.
        ["December 24", "1 h", 5],
        ["December 22", "1 h", 3],
        ["December 20", "30 min", 1],
      ],
    );
    assert.equal(week?.most[0]?.openLabel, "Open December 25 in Listening History, 2 hours");
    assert.equal(page("month", [1, 2, 3, 4, 5, 6, 7])?.most.length, 5);
  });

  test("names months and years in both languages", () => {
    const year = page("year", [60, 120], "pt-BR", null, {
      firstPlay: new Date(2026, 10, 9).getTime(),
    });
    assert.equal(year?.facts[1]?.label, "Média por mês");
    assert.equal(year?.facts[1]?.value, "1 h 30 min");
    assert.deepEqual(
      year?.most.map(({ name }) => name),
      ["dezembro de 2026", "novembro de 2026"],
    );
    const all = page("all", [60, 120], "en", new Date(2025, 3, 1).getTime());
    assert.equal(all?.facts[1]?.label, "Average a year");
    assert.deepEqual(
      all?.most.map(({ name }) => name),
      ["2026", "2025"],
    );
  });

  test("without a chart has the total alone", () => {
    const all = page("all", [60], "en", NOW);
    assert.equal(all?.facts.length, 1);
    assert.equal(all?.chart, null);
    assert.deepEqual(all?.most, []);
  });
});

describe("the chart's days", () => {
  test(
    "follow the phone's calendar across a clock change",
    inZone("America/New_York", () => {
      // Clocks went back on 1 November 2026: that day has 25 hours.
      const spans = listeningSpans("week", new Date(2026, 10, 3, 12).getTime(), null);
      assert.equal(spans.length, 7);
      assert.deepEqual(
        spans.map(({ start, end }) => (end - start) / 3_600_000),
        [24, 24, 24, 24, 25, 24, 24],
      );
      spans.forEach((span, i) => {
        assert.equal(new Date(span.start).getHours(), 0);
        if (i > 0) assert.equal(span.start, spans[i - 1]!.end);
      });
    }),
  );
});

test("Home keeps all seven days, including silent ones, and speaks each day's time", () => {
  const spans = listeningSpans("week", NOW, null).map((span, i) => ({
    ...span,
    listenedMs: i === 6 ? 90 * MINUTE : 0,
    latestPlayId: i === 6 ? 3 : null,
  }));
  const week = homeListeningWeek({ listenedMs: 90 * MINUTE, spans }, "en");
  assert.equal(week.time, "1 h 30 min");
  assert.deepEqual(
    week.days.map((day) => day.ratio),
    [0, 0, 0, 0, 0, 0, 1],
  );
  assert.match(week.days[6]!.spoken, /December 25/);
  const empty = homeListeningWeek(
    { listenedMs: 0, spans: spans.map((day) => ({ ...day, listenedMs: 0 })) },
    "pt-BR",
  );
  assert.equal(empty.time, "0 min");
  assert.deepEqual(
    empty.days.map((day) => day.ratio),
    [0, 0, 0, 0, 0, 0, 0],
  );
});

test("the listening curve includes the selected day, including silence, and keeps imports in the total alone", () => {
  const spans = listeningSpans("week", NOW, null).map((span, i) => ({
    ...span,
    listenedMs: [78, 28, 80, 95, 59, 89, 0][i]! * MINUTE,
    latestPlayId: i === 6 ? null : i,
  }));
  const input = { period: "week" as const, spans, listenedMs: 440 * MINUTE, plays: 19 };
  const { total, points } = listeningReadouts(input, "pt-BR");
  assert.equal(total.title, "19 a 25 de dezembro");
  assert.deepEqual(
    total.facts.map((f) => f.value),
    ["7 h 20 min", "19"],
  );
  assert.deepEqual(
    points[3]!.facts.map((f) => f.value),
    ["1 h 35 min", "4 h 41 min"],
  );
  assert.deepEqual(
    points[6]!.facts.map((f) => f.value),
    ["0 h 00 min", "7 h 09 min"],
  );
  assert.equal(points[6]!.title, "Sexta-feira, 25 de dezembro");
  const english = listeningReadouts(input, "en");
  assert.equal(english.points[0]!.title, "Saturday, December 19");
  assert.equal(english.points[0]!.facts[1]!.spoken, "1 hour 18 minutes");
});
