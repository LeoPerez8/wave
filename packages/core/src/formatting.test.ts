import assert from "node:assert/strict";
import { test } from "node:test";

import {
  catalogueOf,
  formatDate,
  formatDateParts,
  formatNumber,
  formatTime,
  showCardDate,
  type DateShape,
} from "./index.ts";

test("numbers keep English grouping and use Brazilian separators in Portuguese", () => {
  assert.equal(formatNumber("en", 1234), "1,234");
  assert.equal(formatNumber("pt-BR", 1234), "1.234");
  assert.equal(formatNumber("en", 1234.5), "1,234.5");
  assert.equal(formatNumber("pt-BR", 1234.5), "1.234,5");
  assert.equal(formatNumber("en", 0), "0");
  assert.equal(formatNumber("pt-BR", 0), "0");
});

const afternoon = new Date(2026, 9, 28, 14, 5);

test("times keep the English twelve-hour shape and use a Brazilian twenty-four-hour clock", () => {
  assert.equal(formatTime("en", afternoon), "2:05 PM");
  assert.equal(formatTime("pt-BR", afternoon), "14:05");
  assert.equal(formatTime("en", new Date(2026, 9, 28, 0, 5)), "12:05 AM");
  assert.equal(formatTime("pt-BR", new Date(2026, 9, 28, 0, 5)), "00:05");
});

test("calendar dates use the app language and keep existing English history shapes", () => {
  assert.equal(formatDate("en", afternoon, { weekday: "long" }), "Wednesday");
  assert.equal(formatDate("pt-BR", afternoon, { weekday: "long" }), "quarta-feira");
  const full = { month: "long", day: "numeric", year: "numeric" } as const;
  assert.equal(formatDate("en", afternoon, full), "October 28, 2026");
  assert.equal(formatDate("pt-BR", afternoon, full), "28 de outubro de 2026");
  assert.equal(formatDate("en", afternoon), "Oct 28");
  assert.equal(formatDate("pt-BR", afternoon), "28 de out.");
});

test("calendar date parts keep the existing English and Brazilian Portuguese shapes", () => {
  const options = { weekday: "short", month: "short", day: "numeric" } as const;
  assert.deepEqual(formatDateParts("en", afternoon, options), {
    weekday: "Wed",
    month: "Oct",
    day: "28",
  });
  assert.deepEqual(formatDateParts("pt-BR", afternoon, options), {
    weekday: "qua.",
    month: "out.",
    day: "28",
  });
});

const LANGUAGES = ["en", "pt-BR"] as const;
const LOCALES = { en: "en-US", "pt-BR": "pt-BR" } as const;
const SHAPES: readonly DateShape[] = (["long", "short"] as const).flatMap((length) => [
  { weekday: length },
  { month: length },
  { month: length, year: "numeric" },
  ...(["long", "short", undefined] as const).flatMap((weekday) => {
    const day = { ...(weekday && { weekday }), month: length, day: "numeric" } as const;
    return [day, { ...day, year: "numeric" } as const];
  }),
]);

test("every day of two years reads as Intl writes it, in every shape and both languages (#2705)", () => {
  for (const language of LANGUAGES)
    for (const shape of SHAPES) {
      const intl = new Intl.DateTimeFormat(LOCALES[language], shape);
      for (let day = 0; day < 731; day++) {
        const date = new Date(2027, 0, 1 + day, day % 24, day % 60);
        assert.equal(formatDate(language, date, shape), intl.format(date));
        const parts = intl.formatToParts(date).filter((part) => part.type !== "literal");
        assert.deepEqual(
          formatDateParts(language, date, shape),
          Object.fromEntries(parts.map((part) => [part.type, part.value])),
        );
      }
    }
});

test("every minute of a day reads as Intl writes it, in both languages", () => {
  for (const language of LANGUAGES) {
    const intl = new Intl.DateTimeFormat(LOCALES[language], {
      hour: language === "en" ? "numeric" : "2-digit",
      minute: "2-digit",
    });
    for (let minute = 0; minute < 24 * 60; minute++) {
      const date = new Date(2026, 9, 28, 0, minute);
      assert.equal(formatTime(language, date), intl.format(date).replace(/\u202f/g, " "));
    }
  }
});

test("numbers read as Intl writes them, whole, decimal, negative or to be rounded", () => {
  const values = [-0, -1, -1234.5, 999, 1000, 1e6, 1e20, 1e21, 1e-7, 0.0005, 1.0005, NaN, Infinity];
  for (let n = 0; n < 5000; n++) values.push(n, n * 997, n / 10, (n * 37) / 1000, n / 7, -n * 1013);
  for (const language of LANGUAGES) {
    const intl = new Intl.NumberFormat(language);
    for (const value of values) assert.equal(formatNumber(language, value), intl.format(value));
  }
});

test("dates, times and shown counts build no Intl object: each costs a trip to ICU on Android", (t) => {
  const refuse = () => {
    throw new Error("built an Intl object");
  };
  t.mock.method(Intl, "DateTimeFormat", refuse);
  t.mock.method(Intl, "NumberFormat", refuse);
  t.mock.method(Number.prototype, "toLocaleString", refuse);
  for (const language of LANGUAGES) {
    showCardDate(language, "2026-12-05T20:00:00");
    formatNumber(language, 12345.6);
    assert.ok(catalogueOf(language).library.songCount(1234).startsWith("1"));
  }
});

test("a date that isn't one throws, as Intl does", () => {
  assert.throws(() => formatDate("en", new Date(NaN)), RangeError);
  assert.throws(() => formatTime("pt-BR", NaN), RangeError);
});
