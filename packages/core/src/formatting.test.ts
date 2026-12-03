import assert from "node:assert/strict";
import { test } from "node:test";

import { formatNumber, formatTime, formatDate, formatDateParts } from "./index.ts";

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

test("cached local date and time formatting keep the platform's current-zone output", () => {
  // Core exposes no timezone injection seam, and changing process.env.TZ mid-process is not
  // reliable across Node versions. Compare the public formatters with fresh local formatters;
  // this protects their output shape while the cache key tracks the device's current zone.
  const value = new Date("2026-10-28T14:05:00.000Z");
  for (const language of ["en", "pt-BR"] as const) {
    const locale = language === "en" ? "en-US" : language;
    const dateOptions = { month: "short", day: "numeric" } as const;
    const timeOptions = {
      hour: language === "en" ? "numeric" : "2-digit",
      minute: "2-digit",
    } as const;
    assert.equal(
      formatDate(language, value, dateOptions),
      new Intl.DateTimeFormat(locale, dateOptions).format(value),
    );
    assert.equal(
      formatTime(language, value),
      new Intl.DateTimeFormat(locale, timeOptions).format(value).replace(/\u202f/g, " "),
    );
  }
});
